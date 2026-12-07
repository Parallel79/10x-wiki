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
 * - Nothing the AI reads is hidden from people (security review AI-M1): an
 *   HTML comment shows as a "Hidden note in this page" block (only the
 *   generated pages' own note is dropped), and link definitions with a
 *   title are listed under the text as "Link notes".
 * - The output then goes through our own allow-list sanitiser, which keeps
 *   only the tags and attributes this renderer emits, so a renderer bug
 *   can't let markup through.
 */
import MarkdownIt from "markdown-it";
import type { RendererRule, Token } from "markdown-it";
import { GENERATED_NOTE } from "@10x-wiki/core";
import { bundleHref, escape } from "./html";

export interface RenderContext {
  readonly bundle: string;
  /** The page being shown, for resolving relative links. */
  readonly path: string;
  /** Dropped from the top of the text when the page opens with it as its first heading. */
  readonly title?: string;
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
const ALLOWED: Record<string, Record<string, Check>> = {
  p: {}, br: {}, hr: {}, h2: {}, h3: {}, h4: {}, h5: {}, h6: {},
  ul: {}, ol: { start: (v) => /^\d{1,9}$/.test(v) }, li: {},
  blockquote: {}, pre: {}, code: { class: (v) => /^language-[\w+#.-]{1,40}$/.test(v) },
  em: {}, strong: {}, s: {}, del: {},
  a: { href: (v) => /^(\/b\/[^/]|\/leave\?|#)/.test(v), class: (v) => v === "ext", rel: (v) => v === "noopener noreferrer" },
  table: {}, thead: {}, tbody: {}, tr: {}, th: { class: align }, td: { class: align },
  div: { class: (v) => v === "table-wrap" || v === "hidden-note" || v === "link-notes" },
  span: { class: (v) => v === "blocked-img" },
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
