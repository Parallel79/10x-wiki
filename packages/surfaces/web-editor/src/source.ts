/**
 * Markdown in, Markdown out, without disturbing what the person didn't touch
 * (S6 decision 2). No DOM here: this runs in the browser inside the editor,
 * and in Node under test.
 *
 * - load() parses the page text (everything below the frontmatter, which
 *   never reaches the browser) with the same markdown-it settings as the page
 *   view, one top-level block at a time. Each block remembers its exact
 *   source lines; the text between blocks (blank lines and reference
 *   definitions) is kept as "gaps".
 * - A block the editor can't represent exactly becomes a locked block that
 *   carries its source: tables, and any block whose Markdown wouldn't read
 *   back the same after the editor wrote it out again.
 * - save() writes the source of every block that is unchanged, byte for
 *   byte, and Markdown only for the blocks the person changed or added.
 *   Reference definitions are always kept. If nothing changed, the text
 *   comes back exactly as it was.
 * - Links keep their form: [text](url), [text][ref], [text][], [text],
 *   <url> or a bare URL, unless the person changed the link itself.
 */
import MarkdownIt from "markdown-it";
import type { Env, StateInline, Token } from "markdown-it";

type References = NonNullable<Env["references"]>;
import { defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, type MarkdownSerializerState, schema as baseSchema } from "prosemirror-markdown";
import { Schema, type Mark, type Node as PMNode, type NodeSpec } from "prosemirror-model";

// ── markdown-it, set up exactly like the page view (packages/surfaces/web) ──

export const md = new MarkdownIt({ html: false, linkify: true, typographer: false, breaks: false });

export type LinkKind = "inline" | "full" | "collapsed" | "shortcut" | "autolink" | "linkify";
type LinkMeta = {
  kind: LinkKind;
  label: string | null;
  text: string;
} & Record<string, unknown>;

/** Notes how each [link] was written, so an edited block can write it the same way. */
type InlineRule = (state: StateInline, silent: boolean) => boolean;
const rules = (md.inline.ruler as unknown as { __rules__: { name: string; fn: InlineRule }[] }).__rules__;
const linkRule = rules.find((r) => r.name === "link")!.fn;
md.inline.ruler.at("link", (state, silent) => {
  const start = state.pos;
  const before = state.tokens.length;
  const ok = linkRule(state, silent);
  if (ok && !silent) {
    // Pending text is flushed into a token first, so the link may not be the first new token.
    const open = state.tokens.slice(before).find((t) => t.type === "link_open");
    const labelEnd = state.md.helpers.parseLinkLabel(state, start, true);
    if (open?.type === "link_open" && labelEnd >= 0) {
      const rest = state.src.slice(labelEnd + 1, state.pos);
      const label = state.src.slice(start + 1, labelEnd);
      const meta: LinkMeta =
        rest.startsWith("(") ? { kind: "inline", label: null, text: "" }
        : rest === "" ? { kind: "shortcut", label, text: "" }
        : rest === "[]" ? { kind: "collapsed", label, text: "" }
        : { kind: "full", label: rest.slice(1, -1), text: "" };
      open.meta = meta;
    }
  }
  return ok;
});

// ── The editor's document model ──────────────────────────────────────────

const nodes = baseSchema.spec.nodes
  .update("bullet_list", { ...(baseSchema.spec.nodes.get("bullet_list") as NodeSpec), attrs: { tight: { default: false }, bullet: { default: "-" } } })
  .update("ordered_list", { ...(baseSchema.spec.nodes.get("ordered_list") as NodeSpec), attrs: { order: { default: 1 }, tight: { default: false }, delim: { default: "." } } })
  .update("code_block", { ...(baseSchema.spec.nodes.get("code_block") as NodeSpec), attrs: { params: { default: "" }, markup: { default: "```" } } })
  .update("horizontal_rule", { ...(baseSchema.spec.nodes.get("horizontal_rule") as NodeSpec), attrs: { markup: { default: "---" } } })
  .addToEnd("kept", {
    group: "block",
    atom: true,
    selectable: true,
    draggable: false,
    attrs: { src: { default: "" }, kind: { default: "other" } },
    toDOM: (node) => ["div", { class: "locked", "data-kind": node.attrs.kind }, ["pre", node.attrs.src]],
  });

