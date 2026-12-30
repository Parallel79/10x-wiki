/**
 * The user guide as static pages (D162, docs/archive/DOCS-PLAN.md 3.1). Built once,
 * at deploy, by scripts/build-guide.mjs into the Worker's static assets, and
 * served without running the Worker, signed in or not.
 *
 * The guide's markdown (docs/guide) is ours, not page content, but it is
 * rendered under the same rules as pages (spec 7.1): markdown-it with raw
 * HTML off except the guide's own `<a id="…"></a>` anchors, then an
 * allow-list sanitiser, no inline script or style, and only images that are
 * files of the guide. Anything else is a build problem, so the docs check
 * (scripts/check-docs.mjs) fails instead of shipping it.
 *
 * Links between pages are written as `.md` in the repo (so GitHub follows
 * them) and become the extensionless HTML routes here: `web/edit-a-page.md`
 * is served at `/docs/web/edit-a-page`, a folder's `index.md` at its folder.
 * Headings get GitHub's anchors, so a link that works on GitHub works here.
 *
 * The pages know nothing about the install: no person, no memory bank, no
 * install word (they say "memory bank", the default, D75).
 */
import MarkdownIt from "markdown-it";
import type { Token } from "markdown-it";
import { escape, html, trusted, type Html } from "./html";
import { ICON, type LicenceNotice } from "./views";
import { SHELL_ICON } from "./shell";

