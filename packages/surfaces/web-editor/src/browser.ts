/**
 * The page editor in the browser (S6 decision 1), bundled to
 * /assets/editor.js and loaded from our own origin (spec 7.1: no inline
 * script). It turns the server-rendered edit form into a rich editor:
 *
 *   <div class="editor" data-editor data-body="…JSON…" data-placeholder="…">
 *     toolbar buttons with data-cmd, a hidden .link-panel, an .editor-mount,
 *     and a .editor-needs-js notice
 *   </div>
 *   <input type="hidden" name="body_json">
 *   <button data-needs-editor disabled>Save</button>
 *
 * The page text arrives JSON-encoded, so no line ending or leading newline is
 * lost in HTML parsing, and leaves JSON-encoded in body_json, so form
 * submission can't turn LF into CRLF. Nothing here decides who may do what:
 * the server checks every save.
 *
 * Edit in place (UI-SPEC 2.3): on a form marked data-inplace, the shell
 * script runs the save. The two talk through events on the form:
 *   wiki:dirty    (from here) detail: whether the text differs from the last save
 *   wiki:collect  (to here)   write the text into body_json now
 *   wiki:saved    (to here)   the text was saved: it is the new "unchanged"
 *   wiki:clean    (to here)   leaving on purpose: don't warn about unsaved text
 *   wiki:readonly (to here)   detail: true stops typing (a refused save keeps the text)
 *   wiki:focus    (to here)   put the caret in the text
 * The text is the same either way: save(loaded, doc) on the same document.
 */
import { baseKeymap, lift, setBlockType, toggleMark, wrapIn } from "prosemirror-commands";
import { history, redo, redoDepth, undo, undoDepth } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import type { MarkType, Node as PMNode, NodeType } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { EditorState, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { EditorView, type NodeView } from "prosemirror-view";
import { load, md, save, schema, type Loaded } from "./source";

const nodes = schema.nodes as Record<string, NodeType>;
const marks = schema.marks as Record<string, MarkType>;

// ── Commands ─────────────────────────────────────────────────────────────

/** The innermost ancestor of the selection of one of these types, with its depth. */
function ancestor(state: EditorState, types: readonly NodeType[]): { node: PMNode; depth: number } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if (types.includes($from.node(d).type)) return { node: $from.node(d), depth: d };
  return null;
}

/** Bulleted or numbered list: turns it on, switches between the two, or turns it off. */
function toggleList(type: NodeType): Command {
  return (state, dispatch) => {
    const list = ancestor(state, [nodes.bullet_list!, nodes.ordered_list!]);
    if (list?.node.type === type) return liftListItem(nodes.list_item!)(state, dispatch);
    if (list) {
      if (dispatch) dispatch(state.tr.setNodeMarkup(state.selection.$from.before(list.depth), type, { tight: list.node.attrs.tight }));
      return true;
    }
    return wrapInList(type)(state, dispatch);
  };
}

const toggleQuote: Command = (state, dispatch) => (ancestor(state, [nodes.blockquote!]) ? lift(state, dispatch) : wrapIn(nodes.blockquote!)(state, dispatch));

const hardBreak: Command = (state, dispatch) => {
  if (dispatch) dispatch(state.tr.replaceSelectionWith(nodes.hard_break!.create()).scrollIntoView());
  return true;
};

type Style = "paragraph" | "heading" | "subheading" | "";
function styleOf(state: EditorState): Style {
  const { $from, $to } = state.selection;
  const node = $from.parent;
  if (!$from.sameParent($to) && $from.parent.type !== $to.parent.type) return "";
  if (node.type === nodes.paragraph) return "paragraph";
  if (node.type === nodes.heading) return (node.attrs.level as number) <= 2 ? "heading" : "subheading";
  return "";
}
const setStyle = (style: Style): Command =>
  style === "heading" ? setBlockType(nodes.heading!, { level: 2 }) : style === "subheading" ? setBlockType(nodes.heading!, { level: 3 }) : setBlockType(nodes.paragraph!);

function markActive(state: EditorState, type: MarkType): boolean {
  const { from, $from, to, empty } = state.selection;
  if (empty) return Boolean(type.isInSet(state.storedMarks ?? $from.marks()));
  return state.doc.rangeHasMark(from, to, type);
}