const marks = baseSchema.spec.marks
  .update("em", { ...baseSchema.spec.marks.get("em")!, attrs: { markup: { default: "*" } } })
  .update("strong", { ...baseSchema.spec.marks.get("strong")!, attrs: { markup: { default: "**" } } })
  .update("link", {
    attrs: { href: {}, title: { default: null }, kind: { default: "inline" }, label: { default: null }, text: { default: null } },
    inclusive: false,
    // Never a live link inside the editor: no href, so nothing can navigate or run.
    toDOM: (mark) => ["a", { class: "ed-link", title: mark.attrs.href }, 0],
    parseDOM: [{ tag: "a[href]", getAttrs: (dom) => ({ href: (dom as HTMLElement).getAttribute("href"), title: (dom as HTMLElement).getAttribute("title") }) }],
  })
  .addToEnd("strike", { parseDOM: [{ tag: "s" }, { tag: "del" }], toDOM: () => ["s", 0] });

export const schema = new Schema({ nodes, marks });

// ── Parsing ──────────────────────────────────────────────────────────────

const listIsTight = (tokens: Token[], i: number) => {
  while (++i < tokens.length) if (tokens[i]!.type !== "list_item_open") return tokens[i]!.hidden;
  return false;
};
const noText = (s: string | null | undefined) => s ?? "";

let current: Token[] = [];
const parser = new MarkdownParser(schema, { parse: () => current }, {
  blockquote: { block: "blockquote" },
  paragraph: { block: "paragraph" },
  list_item: { block: "list_item" },
  bullet_list: { block: "bullet_list", getAttrs: (tok, tokens, i) => ({ tight: listIsTight(tokens, i), bullet: tok.markup || "-" }) },
  ordered_list: {
    block: "ordered_list",
    getAttrs: (tok, tokens, i) => ({ order: Number(tok.attrGet("start")) || 1, tight: listIsTight(tokens, i), delim: tok.markup || "." }),
  },
  heading: { block: "heading", getAttrs: (tok) => ({ level: Number(tok.tag.slice(1)) }) },
  // An indented code block is written back fenced if edited, so it reads as a fenced one.
  code_block: { block: "code_block", noCloseToken: true, getAttrs: () => ({ params: "", markup: "```" }) },
  fence: { block: "code_block", noCloseToken: true, getAttrs: (tok) => ({ params: noText(tok.info), markup: tok.markup }) },
  hr: { node: "horizontal_rule", getAttrs: (tok) => ({ markup: tok.markup }) },
  image: {
    node: "image",
    getAttrs: (tok) => ({ src: tok.attrGet("src"), title: tok.attrGet("title") || null, alt: tok.children?.[0]?.content || null }),
  },
  hardbreak: { node: "hard_break" },
  em: { mark: "em", getAttrs: (tok) => ({ markup: tok.markup }) },
  strong: { mark: "strong", getAttrs: (tok) => ({ markup: tok.markup }) },
  s: { mark: "strike" },
  link: {
    mark: "link",
    getAttrs: (tok) => {
      const meta = (tok.meta ?? { kind: "inline", label: null, text: "" }) as unknown as LinkMeta;
      return { href: tok.attrGet("href"), title: tok.attrGet("title") || null, kind: meta.kind, label: meta.label, text: meta.text };
    },
  },
  code_inline: { mark: "code", noCloseToken: true },
});

const BLOCK_TOKENS = new Set(["paragraph", "heading", "bullet_list", "ordered_list", "list_item", "blockquote", "fence", "code_block", "hr", "inline"]);
const INLINE_TOKENS = new Set(["text", "softbreak", "hardbreak", "strong", "em", "s", "link", "code_inline", "image"]);
const bare = (type: string) => type.replace(/_(open|close)$/, "");

/** Readies one block's tokens: notes link text and kind, keeps line breaks inside paragraphs. Null if unsupported. */
function prepare(tokens: Token[]): Token[] | null {
  const blocks: string[] = [];
  for (const t of tokens) {
    if (!BLOCK_TOKENS.has(bare(t.type))) return null;
    if (t.nesting === 1) blocks.push(t.type);
    if (t.nesting === -1) blocks.pop();
    if (t.type !== "inline") continue;
    const children = t.children ?? [];
    for (let i = 0; i < children.length; i++) {
      const c = children[i]!;
      if (!INLINE_TOKENS.has(bare(c.type))) return null;
      if (c.type === "softbreak") {
        // In a heading a line break is a space; in a paragraph it stays a line break.
        c.type = "text";
        c.content = blocks.at(-1) === "heading_open" ? " " : "\n";
      }
      if (c.type === "link_open") {
        let text = "";
        for (let j = i + 1; j < children.length && children[j]!.type !== "link_close"; j++) text += children[j]!.type === "softbreak" ? "\n" : children[j]!.content;
        const meta = (c.meta as LinkMeta | null) ?? { kind: c.markup === "autolink" ? "autolink" : c.markup === "linkify" ? "linkify" : "inline", label: null, text: "" };
        c.meta = { ...meta, text };
      }
    }
  }
  return tokens;
}