/** GitHub's anchor for a heading (the same rule as scripts/check-docs.mjs). */
export function slug(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

const ANCHOR = /^<a id="([a-z0-9][a-z0-9-]{0,80})"><\/a>\s*$/;
const EXTERNAL = /^(https?:\/\/|mailto:)/i;

/** Where a link in the guide goes, as an HTML route; null for one that becomes plain text. */
export function guideHref(target: string): { href: string; external: boolean } | null {
  if (EXTERNAL.test(target)) return { href: target, external: true };
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//") || target.startsWith("/")) return null;
  const [path, anchor] = target.split("#", 2) as [string, string | undefined];
  const hash = anchor ? `#${anchor}` : "";
  if (!path) return { href: hash || "#", external: false };
  if (path === "index.md") return { href: `./${hash}`, external: false };
  if (path.endsWith("/index.md")) return { href: `${path.slice(0, -"index.md".length)}${hash}`, external: false };
  if (path.endsWith(".md")) return { href: `${path.slice(0, -3)}${hash}`, external: false };
  if (/\.(txt|png|jpe?g|webp|svg)$/i.test(path)) return { href: `${path}${hash}`, external: false };
  return null;
}

interface Env {
  problems: string[];
  path: string;
  links: boolean[];
  [key: string | symbol]: unknown;
}

const md = new MarkdownIt({ html: true, linkify: false, typographer: false, breaks: false });
const rules = md.renderer.rules;
const attr = (t: Token, name: string) => String(t.attrGet(name) ?? "");

const ANCHOR_OPEN = /^<a id="([a-z0-9][a-z0-9-]{0,80})">$/;

// A line holding only an anchor, above a heading, parses as a paragraph of two inline tags: make it one anchor.
md.core.ruler.push("guide_anchor_lines", (state) => {
  const t = state.tokens;
  for (let i = 0; i + 2 < t.length; i++) {
    const kids = t[i + 1]!.children ?? [];
    if (t[i]!.type !== "paragraph_open" || kids.length !== 2) continue;
    const open = ANCHOR_OPEN.exec(kids[0]!.type === "html_inline" ? kids[0]!.content : "");
    if (!open || kids[1]!.type !== "html_inline" || kids[1]!.content !== "</a>") continue;
    const block = new state.Token("html_block", "", 0);
    block.content = `<a id="${open[1]}"></a>`;
    t.splice(i, 3, block);
  }
});

// Raw HTML: only the guide's anchors. Anything else shows as text and is a build problem.
const rawHtml = (tokens: Token[], idx: number, _o: unknown, env: Env) => {
  const content = tokens[idx]!.content;
  const anchor = ANCHOR.exec(content.trim());
  if (anchor) return `<a id="${anchor[1]}"></a>`;
  // Inline, an anchor comes as its open tag, then its close tag.
  const open = ANCHOR_OPEN.exec(content);
  if (open && tokens[idx + 1]?.type === "html_inline" && tokens[idx + 1]!.content === "</a>") return `<a id="${open[1]}">`;
  if (content === "</a>" && ANCHOR_OPEN.test(tokens[idx - 1]?.type === "html_inline" ? tokens[idx - 1]!.content : "")) return "</a>";
  if (/^<!--[\s\S]*-->\s*$/.test(content.trim())) {
    env.problems.push(`${env.path}: an HTML comment. The guide hides nothing: write it as text, or remove it.`);
    return "";
  }
  env.problems.push(`${env.path}: raw HTML ${JSON.stringify(content.trim().slice(0, 60))}. Only <a id="…"></a> anchors are allowed; write the rest as markdown.`);
  return escape(content);
};
rules.html_block = rawHtml as never;
rules.html_inline = rawHtml as never;

rules.link_open = ((tokens: Token[], idx: number, _o: unknown, env: Env) => {
  const target = guideHref(attr(tokens[idx]!, "href"));
  env.links.push(target !== null);
  if (!target) {
    env.problems.push(`${env.path}: a link to ${attr(tokens[idx]!, "href")}, which the guide can't serve.`);
    return "";
  }
  return target.external ? `<a class="ext" href="${escape(target.href)}" rel="noopener noreferrer">` : `<a href="${escape(target.href)}">`;
}) as never;
rules.link_close = ((_t: Token[], _i: number, _o: unknown, env: Env) => (env.links.pop() ? "</a>" : "")) as never;

rules.image = ((tokens: Token[], idx: number, options: never, env: Env, self: { renderInlineAsText: (t: Token[], o: never, e: Env) => string }) => {
  const token = tokens[idx]!;
  const alt = self.renderInlineAsText(token.children ?? [], options, env).trim();
  const src = attr(token, "src");
  if (!alt) env.problems.push(`${env.path}: the image ${src} has no alt text.`);
  if (!/^(\.\.\/)*[a-z0-9][a-z0-9/_-]*(\.[a-z0-9_-]+)*\.(png|jpe?g|webp|svg)$/i.test(src) || /(^|\/)\.\.\//.test(src.replace(/^(\.\.\/)+/, ""))) {
    env.problems.push(`${env.path}: the image ${src} isn't a file of the guide.`);
    return `<span class="blocked-img">Image not shown: “${escape(alt)}”.</span>`;
  }
  return `<img src="${escape(src)}" alt="${escape(alt)}" loading="lazy">`;
}) as never;

// Headings carry GitHub's anchors, with -1, -2 for repeats.
md.core.ruler.push("guide_heading_ids", (state) => {
  const seen = new Map<string, number>();
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i]!.type !== "heading_open") continue;
    const text = (tokens[i + 1]?.children ?? []).filter((t) => t.type === "text" || t.type === "code_inline").map((t) => t.content).join("");
    const base = slug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    tokens[i]!.attrSet("id", n ? `${base}-${n}` : base);
  }
});

// Tables scroll on their own on a phone, as in pages.
rules.table_open = () => '<div class="table-wrap"><table>';
rules.table_close = () => "</table></div>";