/** The link at the cursor (or just before it): its range and href. */
function linkAt(state: EditorState): { from: number; to: number; href: string } | null {
  const { $from } = state.selection;
  const parent = $from.parent;
  const linkOf = (i: number) => (i >= 0 && i < parent.childCount ? marks.link!.isInSet(parent.child(i).marks) : null);
  let i = $from.index();
  let mark = linkOf(i);
  if (!mark && $from.textOffset === 0) mark = linkOf(--i);
  if (!mark) return null;
  let first = i;
  let last = i;
  while (first > 0 && mark.isInSet(parent.child(first - 1).marks)) first--;
  while (last + 1 < parent.childCount && mark.isInSet(parent.child(last + 1).marks)) last++;
  let from = $from.start();
  for (let k = 0; k < first; k++) from += parent.child(k).nodeSize;
  let to = from;
  for (let k = first; k <= last; k++) to += parent.child(k).nodeSize;
  return { from, to, href: String(mark.attrs.href) };
}

// ── Locked blocks: shown as they read, never edited ──────────────────────

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Plain text of an inline token, for showing a locked table's cells (links shown as their text). */
const inlineText = (children: readonly { type: string; content: string }[] | null) =>
  (children ?? []).map((c) => (c.type === "softbreak" || c.type === "hardbreak" ? " " : c.type === "image" ? "[image]" : c.content)).join("");

function tableDom(src: string): HTMLElement {
  const wrap = el("div", "table-wrap");
  let table: HTMLTableElement | null = null;
  let section: HTMLElement | null = null;
  let row: HTMLTableRowElement | null = null;
  let cell: HTMLTableCellElement | null = null;
  for (const t of md.parse(src, {})) {
    if (t.type === "table_open") wrap.append((table = el("table")));
    else if (t.type === "thead_open" || t.type === "tbody_open") table?.append((section = el(t.type === "thead_open" ? "thead" : "tbody")));
    else if (t.type === "tr_open") section?.append((row = el("tr")));
    else if (t.type === "th_open" || t.type === "td_open") {
      cell = el(t.type === "th_open" ? "th" : "td");
      const align = /text-align:(left|center|right)/.exec(String(t.attrGet("style") ?? ""))?.[1];
      if (align) cell.className = `al-${align}`;
      row?.append(cell);
    } else if (t.type === "inline" && cell) cell.textContent = inlineText(t.children);
  }
  return wrap;
}

class LockedView implements NodeView {
  dom: HTMLElement;
  constructor(node: PMNode) {
    this.dom = el("div", "locked");
    this.dom.contentEditable = "false";
    const what = node.attrs.kind === "table" ? "Table" : "This part";
    const label = el("div", "locked-label", `${what} · kept as it is. Change ${node.attrs.kind === "table" ? "tables" : "it"} from your AI for now.`);
    label.prepend(lockIcon());
    this.dom.append(label, node.attrs.kind === "table" ? tableDom(String(node.attrs.src)) : el("pre", "locked-src", String(node.attrs.src)));
  }
  stopEvent() {
    return false;
  }
  ignoreMutation() {
    return true;
  }
}

function lockIcon(): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const rect = document.createElementNS(ns, "rect");
  for (const [k, v] of Object.entries({ x: "5", y: "11", width: "14", height: "10", rx: "2" })) rect.setAttribute(k, v);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M8 11V7a4 4 0 0 1 8 0v4");
  svg.append(rect, path);
  return svg;
}

class ImageView implements NodeView {
  dom: HTMLElement;
  constructor(node: PMNode) {
    // Never loaded, as on the page view.
    const alt = String(node.attrs.alt ?? "").trim();
    this.dom = el("span", "blocked-img", alt ? `Image not shown: “${alt}”.` : "Image not shown.");
    this.dom.contentEditable = "false";
  }
}

// ── Mounting ─────────────────────────────────────────────────────────────

