/**
 * Page Markdown to safe HTML (spec 7.1). Page content is written by AI from
 * untrusted sources, so:
 *
 * - markdown-it runs with raw HTML off: any HTML in a page shows as text.
 * - Links are rewritten here. A relative link to a page or source in the
 *   bundle opens it in the app; http(s) and mailto links go through the
 *   "you are leaving this bundle" step; anything else (javascript:, data:,
 *   links that climb out of the bundle) becomes plain text.
 * - Images are never loaded. A placeholder says what was there.
 * - Obsidian's own syntax (D94, plugin spec S-9): [[wikilinks]] and
 *   [[page|alias]] become links to pages in the bundle, > [!note] callouts
 *   become boxes, and ![[embeds]] become a labelled placeholder: nothing is
 *   loaded or pulled in.
 * - Nothing the AI reads is hidden from people (security review AI-M1): an
 *   HTML comment shows as a "Hidden note in this page" block (only the
 *   generated pages' own note is dropped), and link definitions with a
 *   title are listed under the text as "Link notes".
 * - The addresses written for one page have a limit (D196): a page can use
 *   one address many times. Past it, links show as their text, and a line
 *   above the text says so.
 * - The tables on one page have a limit too (D197): on the empty cells added
 *   to fill short rows, and on cells of any kind.
 * - The output then goes through our own allow-list sanitiser, which keeps
 *   only the tags and attributes this renderer emits, so a renderer bug
 *   can't let markup through.
 */
import MarkdownIt from "markdown-it";
import type { RendererRule, StateBlock, StateCore, StateInline, Token } from "markdown-it";
import { GENERATED_NOTE, isAttachment, newScan, resolvePath, wikilinkAt, wikilinkPath as corePath, type Wikilink, type WikilinkScan } from "@10x-wiki/core";
import { bundleHref, escape } from "./html";

export interface RenderContext {
  readonly bundle: string;
  /** The page being shown, for resolving relative links. */
  readonly path: string;
  /** Dropped from the top of the text when the page opens with it as its first heading. */
  readonly title?: string;
  /**
   * The bundle's pages, for finding where a [[wikilink]] goes as Obsidian
   * does (by file name anywhere). Without it, a link goes to the path it
   * names, beside the page.
   */
  readonly pages?: ReadonlySet<string> | undefined;
}

interface State {
  ctx: RenderContext;
  /** One entry per open link: whether its <a> was written. */
  links: boolean[];
  /** The fence info string that marks a hidden note, new each render so a page can't write one. */
  note: string;
  /** Characters of link addresses this page may still write (D196). */
  room: number;
  /** A link was shown as text because the room ran out. No link is written after it. */
  full: boolean;
  /** What each address in the page came to, so one used many times is worked out once. */
  targets: Map<string, ReturnType<typeof linkTarget>>;
  /** The same for images: whether the address is on another website. */
  remote: Map<string, boolean>;
  /** The same for [[wiki links]]: the page each target names, or null. */
  wiki: Map<string, string | null>;
  /** Table cells and rows this page may still draw, and how many of them may be empty ones added to fill a row (D197). */
  cells: number;
  added: number;
}
/** Our state rides in markdown-it's env object, under one key. */
const KEY = "tenxWiki";
const state = (env: unknown) => (env as Record<string, State>)[KEY]!;
const attr = (token: Token, name: string) => String(token.attrGet(name) ?? "");

const md = new MarkdownIt({ html: false, linkify: true, typographer: false, breaks: false });

/**
 * The most characters of link addresses one page may write: this, or
 * LINK_ROOM_PER_CHAR for each character of its text if that is more. The
 * second is for a very large bank's generated index, where every link must work.
 */
const LINK_ROOM = 1_000_000;
const LINK_ROOM_PER_CHAR = 4;

/**
 * The target, with its href escaped, if the page has room for it; null to
 * show the link's text only. Every address the page writes goes through here.
 */
function fit<T extends { readonly href: string }>(s: State, target: () => T | null): T | null {
  if (s.full) return null;
  const t = target();
  if (!t) return null;
  const href = escape(t.href);
  if (href.length > s.room) {
    s.full = true;
    return null;
  }
  s.room -= href.length;
  return { ...t, href };
}