function parseTokens(tokens: Token[]): PMNode | null {
  const ready = prepare(tokens);
  if (!ready) return null;
  current = ready;
  try {
    const doc = parser.parse("");
    return doc.childCount === 1 ? doc.child(0) : null;
  } catch {
    return null;
  } finally {
    current = [];
  }
}

/** Lines exactly as markdown-it counts them (CR, LF and CRLF all end a line), each with its line ending. */
function lines(text: string): string[] {
  return text.match(/[^\r\n]*(?:\r\n?|\n)|[^\r\n]+$/g) ?? [];
}

/** Top-level blocks of a token stream: [first token index, last token index]. */
function topLevel(tokens: Token[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.level !== 0 || t.nesting === -1) continue;
    let j = i;
    if (t.nesting === 1) for (let depth = 0; j < tokens.length; j++) if ((depth += tokens[j]!.nesting) === 0) break;
    out.push([i, j]);
    i = j;
  }
  return out;
}

export interface Block {
  readonly src: string;
  readonly node: PMNode;
}
export interface Loaded {
  readonly body: string;
  readonly doc: PMNode;
  readonly blocks: readonly Block[];
  /** gaps[0] is before the first block, gaps[i] between blocks i-1 and i, the last after the last block. */
  readonly gaps: readonly string[];
  /** The line ending to use for anything new. */
  readonly eol: "\n" | "\r\n";
  /** How many blocks are locked, by kind. */
  readonly locked: Readonly<Record<string, number>>;
}

/** Parses the text below a page's frontmatter into the editor's document. */
export function load(body: string): Loaded {
  const env: { references?: References } = {};
  const tokens = md.parse(body, env);
  const all = lines(body);
  const blocks: Block[] = [];
  const gaps: string[] = [];
  const locked: Record<string, number> = {};
  let line = 0;
  for (const [i, j] of topLevel(tokens)) {
    const [start, end] = tokens[i]!.map!;
    gaps.push(all.slice(line, start).join(""));
    line = end;
    const src = all.slice(start, end).join("");
    let node = parseTokens(tokens.slice(i, j + 1));
    if (node && !readsBack(node, env.references)) node = null;
    if (!node) {
      const kind = tokens[i]!.type === "table_open" ? "table" : "other";
      locked[kind] = (locked[kind] ?? 0) + 1;
      node = schema.nodes.kept!.create({ src, kind });
    }
    blocks.push({ src, node });
  }
  gaps.push(all.slice(line).join(""));
  const doc = schema.node("doc", null, blocks.length ? blocks.map((b) => b.node) : [schema.nodes.paragraph!.create()]);
  const crlf = (body.match(/\r\n/g) ?? []).length;
  const lf = (body.match(/(?<!\r)\n/g) ?? []).length;
  return { body, doc, blocks, gaps, eol: crlf > lf ? "\r\n" : "\n", locked };
}

/** True when the editor's Markdown for this block reads back as the same block. */
function readsBack(node: PMNode, references: References | undefined): boolean {
  const text = serializer.serialize(schema.node("doc", null, [node]));
  const tokens = md.parse(text, references ? { references } : {});
  const blocks = topLevel(tokens);
  if (blocks.length !== 1) return false;
  const again = parseTokens(tokens);
  return again !== null && again.eq(node);
}

// ── Writing Markdown for changed blocks ──────────────────────────────────

/** The serializer's working fields that its type definitions leave out. */
type State = MarkdownSerializerState & { inAutolink?: boolean; out: string; atBlockStart: boolean; [k: string]: unknown };

/** Escapes text so it reads back as the same text, including at the start of every line. */
function escapeText(state: State, text: string): string {
  return text
    .split("\n")
    .map((line, i) => {
      const lineStart = i > 0 || state.atBlockStart;
      // Markdown drops spaces at the start of a line (or turns four into code), so don't write them.
      let s = state.esc(lineStart ? line.replace(/^[ \t]+/, "") : line, lineStart);
      if (lineStart) s = s.replace(/^=/, "\\=").replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2");
      return s;
    })
    .join("\n");
}

const wordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

/** The first character after a run of a mark, if text follows. */
function charAfterRun(parent: PMNode, index: number, mark: Mark): string | undefined {
  let i = index;
  while (i < parent.childCount && mark.isInSet(parent.child(i).marks)) i++;
  const next = i < parent.childCount ? parent.child(i) : null;
  return next?.isText ? next.text![0] : undefined;
}

/** Emphasis keeps its * or _, except where an _ would touch a letter and stop working. */
function delimiter(name: "em" | "strong") {
  const key = `${name}:markup`;
  return {
    open(state: MarkdownSerializerState, mark: Mark, parent: PMNode, index: number) {
      const s = state as State;
      let markup = String(mark.attrs.markup || (name === "em" ? "*" : "**"));
      if (markup.startsWith("_") && (wordChar(s.out.at(-1)) || wordChar(charAfterRun(parent, index, mark)))) markup = markup.replace(/_/g, "*");
      s[key] = markup;
      return markup;
    },
    close: (state: MarkdownSerializerState) => String((state as State)[key]),
    mixable: true,
    expelEnclosingWhitespace: true,
  };
}

/** Whether a link's run is one text node with no other marks, and its text. */
function linkRun(parent: PMNode, index: number, mark: Mark): { text: string; plain: boolean } {
  const first = parent.child(index);
  const second = index + 1 < parent.childCount ? parent.child(index + 1) : null;
  const plain = first.isText && first.marks.length === 1 && !(second && mark.isInSet(second.marks));
  return { text: plain ? first.text! : "", plain };
}

/** Marks where a link's text starts in the output, so its close can see what was written. */
const START = "\uE000\uE001";