// ── Sanitiser: only what this renderer writes ─────────────────────────────
type Check = (v: string) => boolean;
const id: Check = (v) => /^[\p{L}\p{N}_-]{1,400}$/u.test(v);
const align: Check = (v) => /^text-align:(left|center|right)$/.test(v);
const ALLOWED: Record<string, Record<string, Check>> = {
  p: {}, br: {}, hr: {}, h1: { id }, h2: { id }, h3: { id }, h4: { id }, h5: { id }, h6: { id },
  ul: {}, ol: { start: (v) => /^\d{1,9}$/.test(v) }, li: {}, blockquote: {}, pre: {}, code: { class: (v) => /^language-[\w+#.-]{1,40}$/.test(v) },
  em: {}, strong: {}, s: {}, del: {},
  a: { id, href: (v) => !/^[a-z][a-z0-9+.-]*:/i.test(v) || /^(https?:\/\/|mailto:)/i.test(v), class: (v) => v === "ext", rel: (v) => v === "noopener noreferrer" },
  img: { src: (v) => /^[a-z0-9./_-]+$/i.test(v), alt: () => true, loading: (v) => v === "lazy" },
  table: {}, thead: {}, tbody: {}, tr: {}, th: { style: align }, td: { style: align },
  div: { class: (v) => v === "table-wrap" }, span: { class: (v) => v === "blocked-img" },
};
const VOID = new Set(["br", "hr", "img"]);
const TAG = /^<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z-]+="[^"<>]*")*)\s*\/?>$/;
const ATTR = /\s+([a-z-]+)="([^"<>]*)"/g;

/** Keeps only the tags and attributes above, balanced; escapes any other "<". */
export function sanitizeGuide(input: string): string {
  const out: string[] = [];
  const open: string[] = [];
  for (const piece of input.split(/(<[^>]*>)/)) {
    if (!piece) continue;
    if (!piece.startsWith("<")) {
      out.push(piece.replace(/[<>]/g, (c) => (c === "<" ? "&lt;" : "&gt;")));
      continue;
    }
    const m = TAG.exec(piece);
    const allowed = m ? ALLOWED[m[2]!] : undefined;
    if (!m || !allowed) {
      if (!m) out.push(escape(piece));
      continue;
    }
    const [, closing, name] = m as unknown as [string, string, string];
    if (closing) {
      const at = open.lastIndexOf(name);
      if (at < 0) continue;
      for (const o of open.splice(at).reverse()) out.push(`</${o}>`);
      continue;
    }
    const attrs: string[] = [];
    for (const [, key, value] of m[3]!.matchAll(ATTR)) if (allowed[key!]?.(value!)) attrs.push(` ${key}="${value}"`);
    out.push(`<${name}${attrs.join("")}>`);
    if (!VOID.has(name)) open.push(name);
  }
  for (const o of open.reverse()) out.push(`</${o}>`);
  return out.join("");
}