function once<T>(seen: Map<string, T>, address: string, work: () => T): T {
  if (!seen.has(address)) seen.set(address, work());
  return seen.get(address)!;
}
/** linkTarget, worked out once for each address in a page, refused ones too (D196). */
const targetOf = (s: State, href: string) => once(s.targets, href, () => linkTarget(href, s.ctx));

type Rule = RendererRule;
const rules = md.renderer.rules as Record<string, Rule>;

rules.link_open = (tokens, idx, _options, env) => {
  const s = state(env);
  const target = fit(s, () => targetOf(s, attr(tokens[idx]!, "href")));
  s.links.push(target !== null);
  if (!target) return "";
  return target.external ? `<a class="ext" href="${target.href}" rel="noopener noreferrer">` : `<a href="${target.href}">`;
};
rules.link_close = (_tokens, _idx, _options, env) => (state(env).links.pop() ? "</a>" : "");

rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!;
  const alt = self.renderInlineAsText(token.children ?? [], options, env).trim();
  const src = attr(token, "src");
  const what = alt ? `Image not shown: “${escape(alt)}”.` : "Image not shown.";
  const why = once(state(env).remote, src, () => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) ? " Images from other websites are blocked, because loading them can leak what you read." : "";
  return `<span class="blocked-img">${what}${why}</span>`;
};

const fence = rules.fence!;
rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!;
  if (token.info !== state(env).note) return fence(tokens, idx, options, env, self);
  return `<div class="hidden-note"><p><strong>Hidden note in this page.</strong> It doesn't show in the text, but an AI reading the page reads it.</p><pre>${escape(token.content.replace(/\n$/, ""))}</pre></div>\n`;
};

// ── Tables (D197) ─────────────────────────────────────────────────────────

/** The most table cells one page may draw, counting each row as one more: a row takes about as much memory. The rows after that show as text. */
const CELL_ROOM = 100_000;
/** The most of them that may be empty cells added to rows shorter than the header. After that, short rows stay short. */
const ADDED_ROOM = 10_000;

/** How many cells a table row has, split as markdown-it splits it: at each "|" with no "\\" before it, the outer ones apart. */
function cellsIn(line: string): number {
  const row = line.trim();
  let n = 1;
  let last = -1;
  for (let i = row.indexOf("|"); i >= 0; i = row.indexOf("|", i + 1)) {
    if (row[i - 1] === "\\") continue;
    n++;
    last = i;
  }
  if (row.startsWith("|")) n--;
  if (n > 0 && last === row.length - 1) n--;
  return n;
}

type BlockRule = (s: StateBlock, start: number, end: number, silent: boolean) => boolean;
const tableRule = (md.block.ruler as unknown as { __rules__: { name: string; fn: BlockRule; alt: string[] }[] }).__rules__.find((r) => r.name === "table")!;
const table = tableRule.fn;

/** One line of the block being read, without its indent. */
const lineAt = (s: StateBlock, n: number) => s.src.slice(s.bMarks[n]! + s.tShift[n]!, s.eMarks[n]);

/**
 * Shows a table's lines, from this one to the table's end, as one paragraph
 * of the text as written. Left to the other rules, a row that looks like a
 * link definition would vanish. The table ends where markdown-it ends it.
 */
function tableAsText(s: StateBlock, from: number, end: number, head: number): void {
  const others = s.md.block.ruler.getRules("blockquote");
  const parent = s.parentType;
  s.parentType = "table";
  let next = from + head; // the header and its dashes are known to belong
  while (next < end && s.sCount[next]! >= s.blkIndent && s.sCount[next]! - s.blkIndent < 4 && lineAt(s, next).trim() && !others.some((rule) => rule(s, next, end, true))) next++;
  s.parentType = parent;
  if (next === from) return;
  s.push("paragraph_open", "p", 1).map = [from, next];
  const text = s.push("inline", "", 0);
  text.content = Array.from({ length: next - from }, (_, i) => lineAt(s, from + i).trim()).join("\n");
  text.map = [from, next];
  text.children = [];
  s.push("paragraph_close", "p", -1);
  s.line = next;
  state(s.env).cells = 0; // later tables are text too
}

