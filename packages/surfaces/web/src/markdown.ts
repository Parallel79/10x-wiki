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
 * - The output then goes through our own allow-list sanitiser, which keeps
 *   only the tags and attributes this renderer emits, so a renderer bug
 *   can't let markup through.
 */
import MarkdownIt from "markdown-it";
import type { RendererRule, StateCore, StateInline, Token } from "markdown-it";
import { GENERATED_NOTE } from "@10x-wiki/core";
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
  readonly pages?: ReadonlySet<string>;
}

interface State {
  ctx: RenderContext;
  /** One entry per open link: whether its <a> was written. */
  links: boolean[];
  /** The fence info string that marks a hidden note, new each render so a page can't write one. */
  note: string;
}
/** Our state rides in markdown-it's env object, under one key. */
const KEY = "tenxWiki";
const state = (env: unknown) => (env as Record<string, State>)[KEY]!;
const attr = (token: Token, name: string) => String(token.attrGet(name) ?? "");

const md = new MarkdownIt({ html: false, linkify: true, typographer: false, breaks: false });

type Rule = RendererRule;
const rules = md.renderer.rules as Record<string, Rule>;

rules.link_open = (tokens, idx, _options, env) => {
  const s = state(env);
  const target = linkTarget(attr(tokens[idx]!, "href"), s.ctx);
  s.links.push(target !== null);
  if (!target) return "";
  return target.external ? `<a class="ext" href="${escape(target.href)}" rel="noopener noreferrer">` : `<a href="${escape(target.href)}">`;
};
rules.link_close = (_tokens, _idx, _options, env) => (state(env).links.pop() ? "</a>" : "");

rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!;
  const alt = self.renderInlineAsText(token.children ?? [], options, env).trim();
  const src = attr(token, "src");
  const what = alt ? `Image not shown: “${escape(alt)}”.` : "Image not shown.";
  const why = /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src) ? " Images from other websites are blocked, because loading them can leak what you read." : "";
  return `<span class="blocked-img">${what}${why}</span>`;
};

const fence = rules.fence!;
rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!;
  if (token.info !== state(env).note) return fence(tokens, idx, options, env, self);
  return `<div class="hidden-note"><p><strong>Hidden note in this page.</strong> It doesn't show in the text, but an AI reading the page reads it.</p><pre>${escape(token.content.replace(/\n$/, ""))}</pre></div>\n`;
};

// ── Obsidian syntax (D94) ─────────────────────────────────────────────────

interface Wikilink {
  readonly target: string;
  readonly heading: string | null;
  readonly alias: string | null;
  readonly embed: boolean;
}

/** Longest [[…]] read: a link is one line of a page, never more. */
const MAX_WIKILINK = 1000;

/**
 * [[target#heading|alias]] and ![[embed]], on one line. Linear over a whole
 * paragraph (security review ST1): the next "]]" and the next line break
 * are found once and reused while they lie ahead.
 */
function wikilink(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  const embed = src.charCodeAt(start) === 0x21; /* ! */
  const open = embed ? start + 1 : start;
  if (src.charCodeAt(open) !== 0x5b || src.charCodeAt(open + 1) !== 0x5b) return false;
  const from = open + 2;
  // Valid while calls move forward; a link label's scan can step back, which starts it again.
  const cache = ((state as unknown as { wikilinkScan?: { src: string; from: number; close: number; nl: number } }).wikilinkScan ??= { src, from, close: -2, nl: -2 });
  if (cache.src !== src || from < cache.from) Object.assign(cache, { src, close: -2, nl: -2 });
  cache.from = from;
  if (cache.close !== -1 && cache.close < from) cache.close = src.indexOf("]]", from);
  if (cache.nl !== -1 && cache.nl < from) cache.nl = src.indexOf("\n", from);
  const close = cache.close;
  if (close < 0 || close > state.posMax - 2 || (cache.nl >= 0 && cache.nl < close) || close - from > MAX_WIKILINK) return false;
  const inner = src.slice(from, close);
  if (inner.trim() === "" || inner.includes("[")) return false;
  if (!silent) {
    const bar = inner.indexOf("|");
    const ref = bar < 0 ? inner : inner.slice(0, bar);
    const hash = ref.indexOf("#");
    const token = state.push("wikilink", "", 0);
    token.meta = {
      target: (hash < 0 ? ref : ref.slice(0, hash)).trim(),
      heading: hash < 0 ? null : ref.slice(hash + 1).trim() || null,
      alias: bar < 0 ? null : inner.slice(bar + 1).trim() || null,
      embed,
    } satisfies Wikilink;
  }
  state.pos = close + 2;
  return true;
}
md.inline.ruler.before("link", "wikilink", wikilink);

/** A page's name as Obsidian matches it: the file name without .md, in lower case. */
const nameOf = (path: string) => path.split("/").pop()!.replace(/\.md$/i, "").normalize("NFC").toLowerCase();