export const serializer = new MarkdownSerializer(
  {
    blockquote: (state, node) => state.wrapBlock("> ", null, node, () => state.renderContent(node)),
    code_block(state, node) {
      let fence = String(node.attrs.markup || "```");
      const ch = fence[0]!;
      const longest = Math.max(0, ...(node.textContent.match(ch === "~" ? /~+/g : /`+/g) ?? []).map((r) => r.length));
      if (longest >= fence.length) fence = ch.repeat(longest + 1);
      state.write(`${fence}${String(node.attrs.params || "")}\n`);
      state.text(node.textContent, false);
      state.write("\n");
      state.write(fence);
      state.closeBlock(node);
    },
    heading(state, node) {
      state.write(`${"#".repeat(node.attrs.level as number)} `);
      state.renderInline(node, false);
      state.closeBlock(node);
    },
    horizontal_rule(state, node) {
      state.write(String(node.attrs.markup || "---"));
      state.closeBlock(node);
    },
    bullet_list: (state, node) => state.renderList(node, "  ", () => `${String(node.attrs.bullet || "-")} `),
    ordered_list(state, node) {
      const start = (node.attrs.order as number) ?? 1;
      const width = String(start + node.childCount - 1).length;
      const delim = String(node.attrs.delim || ".");
      state.renderList(node, " ".repeat(width + 2), (i) => {
        const n = String(start + i);
        return `${" ".repeat(width - n.length)}${n}${delim} `;
      });
    },
    list_item: (state, node) => state.renderContent(node),
    paragraph(state, node) {
      state.renderInline(node);
      state.closeBlock(node);
    },
    image(state, node) {
      const title = node.attrs.title ? ` "${String(node.attrs.title).replace(/"/g, '\\"')}"` : "";
      state.write(`![${state.esc(String(node.attrs.alt || ""))}](${String(node.attrs.src).replace(/[()]/g, "\\$&").replace(/\s/g, encodeURIComponent)}${title})`);
    },
    hard_break(state, node, parent, index) {
      for (let i = index + 1; i < parent.childCount; i++)
        if (parent.child(i).type !== node.type) {
          state.write("\\\n");
          return;
        }
    },
    text(state, node) {
      const s = state as State;
      state.text(s.inAutolink ? node.text! : escapeText(s, node.text!), false);
    },
    kept(state, node) {
      state.text(String(node.attrs.src).replace(/\r?\n$/, ""), false);
      state.closeBlock(node);
    },
  },
  {
    em: delimiter("em"),
    strong: delimiter("strong"),
    strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
    code: defaultMarkdownSerializer.marks.code!,
    link: {
      open(state, mark, parent, index) {
        const s = state as State;
        const { kind, text } = mark.attrs as { kind: LinkKind; text: string | null };
        const run = linkRun(parent, index, mark);
        const raw = (kind === "autolink" || kind === "linkify") && run.plain && run.text === text ? kind : null;
        s.inAutolink = raw !== null;
        s["link:raw"] = raw;
        return raw === "autolink" ? "<" : raw === "linkify" ? "" : `[${START}`;
      },
      close(state, mark) {
        const s = state as State;
        const raw = s["link:raw"] as LinkKind | null;
        s.inAutolink = false;
        if (raw) return raw === "autolink" ? ">" : "";
        const at = s.out.lastIndexOf(START);
        const inner = at >= 0 ? s.out.slice(at + START.length) : "";
        if (at >= 0) s.out = s.out.slice(0, at) + inner;
        const { href, title, kind, label } = mark.attrs as { href: string; title: string | null; kind: LinkKind; label: string | null };
        if (label !== null && (kind === "full" || kind === "collapsed" || kind === "shortcut")) {
          if (kind === "full" || inner !== label) return `][${label}]`;
          return kind === "collapsed" ? "][]" : "]";
        }
        const t = title ? ` "${title.replace(/"/g, '\\"')}"` : "";
        return `](${href.replace(/[()"]/g, "\\$&").replace(/\s/g, encodeURIComponent)}${t})`;
      },
      mixable: true,
    },
  },
  { hardBreakNodeName: "hard_break" },
);

/** How a block's source ends: its last line break and any blank lines it includes (a list can end with one). */
function ending(src: string): string {
  return /(?:\r\n?|\n)(?:[ \t]*(?:\r\n?|\n))*$/.exec(src)?.[0] ?? "";
}

/** Markdown for one block the person added or changed, without its final line break. */
function write(node: PMNode): string {
  return serializer.serialize(schema.node("doc", null, [node])).replace(/\n+$/, "");
}

/**
 * The page text for an edited document. Unchanged blocks are written from
 * their source, byte for byte, with the text between them. Where the person
 * changed blocks one for one, the new Markdown takes each old block's place
 * and everything around it stays as it was. Otherwise new blocks are set
 * apart by blank lines and any reference definitions in between are kept.
 * Returns the original text exactly when nothing changed.
 */
export function save(loaded: Loaded, doc: PMNode): string {
  if (doc.eq(loaded.doc)) return loaded.body;
  const { blocks, gaps, eol } = loaded;
  const n = blocks.length;

  // Each child is an original block (its index), matched in order, or new Markdown.
  const items: (number | string)[] = [];
  let from = 0;
  doc.forEach((node) => {
    for (let k = from; k < n; k++)
      if (blocks[k]!.node.eq(node)) {
        items.push(k);
        from = k + 1;
        return;
      }
    const text = write(node);
    if (text.trim() !== "") items.push(eol === "\n" ? text : text.replace(/\n/g, eol));
  });

  let out = "";
  let started = false; // something below the leading blank lines has been written
  const endLine = () => {
    if (out !== "" && !/[\r\n]$/.test(out)) out += eol;
  };
  const chunk = (text: string) => {
    endLine();
    if (started) out += eol;
    out += text;
    started = true;
  };

  let prev = -1;
  let pending: string[] = [];
  /** Writes what comes between original block `prev` and original block `next` (n: the end). */
  const segment = (next: number) => {
    const replaced = next - prev - 1;
    if (pending.length === replaced) {
      for (let t = 0; t < replaced; t++) {
        const k = prev + 1 + t;
        out += gaps[k]! + pending[t]! + ending(blocks[k]!.src);
        started = true;
      }
      out += gaps[next]!;
      return;
    }
    if (prev === -1) out += gaps[0]!;
    const definitions: string[] = [];
    for (let g = Math.max(prev + 1, 1); g <= next && g < gaps.length; g++)
      for (const l of lines(gaps[g]!)) if (l.trim() !== "") definitions.push(/[\r\n]$/.test(l) ? l : l + eol);
    for (const text of pending) chunk(text + eol);
    if (definitions.length) chunk(definitions.join(""));
    if (next < n) {
      endLine();
      if (started) out += eol;
    }
  };

  for (const item of items) {
    if (typeof item === "string") {
      pending.push(item);
      continue;
    }
    segment(item);
    out += blocks[item]!.src;
    started = true;
    prev = item;
    pending = [];
  }
  segment(n);
  return out;
}