/**
 * markdown-it's own table rule, with the page's two limits. The rule makes
 * each token through s.push, so for one table that is ours: it passes over an
 * added cell there is no room for, before it takes memory, and ends the table
 * before the first row that doesn't fit. Linear: each row is counted once.
 */
md.block.ruler.at("table", (s: StateBlock, start: number, end: number, silent: boolean) => {
  const page = state(s.env);
  if (silent) return table(s, start, end, silent);
  if (cellsIn(lineAt(s, start)) + 1 > page.cells) {
    if (!table(s, start, end, true)) return false; // not a table
    tableAsText(s, start, end, 2);
    return true;
  }

  const push = s.push;
  const passedOver = {} as Token;
  let columns = 0;
  let row = start; // the line being read; the one under the header is only dashes
  let written = 0; // cells its text has
  let col = 0;
  let skip = false;
  let stop: { line: number; indent: number } | null = null;
  s.push = (type, tag, nesting) => {
    if (type === "th_open") {
      columns++;
      page.cells--;
    } else if (type === "tr_open") {
      page.cells--;
      written = cellsIn(lineAt(s, row));
      col = 0;
    } else if (type === "td_open") {
      const added = col++ >= written;
      skip = added && page.added <= 0;
      if (added && !skip) page.added--;
      if (!skip) page.cells--;
    } else if (type === "tr_close") {
      skip = false;
      row = row === start ? start + 2 : row + 1;
      if (row < end) {
        const has = Math.min(cellsIn(lineAt(s, row)), columns);
        if (has + Math.min(columns - has, page.added) + 1 > page.cells) {
          // A line indented less than its block ends the table. Put back below.
          stop = { line: row, indent: s.sCount[row]! };
          s.sCount[row] = -1;
        }
      }
    }
    return skip ? passedOver : push.call(s, type, tag, nesting);
  };
  const found = table(s, start, end, silent);
  s.push = push;
  const at = stop as { line: number; indent: number } | null;
  if (at) {
    s.sCount[at.line] = at.indent;
    tableAsText(s, at.line, end, 0);
  }
  return found;
}, { alt: tableRule.alt });

// ── Obsidian syntax (D94) ─────────────────────────────────────────────────

/**
 * [[target#heading|alias]] and ![[embed]], on one line, read by core's
 * parser (D103: one link parser for the web app and health-check). Linear
 * over a whole paragraph (security review ST1): the scan state rides on
 * markdown-it's state and moves forward with it.
 */
function wikilink(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const scan = ((state as unknown as { wikilinkScan?: WikilinkScan }).wikilinkScan ??= newScan(src));
  const found = wikilinkAt(src, state.pos, state.posMax, scan);
  if (!found) return false;
  if (!silent) state.push("wikilink", "", 0).meta = { ...found.link };
  state.pos = found.end;
  return true;
}
md.inline.ruler.before("link", "wikilink", wikilink);

/** The page a [[target]] names, or null (core's wikilinkPath, with this page and the bundle's pages). */
export function wikilinkPath(target: string, ctx: RenderContext): string | null {
  return corePath(target, ctx.path, ctx.pages);
}

rules.wikilink = (tokens, idx, _options, env) => {
  const s = state(env);
  const ctx = s.ctx;
  const w = tokens[idx]!.meta as unknown as Wikilink;
  const label = w.alias ?? (w.target ? `${w.target}${w.heading ? ` › ${w.heading}` : ""}` : (w.heading ?? ""));
  if (!w.target) return escape(label); // [[#heading]]: a place in this page
  if (isAttachment(w.target)) {
    return w.embed ? `<span class="embed">Embedded file not shown: “${escape(w.target)}”. Attachments aren't synced or shown here.</span>` : escape(label);
  }
  const path = once(s.wiki, w.target, () => wikilinkPath(w.target, ctx));
  const target = path ? fit(s, () => ({ href: bundleHref(ctx.bundle, path) })) : null;
  const link = target ? `<a href="${target.href}">${escape(label)}</a>` : path ? escape(label) : `<span class="wikilink-missing">${escape(label)}</span>`;
  return w.embed ? `<span class="embed">Embedded note not shown here: ${link}.</span>` : link;
};