/**
 * The page a [[target]] names, or null: a path from the top of memory/ if
 * that page exists, else a page with that file name (in this page's folder
 * first, then the shortest path), as Obsidian finds it. Without the page
 * list, the path beside this page, or from the top if it names a folder.
 */
export function wikilinkPath(target: string, ctx: RenderContext): string | null {
  const t = target.normalize("NFC").replace(/^\/+/, "");
  if (t === "" || /[\\\u0000-\u001f\u007f]/.test(t) || t.split("/").some((seg) => seg === ".." || seg === ".")) return null;
  const file = /\.md$/i.test(t) ? t : `${t}.md`;
  const folder = ctx.path.split("/").slice(0, -1).join("/");
  if (!ctx.pages) return t.includes("/") || !folder.startsWith("memory") ? `memory/${file}` : `${folder}/${file}`;
  if (ctx.pages.has(`memory/${file}`)) return `memory/${file}`;
  if (t.includes("/")) {
    const tail = `/${file}`.toLowerCase();
    return [...ctx.pages].filter((p) => p.toLowerCase().endsWith(tail)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0] ?? null;
  }
  const name = nameOf(file);
  const same = [...ctx.pages].filter((p) => nameOf(p) === name);
  return same.find((p) => p.split("/").slice(0, -1).join("/") === folder) ?? same.sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length || (a < b ? -1 : 1))[0] ?? null;
}

/** A target with an extension that isn't .md: an attachment, which never syncs and is never loaded. */
const isAttachment = (target: string) => /\.[A-Za-z0-9]{1,8}$/.test(target) && !/\.md$/i.test(target);

rules.wikilink = (tokens, idx, _options, env) => {
  const ctx = state(env).ctx;
  const w = tokens[idx]!.meta as unknown as Wikilink;
  const label = w.alias ?? (w.target ? `${w.target}${w.heading ? ` › ${w.heading}` : ""}` : (w.heading ?? ""));
  if (!w.target) return escape(label); // [[#heading]]: a place in this page
  if (isAttachment(w.target)) {
    return w.embed ? `<span class="embed">Embedded file not shown: “${escape(w.target)}”. Attachments aren't synced or shown here.</span>` : escape(label);
  }
  const path = wikilinkPath(w.target, ctx);
  const link = path ? `<a href="${escape(bundleHref(ctx.bundle, path))}">${escape(label)}</a>` : `<span class="wikilink-missing">${escape(label)}</span>`;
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

/** A relative link from `from`, as a path in the bundle, or null if it leaves memory/ and raw/. */
export function resolvePath(from: string, href: string): string | null {
  const bare = href.replace(/[?#].*$/, "");
  let decoded: string;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    return null;
  }
  if (decoded === "" || /[\\\u0000-\u001f\u007f]/.test(decoded)) return null;
  const parts = decoded.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const seg of decoded.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  const path = parts.join("/");
  return /^(memory|raw)\/./.test(path) ? path : null;
}

/** Renders a page's text (frontmatter already removed). */
export function renderMarkdown(source: string, ctx: RenderContext): string {
  const note = `hidden-note-${crypto.randomUUID()}`;
  const env: Record<string, unknown> = { [KEY]: { ctx, links: [], note } satisfies State };
  const tokens = md.parse(showComments(source, note), env);
  dropTitle(tokens, ctx.title);
  // The page title is the h1, so the text's headings start at h2.
  for (const t of tokens) {
    if (t.type === "heading_open" || t.type === "heading_close") t.tag = `h${Math.min(Number(t.tag.slice(1)) + 1, 6)}`;
  }
  return sanitize(md.renderer.render(tokens, md.options, env) + linkNotes(env.references, ctx));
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
function linkNotes(references: unknown, ctx: RenderContext): string {
  const refs = Object.entries((references ?? {}) as Record<string, { href?: string; title?: string }>).filter(([, r]) => r.title?.trim());
  if (!refs.length) return "";
  const items = refs.map(([label, r]) => {
    const target = linkTarget(r.href ?? "", ctx);
    const where = target ? `<a href="${escape(target.href)}"${target.external ? ' class="ext" rel="noopener noreferrer"' : ""}>${escape(r.href ?? "")}</a>` : escape(r.href ?? "");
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
  p: { class: (v) => v === "callout-title" }, br: {}, hr: {}, h2: {}, h3: {}, h4: {}, h5: {}, h6: {},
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
      const at = open.map((o) => o.name).lastIndexOf(name);
      if (at < 0) continue;
      for (const o of open.splice(at).reverse()) if (o.kept) out.push(`</${o.name}>`);
      continue;
    }
    const attrs: string[] = [];
    for (const [, key, value] of m[3]!.matchAll(ATTR)) if (allowed[key!]?.(value!)) attrs.push(` ${key}="${value}"`);
    const kept = !NEEDS_CLASS.has(name) || attrs.some((a) => a.startsWith(" class="));
    if (kept) out.push(`<${name}${attrs.join("")}>`);
    if (!VOID.has(name)) open.push({ name, kept });
  }
  for (const o of open.reverse()) if (o.kept) out.push(`</${o.name}>`);
  return out.join("");
}