function mount(root: HTMLElement): void {
  const form = root.closest("form");
  const target = form?.querySelector<HTMLInputElement>('input[name="body_json"]');
  const place = root.querySelector<HTMLElement>(".editor-mount");
  const notice = root.querySelector<HTMLElement>(".editor-needs-js");
  if (!form || !target || !place) return;

  let loaded: Loaded;
  try {
    const body = JSON.parse(root.dataset.body ?? '""') as unknown;
    if (typeof body !== "string") throw new TypeError("body");
    loaded = load(body);
  } catch {
    if (notice) notice.textContent = "This page can't be opened in the editor. Change it from your AI.";
    return;
  }

  const buttons = new Map<string, HTMLButtonElement>();
  root.querySelectorAll<HTMLButtonElement>("button[data-cmd]").forEach((b) => buttons.set(b.dataset.cmd!, b));
  const styleSelect = root.querySelector<HTMLSelectElement>('select[data-cmd="style"]');
  const panel = root.querySelector<HTMLElement>(".link-panel");
  const panelInput = panel?.querySelector<HTMLInputElement>("input");

  const run = (command: Command) => {
    command(view.state, view.dispatch, view);
    view.focus();
  };

  function openLinkPanel(): boolean {
    if (!panel || !panelInput) return false;
    const link = linkAt(view.state);
    panel.hidden = false;
    panelInput.value = link?.href ?? "";
    panel.querySelector<HTMLButtonElement>('[data-link="remove"]')!.hidden = !link;
    panelInput.focus();
    panelInput.select();
    return true;
  }
  function closeLinkPanel(focus = true) {
    if (panel) panel.hidden = true;
    if (focus) view.focus();
  }
  function applyLink() {
    const href = panelInput?.value.trim() ?? "";
    if (!href) return removeLink();
    const { state } = view;
    const link = linkAt(state);
    const mark = marks.link!.create({ href, kind: "inline" });
    let tr: Transaction;
    if (link) tr = state.tr.removeMark(link.from, link.to, marks.link).addMark(link.from, link.to, mark);
    else if (state.selection.empty) {
      const from = state.selection.from;
      tr = state.tr.insertText(href, from).addMark(from, from + href.length, mark);
      tr.setSelection(TextSelection.create(tr.doc, from + href.length));
    } else tr = state.tr.addMark(state.selection.from, state.selection.to, mark);
    view.dispatch(tr.removeStoredMark(marks.link!));
    closeLinkPanel();
  }
  function removeLink() {
    const link = linkAt(view.state);
    if (link) view.dispatch(view.state.tr.removeMark(link.from, link.to, marks.link));
    closeLinkPanel();
  }

  let dirty = false;
  // What "unchanged" means: the text as loaded, then as last saved (edit in place).
  let baseline: PMNode = loaded.doc;
  let docDirty = false;
  const tellDirty = (now: boolean) => {
    if (now === docDirty) return;
    docDirty = now;
    form.dispatchEvent(new CustomEvent("wiki:dirty", { detail: now }));
  };
  let readOnly = false;
  const update = (state: EditorState) => {
    const style = styleOf(state);
    if (styleSelect) styleSelect.value = style;
    const set = (cmd: string, pressed: boolean | null, enabled = true) => {
      const b = buttons.get(cmd);
      if (!b) return;
      b.disabled = !enabled;
      if (pressed !== null) b.setAttribute("aria-pressed", String(pressed));
    };
    set("bold", markActive(state, marks.strong!));
    set("italic", markActive(state, marks.em!));
    set("link", Boolean(linkAt(state)));
    const list = ancestor(state, [nodes.bullet_list!, nodes.ordered_list!]);
    set("bullet", list?.node.type === nodes.bullet_list);
    set("ordered", list?.node.type === nodes.ordered_list);
    set("quote", Boolean(ancestor(state, [nodes.blockquote!])));
    set("undo", null, undoDepth(state) > 0);
    set("redo", null, redoDepth(state) > 0);
    const empty = state.doc.childCount === 1 && state.doc.firstChild!.type === nodes.paragraph && state.doc.firstChild!.content.size === 0;
    view?.dom.classList.toggle("is-empty", empty);
  };

  const state = EditorState.create({
    doc: loaded.doc,
    plugins: [
      history(),
      keymap({
        "Mod-z": undo,
        "Shift-Mod-z": redo,
        "Mod-y": redo,
        "Mod-b": toggleMark(marks.strong!),
        "Mod-i": toggleMark(marks.em!),
        "Mod-k": () => openLinkPanel(),
        Enter: splitListItem(nodes.list_item!),
        "Shift-Enter": hardBreak,
        "Mod-Enter": hardBreak,
        Tab: sinkListItem(nodes.list_item!),
        "Shift-Tab": liftListItem(nodes.list_item!),
      }),
      keymap(baseKeymap),
    ],
  });

  const view: EditorView = new EditorView(place, {
    state,
    attributes: {
      class: "prose",
      spellcheck: "true",
      role: "textbox",
      "aria-multiline": "true",
      "aria-labelledby": root.dataset.labelledby ?? "",
      "data-placeholder": root.dataset.placeholder ?? "",
    },
    nodeViews: { kept: (node) => new LockedView(node), image: (node) => new ImageView(node) },
    editable: () => !readOnly,
    dispatchTransaction(tr) {
      const next = view.state.apply(tr);
      view.updateState(next);
      if (tr.docChanged) {
        dirty = !next.doc.eq(baseline);
        tellDirty(dirty);
      }
      update(next);
    },
  });
  update(view.state);

  styleSelect?.addEventListener("change", () => run(setStyle(styleSelect.value as Style)));
  const commands: Record<string, () => void> = {
    bold: () => run(toggleMark(marks.strong!)),
    italic: () => run(toggleMark(marks.em!)),
    link: () => void openLinkPanel(),
    bullet: () => run(toggleList(nodes.bullet_list!)),
    ordered: () => run(toggleList(nodes.ordered_list!)),
    quote: () => run(toggleQuote),
    undo: () => run(undo),
    redo: () => run(redo),
  };
  for (const [cmd, button] of buttons) {
    button.addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection in the editor
    button.addEventListener("click", () => commands[cmd]?.());
  }
  panel?.querySelector('[data-link="apply"]')?.addEventListener("click", applyLink);
  panel?.querySelector('[data-link="remove"]')?.addEventListener("click", removeLink);
  panel?.querySelector('[data-link="cancel"]')?.addEventListener("click", () => closeLinkPanel());
  panelInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyLink();
    } else if (e.key === "Escape") {
      e.preventDefault(); // closes the link box only, not edit mode
      closeLinkPanel();
    }
  });

  root.querySelectorAll<HTMLElement>("[data-cmd]").forEach((c) => ((c as HTMLButtonElement).disabled = false));
  update(view.state);
  if (notice) notice.hidden = true;
  root.classList.add("ready");

  const inPlace = form.hasAttribute("data-inplace");
  const collect = () => (target.value = JSON.stringify(save(loaded, view.state.doc)));
  form.addEventListener("submit", () => {
    collect();
    if (!inPlace) dirty = false; // in place, the shell script says when it was saved
  });
  form.addEventListener("wiki:collect", collect);
  form.addEventListener("wiki:saved", () => {
    baseline = view.state.doc;
    dirty = false;
    tellDirty(false);
  });
  form.addEventListener("wiki:clean", () => {
    dirty = false;
  });
  form.addEventListener("wiki:readonly", (e) => {
    readOnly = (e as CustomEvent<boolean>).detail === true;
    root.dataset.readonly = String(readOnly);
    view.setProps({}); // editable() is asked again
    root.querySelectorAll<HTMLElement>("[data-cmd]").forEach((c) => ((c as HTMLButtonElement).disabled = readOnly));
    if (!readOnly) update(view.state);
  });
  form.addEventListener("wiki:focus", () => view.focus());
  form.dataset.editorReady = "1";
  form.querySelectorAll<HTMLButtonElement>("[data-needs-editor]").forEach((b) => (b.disabled = false));
  // Typed text is not lost by leaving the page by accident.
  window.addEventListener("beforeunload", (e) => {
    if (dirty) e.preventDefault();
  });
  form.querySelectorAll<HTMLInputElement>("input[type=text], select").forEach((i) => i.addEventListener("input", () => (dirty = true)));
  form.dispatchEvent(new CustomEvent("wiki:editor-ready"));
}

document.querySelectorAll<HTMLElement>("[data-editor]").forEach(mount);

// New page: the file name follows the title until the person changes it
// (the same rule as core's fileNameFor, which decides when it is left empty).
const titleInput = document.querySelector<HTMLInputElement>("input[data-title]");
const fileInput = document.querySelector<HTMLInputElement>("input[data-file]");
if (titleInput && fileInput) {
  const slug = (title: string) => {
    const s = title
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .replace(/-+$/, "");
    return s ? `${s}.md` : "";
  };
  // Opened from New page or New folder in the panel: the file goes in that folder.
  const folder = fileInput.dataset.folder ? `${fileInput.dataset.folder}/` : "";
  let follow = fileInput.value === "" || fileInput.value === folder || fileInput.value === folder + slug(titleInput.value);
  fileInput.addEventListener("input", () => (follow = fileInput.value === "" || fileInput.value === folder));
  titleInput.addEventListener("input", () => {
    if (follow) fileInput.value = folder + slug(titleInput.value);
  });
}