/** Callout kinds we draw; any other shows as a note. Obsidian's aliases map to these. */
const CALLOUTS: Record<string, string> = {
  note: "note", abstract: "info", summary: "info", tldr: "info", info: "info", todo: "info",
  tip: "tip", hint: "tip", important: "tip", success: "success", check: "success", done: "success",
  question: "question", help: "question", faq: "question", warning: "warning", caution: "warning", attention: "warning",
  failure: "danger", fail: "danger", missing: "danger", danger: "danger", error: "danger", bug: "danger",
  example: "note", quote: "quote", cite: "quote",
};
const CALLOUT = /^\[!([A-Za-z][\w-]{0,40})\][+-]?(?:[ \t]+([^\n]*))?(?:\n|$)/;

/**
 * A blockquote whose first line is [!kind] Title is a callout (Obsidian).
 * Runs before inline parsing: the marker line becomes the box's title, the
 * rest stays the quote's text.
 */
function callouts(s: StateCore): void {
  const tokens = s.tokens;
  for (let i = 0; i < tokens.length; i++) {
    const open = tokens[i]!;
    if (open.type !== "blockquote_open" || tokens[i + 1]?.type !== "paragraph_open" || tokens[i + 2]?.type !== "inline") continue;
    const inline = tokens[i + 2]!;
    const m = CALLOUT.exec(inline.content);
    if (!m) continue;
    const kind = m[1]!.toLowerCase();
    open.meta = { callout: CALLOUTS[kind] ?? "note", title: (m[2] ?? "").trim() || kind.charAt(0).toUpperCase() + kind.slice(1) };
    for (let j = i + 1, depth = 0; j < tokens.length; j++) {
      const t = tokens[j]!;
      if (t.type === "blockquote_open") depth++;
      else if (t.type === "blockquote_close" && depth-- === 0) {
        t.meta = { callout: true };
        break;
      }
    }
    inline.content = inline.content.slice(m[0].length);
    if (inline.content.trim() === "") tokens.splice(i + 1, 3); // the marker was the paragraph's only line
  }
}
md.core.ruler.before("inline", "callouts", callouts);