/** A guide page's body as safe HTML, its title (the first # heading), and what's wrong with it. */
export function renderGuidePage(text: string, path: string): { title: string; body: string; problems: string[] } {
  const env: Env = { problems: [], path, links: [] };
  const tokens = md.parse(text, env);
  // The first # heading is the page's title, shown in the page head instead.
  let title = path;
  const first = tokens.findIndex((t) => t.type === "heading_open" && t.tag === "h1");
  if (first >= 0) {
    title = tokens[first + 1]!.content.trim();
    tokens.splice(first, 3);
  } else {
    env.problems.push(`${path}: no # title.`);
  }
  const body = sanitizeGuide(md.renderer.render(tokens, md.options, env));
  return { title: title.replace(/[*`]/g, ""), body, problems: env.problems };
}

// ── The menu: llms.txt's groups and sections, in its order (D172) ─────────

export interface NavPage {
  readonly path: string;
  readonly title: string;
}
export interface NavSection {
  readonly name: string;
  readonly pages: readonly NavPage[];
}
/** A "## Group" of llms.txt: its own pages first, then its "### Section"s. */
export interface NavGroup {
  readonly name: string;
  readonly pages: readonly NavPage[];
  readonly sections: readonly NavSection[];
}

/**
 * llms.txt as the guide's menu: each "## Group", the .md pages right under
 * it, and its "### Section"s with theirs. Links that aren't .md pages (such
 * as llms-full.txt) stay out of the menu.
 */
export function navFromLlms(llms: string): NavGroup[] {
  const out: { name: string; pages: NavPage[]; sections: { name: string; pages: NavPage[] }[] }[] = [];
  let section: { name: string; pages: NavPage[] } | null = null;
  for (const line of llms.split(/\r?\n/)) {
    const h = /^(##|###)\s+(.+?)\s*$/.exec(line);
    if (h) {
      if (h[1] === "##") {
        out.push({ name: h[2]!, pages: [], sections: [] });
        section = null;
      } else if (out.length) {
        section = { name: h[2]!, pages: [] };
        out[out.length - 1]!.sections.push(section);
      }
      continue;
    }
    const item = /^-\s+\[([^\]]+)\]\(([^)#\s]+\.md)\)/.exec(line);
    if (!item || !out.length) continue;
    (section ?? out[out.length - 1]!).pages.push({ title: item[1]!, path: item[2]! });
  }
  return out
    .map((g) => ({ ...g, sections: g.sections.filter((s) => s.pages.length) }))
    .filter((g) => g.pages.length || g.sections.length);
}

/** A group that is only one page of its own name, such as Release notes: a line in the menu, with nothing to open (D195). */
const standalone = (g: NavGroup): boolean => !g.sections.length && g.pages.length === 1 && g.pages[0]!.title === g.name;

/** What Previous and Next follow: the menu's pages in its order, without the pages that stand alone. */
export const navOrder = (nav: readonly NavGroup[]): NavPage[] => nav.filter((g) => !standalone(g)).flatMap((g) => [...g.pages, ...g.sections.flatMap((s) => s.pages)]);

/** The page the header links to on every guide page (D195). */
const RELEASE_NOTES = "whats-new.md";

/** Where a page sits in the menu: its group, and its section if it has one. */
function placeOf(nav: readonly NavGroup[], path: string): { group: NavGroup; section: NavSection | null } | null {
  for (const group of nav) {
    if (group.pages.some((p) => p.path === path)) return { group, section: null };
    const section = group.sections.find((s) => s.pages.some((p) => p.path === path));
    if (section) return { group, section };
  }
  return null;
}

/** A page in the menu, or undefined. */
const navOf = (nav: readonly NavGroup[], path: string): NavPage | undefined => nav.flatMap((g) => [...g.pages, ...g.sections.flatMap((s) => s.pages)]).find((p) => p.path === path);

/** From one page to another, as a relative HTML route. */
export function relativeRoute(from: string, to: string): string {
  const up = from.split("/").length - 1;
  const href = guideHref(to)!.href;
  return `${"../".repeat(up)}${href === "./" ? "" : href}` || "./";
}

// ── The page ───────────────────────────────────────────────────────────────

export interface GuideFrame {
  /** The version these pages describe, as the footer shows it. */
  readonly version: string;
  /** The stylesheet and script version (?v=), as the app's pages use. */
  readonly assetVersion: string;
  readonly licence: LicenceNotice;
  readonly nav: readonly NavGroup[];
  /**
   * The public copy on the product's site (docs/archive/DOCS-PLAN.md 3.4), such as
   * "https://10xwiki.com": pages carry a canonical link there and may be
   * indexed, the app's assets are under /docs/assets/, and links go to the
   * site's home and the source on GitHub. Installs leave it out: their copy
   * stays noindex, with no canonical link.
   */
  readonly site?: string;
}

/** A guide page's route under /docs/, as served: `.md` dropped, a folder's index at the folder. */
const routeOf = (path: string) => (path === "index.md" ? "" : path.endsWith("/index.md") ? path.slice(0, -"index.md".length) : path.slice(0, -".md".length));

function navHtml(frame: GuideFrame, path: string): Html {
  const link = (p: NavPage, cls?: string) => html`<li${cls ? trusted(` class="${cls}"`) : ""}><a class="row" href="${relativeRoute(path, p.path)}"${p.path === path ? trusted(' aria-current="page"') : ""}><span class="name">${p.title}</span></a></li>`;
  const here = placeOf(frame.nav, path)?.group;
  // One <details> per group: the one holding this page starts open, the others closed. It works without script.
  const groups = frame.nav.map((g) =>
    standalone(g) ? link(g.pages[0]!, "guide-line") : html`<li class="guide-group"><details${g === here ? trusted(" open") : ""}><summary>${g.name}</summary>${g.pages.length ? html`<ul>${g.pages.map((p) => link(p))}</ul>` : ""}${g.sections.map((s) => html`<div class="guide-sec"><p>${s.name}</p><ul>${s.pages.map((p) => link(p))}</ul></div>`)}</details></li>`,
  );
  const n = frame.licence;
  return html`<nav class="left" id="left" aria-label="User guide">
<div class="left-head"><div class="drawer-top"><b><span>${n.markLead}</span> ${n.markRest}</b><a class="icon-btn" href="#" data-action="close-drawer" aria-label="Close the panel">${SHELL_ICON.x}</a></div></div>
<div class="tree-wrap"><ul class="tree guide-nav">${groups}</ul></div>
<div class="left-foot"><span>User guide ${frame.version}</span><button class="icon-btn hide-phone js-only" type="button" data-action="toggle-left" aria-label="Hide the panel">${SHELL_ICON.panelLeft}</button></div>
</nav>`;
}

/** Previous and Next, in the menu's order: through Get started, they're its steps. */
function pagerHtml(frame: GuideFrame, path: string): Html | "" {
  const order = navOrder(frame.nav);
  const i = order.findIndex((p) => p.path === path);
  if (i < 0) return "";
  const prev = order[i - 1];
  const next = order[i + 1];
  if (!prev && !next) return "";
  return html`<nav class="guide-pager" aria-label="Previous and next page">${prev ? html`<a class="prev" href="${relativeRoute(path, prev.path)}" rel="prev"><span>Previous</span><b>${prev.title}</b></a>` : ""}${next ? html`<a class="next" href="${relativeRoute(path, next.path)}" rel="next"><span>Next</span><b>${next.title}</b></a>` : ""}</nav>`;
}

/** One whole guide page: the app's shell, the guide's menu, the page, and the licence footer. */
export function guideDocument(path: string, title: string, body: string, frame: GuideFrame): string {
  const n = frame.licence;
  const v = frame.assetVersion;
  const home = relativeRoute(path, "index.md");
  const mdHref = path.split("/").pop()!;
  const place = placeOf(frame.nav, path);
  const notes = path === RELEASE_NOTES ? undefined : navOf(frame.nav, RELEASE_NOTES);
  const site = frame.site;
  const assets = site ? "/docs/assets" : "/assets";
  const head = site ? html`<link rel="canonical" href="${site}/docs/${routeOf(path)}">` : html`<meta name="robots" content="noindex">`;
  const open = site ? html`<a class="btn ghost small" href="/">${new URL(site).host}</a>` : html`<a class="btn ghost small" href="/">Open ${n.productName}</a>`;
  const whose = site ? "the newest release" : "the version this install runs";
  const word = site ? "an install may use another word" : "your install may use another word";
  return html`<!doctype html>
<html lang="en" class="no-js shelled"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="referrer" content="no-referrer">${head}
<title>${/user guide$/i.test(title) ? title : `${title} · ${n.productName} user guide`}</title>
<link rel="stylesheet" href="${assets}/app.css?v=${v}">
<link rel="stylesheet" href="${assets}/shell.css?v=${v}">
<link rel="icon" href="${assets}/icons/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="text/markdown" href="${mdHref}">
<script src="${assets}/shell.js?v=${v}"></script>
</head><body>
<div class="app shelled guide">
<a class="skip" href="#content">Skip to page</a>
<header class="top"><div class="top-in">
<a class="icon-btn btn-left" href="#left" id="btn-left" aria-controls="left" aria-label="Guide contents">${SHELL_ICON.menu}</a><a class="brand" href="${home}"><b><span>${n.markLead}</span> ${n.markRest}</b></a><span class="top-title">${title}</span><span class="top-spacer"></span>
${notes ? html`<a class="btn ghost small hide-phone" href="${relativeRoute(path, notes.path)}">${notes.title}</a>` : ""}${open}
<button class="icon-btn hide-phone theme-toggle js-only" type="button" data-theme-toggle aria-label="Switch theme">${SHELL_ICON.moon}${SHELL_ICON.sun}</button>
</div></header>
<div class="shell" id="shell">
${navHtml(frame, path)}
<div class="content" id="content" tabindex="-1">
<main class="main">
<nav class="crumbs" aria-label="Breadcrumb"><a href="${home}">User guide</a>${place && path !== "index.md" && !standalone(place.group) ? html`<span aria-hidden="true">/</span><span>${place.group.name}</span>${place.section ? html`<span aria-hidden="true">/</span><span>${place.section.name}</span>` : ""}` : ""}</nav>
<div class="page-head"><div><h1>${title}</h1><p class="guide-meta">${n.productName} ${frame.version} user guide · <a href="${mdHref}">${ICON.file}Markdown</a></p></div></div>
<div class="prose">${trusted(body)}</div>
${pagerHtml(frame, path)}
</main>
<footer class="foot"><p>This guide is for ${n.productName} ${frame.version}, ${whose}. It says "memory bank"; ${word}.</p>
<p>${n.editionName} ${frame.version}</p>
<p>${n.copyright}</p>
<p>Licensed under <a href="${n.licenseUrl}">${n.licenseId}</a>. <a href="${n.noticeUrl}">Third-party notices</a>. <a href="${site ? n.sourceUrl : "/source"}">Source</a>. <a href="${n.commercialUrl}">Commercial licence</a>.</p></footer>
</div>
</div>
<a class="scrim" id="scrim" href="#" tabindex="-1" aria-hidden="true"></a>
</div>
</body></html>
`.value;
}

// ── The whole build ───────────────────────────────────────────────────────

export interface GuideBuild {
  /** Output path (relative to the Worker's public folder) → content. */
  readonly files: Map<string, string>;
  readonly problems: string[];
}

const VERSION_NOTE = (product: string, version: string) => `${product} ${version} user guide.`;

/**
 * Every file the guide is served as.
 * pages: docs/guide's .md files (path → text); llms, llmsFull: llms.txt and llms-full.txt as committed.
 */
export function buildGuide(pages: ReadonlyMap<string, string>, llms: string, llmsFull: string, frame: Omit<GuideFrame, "nav">): GuideBuild {
  const nav = navFromLlms(llms);
  const full: GuideFrame = { ...frame, nav };
  const files = new Map<string, string>();
  const problems: string[] = [];
  const note = VERSION_NOTE(frame.licence.productName, frame.version);
  for (const [path, text] of pages) {
    const page = renderGuidePage(text, path);
    problems.push(...page.problems);
    files.set(`docs/${path.slice(0, -3)}.html`, guideDocument(path, page.title, page.body, full));
    files.set(`docs/${path}`, `> ${note} Generated from docs/guide/${path}.\n\n${text}`);
  }
  // llms.txt says which version it describes, after its summary. At the root its links point under /docs/.
  const stamped = llms.replace(/^(>[^\n]*\n)/m, `$1\n${note}\n`);
  files.set("docs/llms.txt", stamped);
  const fullStamped = llmsFull.replace(/^(# [^\n]*\n)/, `$1\n${note}\n`);
  files.set("docs/llms-full.txt", fullStamped);
  // The site has its own root llms.txt: its copy of the guide stays under /docs/.
  if (!frame.site) {
    files.set("llms.txt", stamped.replace(/\]\((?!https?:|mailto:|#|\/)([^)]+)\)/g, "](/docs/$1)"));
    files.set("llms-full.txt", fullStamped);
  }
  return { files, problems };
}