const quoteOpen = rules.blockquote_open;
rules.blockquote_open = (tokens, idx, options, env, self) => {
  const c = tokens[idx]!.meta as { callout?: string; title?: string } | null;
  if (!c?.callout) return quoteOpen ? quoteOpen(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
  return `<div class="callout callout-${c.callout}"><p class="callout-title">${escape(c.title ?? "")}</p>\n`;
};
const quoteClose = rules.blockquote_close;
rules.blockquote_close = (tokens, idx, options, env, self) => {
  if ((tokens[idx]!.meta as { callout?: boolean } | null)?.callout) return "</div>\n";
  return quoteClose ? quoteClose(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
};

rules.table_open = () => '<div class="table-wrap"><table>\n';
rules.table_close = () => "</table></div>\n";
const cell: Rule = (tokens, idx) => {
  const token = tokens[idx]!;
  const align = /text-align:(left|center|right)/.exec(attr(token, "style"))?.[1];
  return `<${token.tag}${align ? ` class="al-${align}"` : ""}>`;
};
rules.th_open = cell;
rules.td_open = cell;

/** Where a link in a page goes, or null to show its text only. */
export function linkTarget(href: string, ctx: RenderContext): { href: string; external: boolean } | null {
  if (href.startsWith("#")) return { href, external: false };
  // An email link that adds cc, bcc, a subject or a body shows as text (security review AI-L1).
  if (/^mailto:/i.test(href) && /[?#]/.test(href)) return null;
  const external = /^(https?:|mailto:)/i.test(href) ? href : href.startsWith("//") ? `https:${href}` : null;
  if (external) return { href: leaveHref(external, ctx.bundle, ctx.path), external: true };
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return null; // javascript:, data:, file:, anything else
  const path = resolvePath(ctx.path, href);
  return path ? { href: bundleHref(ctx.bundle, path), external: false } : null;
}

export function leaveHref(to: string, bundle: string, from: string): string {
  return `/leave?${new URLSearchParams({ to, b: bundle, p: from })}`;
}

export { resolvePath };

const LINK_LIMIT_LINE = '<p class="link-limit">Some links on this page show as plain text, because their addresses are too long to show in full.</p>\n';

/** Renders a page's text (frontmatter already removed). */
export function renderMarkdown(source: string, ctx: RenderContext): string {
  const note = `hidden-note-${crypto.randomUUID()}`;
  const s: State = { ctx, links: [], note, room: Math.max(LINK_ROOM, LINK_ROOM_PER_CHAR * source.length), full: false, targets: new Map(), remote: new Map(), wiki: new Map(), cells: CELL_ROOM, added: ADDED_ROOM };
  const env: Record<string, unknown> = { [KEY]: s };
  const tokens = md.parse(showComments(source, note), env);
  dropTitle(tokens, ctx.title);
  // The page title is the h1, so the text's headings start at h2.
  for (const t of tokens) {
    if (t.type === "heading_open" || t.type === "heading_close") t.tag = `h${Math.min(Number(t.tag.slice(1)) + 1, 6)}`;
  }
  const body = md.renderer.render(tokens, md.options, env) + linkNotes(env.references, s);
  return sanitize((s.full ? LINK_LIMIT_LINE : "") + body);
}

/**
 * Whole-line HTML comments as fenced blocks marked `note`, which the fence
 * rule shows as a hidden note. The generated pages' own note is dropped.
 * (With raw HTML off, any other comment already shows as text.) One pass,
 * linear: the next "-->" is found once and reused (security review ST1).
 */
export function showComments(source: string, note: string): string {
  const out: string[] = [];
  let close = -1; // the next "-->" found so far; reused while it lies ahead
  let pos = 0;
  let fenced: string | null = null; // the open code fence's marker: comments in code show as code
  while (pos <= source.length) {
    const nl = source.indexOf("\n", pos);
    const eol = nl < 0 ? source.length : nl;
    const line = source.slice(pos, eol);
    const start = pos + line.length - line.trimStart().length;
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && (fenced === null || (marker[0] === fenced[0] && marker.length >= fenced.length && line.trim() === marker))) fenced = fenced === null ? marker : null;
    else if (fenced === null && line.trimStart().startsWith("<!--")) {
      if (close < start + 4) close = source.indexOf("-->", start + 4);
      if (close < 0) {
        out.push(source.slice(pos)); // nothing closes from here on
        break;
      }
      const after = source.indexOf("\n", close + 3);
      const end = after < 0 ? source.length : after;
      if (source.slice(close + 3, end).trim() === "") {
        const text = source.slice(start, close + 3);
        if (text.trim() !== GENERATED_NOTE) {
          const inner = text.slice(4, -3).replace(/^[ \t]*\r?\n|\r?\n[ \t]*$/g, "");
          const ticks = "`".repeat(Math.max(3, longestRun(inner, "`") + 1));
          out.push(`${ticks}${note}\n${inner}\n${ticks}`);
        } else out.push("");
        pos = end + 1;
        continue;
      }
    }
    out.push(line);
    pos = eol + 1;
  }
  return out.join("\n");
}

function longestRun(s: string, c: string): number {
  let best = 0;
  let run = 0;
  for (const ch of s) {
    run = ch === c ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

/**
 * Link definitions with a title (`[n]: /x "title"`) show nothing in the text
 * (CommonMark), and the sanitiser drops title. They are listed under it.
 */
function linkNotes(references: unknown, s: State): string {
  const refs = Object.entries((references ?? {}) as Record<string, { href?: string; title?: string }>).filter(([, r]) => r.title?.trim());
  if (!refs.length) return "";
  const items = refs.map(([label, r]) => {
    const target = fit(s, () => targetOf(s, r.href ?? ""));
    const where = target ? `<a href="${target.href}"${target.external ? ' class="ext" rel="noopener noreferrer"' : ""}>${escape(r.href ?? "")}</a>` : escape(r.href ?? "");
    return `<li>[${escape(label)}] ${where}: “${escape(r.title!)}”</li>`;
  });
  return `<div class="link-notes"><p><strong>Link notes.</strong> Titles on this page's links, which don't show in the text:</p><ul>${items.join("")}</ul></div>\n`;
}

function dropTitle(tokens: Token[], title?: string): void {
  const first = tokens.findIndex((t) => t.type === "heading_open");
  if (first < 0 || !title || tokens[first]!.tag !== "h1") return;
  if (tokens.slice(0, first).some((t) => t.type !== "hr" && t.content.trim() !== "")) return;
  const text = tokens[first + 1]?.content.trim().toLowerCase();
  if (text === title.trim().toLowerCase()) tokens.splice(first, 3);
}

// ── Sanitiser ─────────────────────────────────────────────────────────────

type Check = (value: string) => boolean;
const align: Check = (v) => /^al-(left|center|right)$/.test(v);
const CALLOUT_CLASS = /^callout callout-(note|info|tip|success|question|warning|danger|quote)$/;
const ALLOWED: Record<string, Record<string, Check>> = {
  p: { class: (v) => v === "callout-title" || v === "link-limit" }, br: {}, hr: {}, h2: {}, h3: {}, h4: {}, h5: {}, h6: {},
  ul: {}, ol: { start: (v) => /^\d{1,9}$/.test(v) }, li: {},
  blockquote: {}, pre: {}, code: { class: (v) => /^language-[\w+#.-]{1,40}$/.test(v) },
  em: {}, strong: {}, s: {}, del: {},
  a: { href: (v) => /^(\/b\/[^/]|\/leave\?|#)/.test(v), class: (v) => v === "ext", rel: (v) => v === "noopener noreferrer" },
  table: {}, thead: {}, tbody: {}, tr: {}, th: { class: align }, td: { class: align },
  div: { class: (v) => v === "table-wrap" || v === "hidden-note" || v === "link-notes" || CALLOUT_CLASS.test(v) },
  span: { class: (v) => v === "blocked-img" || v === "embed" || v === "wikilink-missing" },
};
/** Tags that mean nothing without their class: dropped when it is missing. */
const NEEDS_CLASS = new Set(["div", "span"]);
const VOID = new Set(["br", "hr"]);
const TAG = /^<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z-]+="[^"<>]*")*)\s*\/?>$/;
const ATTR = /\s+([a-z-]+)="([^"<>]*)"/g;

/**
 * Keeps only allowed tags and attributes, in balanced pairs; escapes any
 * other "<" as text. Text between tags is left as the renderer escaped it.
 */
export function sanitize(input: string): string {
  const out: string[] = [];
  const open: { name: string; kept: boolean }[] = [];
  const opened = new Map<string, number>(); // how many of each are open, so a closing tag never searches the list (D197)
  for (const piece of input.split(/(<[^>]*>)/)) {
    if (!piece) continue;
    if (!piece.startsWith("<")) {
      out.push(piece.replace(/[<>]/g, (c) => (c === "<" ? "&lt;" : "&gt;")));
      continue;
    }
    const m = TAG.exec(piece);
    const allowed = m ? ALLOWED[m[2]!] : undefined;
    if (!m || !allowed) {
      if (!m) out.push(escape(piece)); // not a tag we could have written: show it as text
      continue; // a well-formed tag we don't allow: drop it, keep its text
    }
    const [, closing, name] = m as unknown as [string, string, string];
    if (closing) {
      if (!opened.get(name)) continue;
      for (let o = open.pop(); o; o = open.pop()) {
        opened.set(o.name, opened.get(o.name)! - 1);
        if (o.kept) out.push(`</${o.name}>`);
        if (o.name === name) break;
      }
      continue;
    }
    const attrs: string[] = [];
    for (const [, key, value] of m[3]!.matchAll(ATTR)) if (allowed[key!]?.(value!)) attrs.push(` ${key}="${value}"`);
    const kept = !NEEDS_CLASS.has(name) || attrs.some((a) => a.startsWith(" class="));
    if (kept) out.push(`<${name}${attrs.join("")}>`);
    if (!VOID.has(name)) {
      open.push({ name, kept });
      opened.set(name, (opened.get(name) ?? 0) + 1);
    }
  }
  for (const o of open.reverse()) if (o.kept) out.push(`</${o.name}>`);
  return out.join("");
}
