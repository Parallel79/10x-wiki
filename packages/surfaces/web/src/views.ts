/**
 * The web app's pages (spec 7), from the approved S5 and S6 mocks.
 * Server-rendered HTML. One set of markup: the stylesheet changes the layout
 * by width (container queries), so phone and desktop match. Scripts are
 * only our own, from /assets: shell.js on every page (the left panel, the
 * theme; UI-SPEC 4), the editor and the copy-link button where needed.
 * Reading works without any of them.
 */
import { isFolderMarker, isRaw, markerFolder, showHidden, shownPath, type BundleActions, type BundleSummary, type ChangeRecord, type FrontmatterValue, type SearchHit, type Terms } from "@10x-wiki/core";
import { bundleHref, html, longDate, shortDate, trusted, type Html, W } from "./html";
import { helpHref, learnMore, type HelpTopic } from "./help";
import { SHELL_ICON, VIEWER_TIP } from "./shell";

/**
 * What the footer and the wordmark show. The host fills this from the brand
 * package. This surface does not import that package: a fork rebrands by
 * replacing the package, and the host passes the new strings through.
 */
export interface LicenceNotice {
  readonly markLead: string;
  readonly markRest: string;
  readonly productName: string;
  readonly editionName: string;
  readonly copyright: string;
  readonly licenseId: string;
  readonly licenseUrl: string;
  readonly noticeUrl: string;
  readonly sourceUrl: string;
  readonly commercialUrl: string;
}

// ── Icons (inline SVG: markup, not script or style) ───────────────────────

const svg = (body: string) => trusted(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`);
export const ICON = {
  search: svg('<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path>'),
  alert: svg('<circle cx="12" cy="12" r="9"></circle><path d="M12 8v5"></path><path d="M12 16h.01"></path>'),
  file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path><path d="M14 3v5h5"></path>'),
  out: svg('<path d="M14 4h6v6"></path><path d="M20 4 10 14"></path><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"></path>'),
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m3 7 9 6 9-6"></path>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"></path><path d="m14 6 4 4"></path>'),
  clock: svg('<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>'),
  trash: svg('<path d="M4 7h16"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M6 7l1 13h10l1-13"></path><path d="M9 7V4h6v3"></path>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"></path><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"></path>'),
  list: svg('<path d="M9 6h11"></path><path d="M9 12h11"></path><path d="M9 18h11"></path><circle cx="4.5" cy="6" r="1"></circle><circle cx="4.5" cy="12" r="1"></circle><circle cx="4.5" cy="18" r="1"></circle>'),
  olist: svg('<path d="M10 6h10"></path><path d="M10 12h10"></path><path d="M10 18h10"></path><path d="M4 5h1v4"></path><path d="M4 15h2l-2 3h2"></path>'),
  quote: svg('<path d="M7 7h4v4c0 3-2 5-4 6"></path><path d="M15 7h4v4c0 3-2 5-4 6"></path>'),
  undo: svg('<path d="M9 14 4 9l5-5"></path><path d="M4 9h10a6 6 0 0 1 0 12h-3"></path>'),
  redo: svg('<path d="m15 14 5-5-5-5"></path><path d="M20 9H10a6 6 0 0 0 0 12h3"></path>'),
  check: svg('<circle cx="12" cy="12" r="9"></circle><path d="m8 12 3 3 5-6"></path>'),
  plus: svg('<path d="M12 5v14"></path><path d="M5 12h14"></path>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15V5a1 1 0 0 1 1-1h10"></path>'),
  users: svg('<circle cx="9" cy="8" r="3.5"></circle><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"></path><path d="M16 4.5a3.5 3.5 0 0 1 0 7"></path><path d="M18 14c2 .7 3 2.8 3 6"></path>'),
  shield: svg('<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z"></path>'),
  download: svg('<path d="M12 4v11"></path><path d="m7 10 5 5 5-5"></path><path d="M5 20h14"></path>'),
  upload: svg('<path d="M12 20V9"></path><path d="m7 14 5-5 5 5"></path><path d="M5 4h14"></path>'),
  heart: svg('<path d="M3 12h4l2-5 4 10 2-5h6"></path>'),
};

// ── Frame ─────────────────────────────────────────────────────────────────

export interface Frame {
  /** Cache-busts the stylesheet and scripts: the host passes a hash of their contents. */
  readonly version: string;
  /** The signed-in person; absent on sign-in and signed-out pages. */
  readonly email?: string;
  /** The install's MCP address, for the footer. */
  readonly mcpUrl?: string;
  /** The page moves on to this address by itself, without script (PAR-105). */
  readonly refresh?: string;
  /** The left panel (UI-SPEC 2.2), on signed-in pages. Absent or null: the page fills the width. */
  readonly nav?: Html | null;
  /** The right panel, "Page and bundle" (UI-SPEC 2.5), on signed-in pages. Closed until opened. */
  readonly aside?: Html | null;
  /** The key shell.js keeps this person's panel state under in this browser (UI-SPEC 5). */
  readonly user?: string;
  /** The signed-out page: shell.js forgets every person's panel state in this browser (UI-SPEC 5). */
  readonly clearState?: boolean;
  /** An install admin: the account menu links to Admin. */
  readonly admin?: boolean;
  /** Our own scripts this page loads from /assets, such as "editor". */
  readonly scripts?: readonly ("editor" | "copy")[];
  /** The released version, shown in the footer (S8). */
  readonly release?: string;
  /** What this install calls a bundle (D75). Absent: the default. */
  readonly terms?: Terms;
  /** A line above the page for install admins, such as "a newer version is out" (S8). */
  readonly notice?: Html | null;
  /** Name, copyright and licence links. On every page the host fills this in. */
  readonly licence?: LicenceNotice;
  /** The guide page a signed-out page's footer links to as Help (D163). Absent: the guide's home. */
  readonly help?: HelpTopic;
}

function wordmark(notice: LicenceNotice): Html {
  return html`<a class="brand" href="/"><b><span>${notice.markLead}</span> ${notice.markRest}</b></a>`;
}

/**
 * The shell's header (UI-SPEC 2): the panel button, the product name (the
 * page's title on a phone), the theme switch and the account menu. Search
 * lives in the left panel.
 */
function header(frame: Frame & { email: string }, title: string): Html {
  const initial = (frame.email[0] ?? "?").toUpperCase();
  const panel = frame.nav
    ? html`<a class="icon-btn btn-left" href="#left" id="btn-left" aria-controls="left" aria-label="${W.Many} panel">${SHELL_ICON.menu}</a>`
    : "";
  const mark = frame.licence ? wordmark(frame.licence) : html`<a class="brand" href="/"><b><span>10x</span> Wiki</b></a>`;
  return html`<header class="top"><div class="top-in">
${panel}${mark}<span class="top-title">${title}</span><span class="top-spacer"></span>
${frame.aside ? html`<a class="icon-btn hide-phone btn-right" href="#right" id="btn-right" aria-controls="right" aria-label="Page and ${W.one} panel" title="Page and ${W.one}">${SHELL_ICON.panelRight}</a>` : ""}<button class="icon-btn hide-phone theme-toggle js-only" type="button" data-theme-toggle aria-label="Switch theme">${SHELL_ICON.moon}${SHELL_ICON.sun}</button>
<button class="icon-btn hide-phone js-only" type="button" data-action="shortcuts" aria-haspopup="dialog" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">${SHELL_ICON.help}</button>
${frame.aside ? html`<a class="icon-btn show-phone btn-right" href="#right" id="btn-right-phone" aria-controls="right" aria-label="Page and ${W.one}">${SHELL_ICON.more}</a>` : ""}<details class="account"><summary aria-label="Account"><span class="avatar" aria-hidden="true">${initial}</span><span class="who">${frame.email}</span></summary><div class="account-menu"><p>Signed in as ${frame.email}</p><div class="theme-choice js-only"><span id="theme-l">Theme</span><div class="theme-seg" role="radiogroup" aria-labelledby="theme-l"><button type="button" role="radio" data-theme-set="system">System</button><button type="button" role="radio" data-theme-set="light">Light</button><button type="button" role="radio" data-theme-set="dark">Dark</button></div></div><a href="/account/connections">${ICON.link}Connected apps</a><a href="${helpHref("home")}" data-help="home">${SHELL_ICON.help}Help</a>${frame.admin ? html`<a href="/admin/people">${ICON.shield}Admin</a>` : ""}<form method="post" action="/sign-out"><button class="btn ghost block" type="submit">Sign out</button></form></div></details>
</div></header>`;
}

/** UI-SPEC 6. Mod shows as Ctrl; shell.js writes ⌘ on a Mac. Opened by ? or the header's button. */
const mod = trusted('<span data-mod>Ctrl+</span>');
const shortcuts = html`<dialog class="dialog" id="keys" aria-labelledby="keys-h"><div class="dialog-in"><h2 id="keys-h">Keyboard shortcuts</h2>
<dl class="keys"><dt><kbd class="kbd">${mod}S</kbd></dt><dd>Save, while editing</dd><dt><kbd class="kbd">e</kbd></dt><dd>Edit this page</dd><dt><kbd class="kbd">Esc</kbd></dt><dd>Done editing; close a panel or this box</dd><dt><kbd class="kbd">/</kbd></dt><dd>Search in the panel</dd><dt><kbd class="kbd">${mod}\\</kbd></dt><dd>Show or hide the ${W.many} panel</dd><dt><kbd class="kbd">${mod}Shift+\\</kbd></dt><dd>Show or hide the page and ${W.one} panel</dd><dt><kbd class="kbd">?</kbd></dt><dd>This list</dd><dt><kbd class="kbd">↑ ↓ ← →</kbd></dt><dd>Move in the tree, open and close folders. Type a letter to jump.</dd></dl>
<p class="note">More in the <a href="${helpHref("home")}" data-help="home">user guide</a>.</p>
<div class="actions"><button class="btn" type="button" data-action="close-dialog">Close</button></div></div></dialog>`;

/** Licence block. AGPL §13: the source link is the running version's source. */
function footer(frame: Frame): Html {
  const product = frame.licence?.productName ?? "10x Wiki";
  const version = frame.release ? html`<span class="version">${product} ${frame.release}</span>` : "";
  const connect = frame.email !== undefined && frame.mcpUrl ? html`<span>Connect your AI app to <code>${frame.mcpUrl}</code>.</span>` : "";
  const n = frame.licence;
  const legal = n
    ? html`<p>${n.editionName}${frame.release ? html` ${frame.release}` : ""}</p>
<p>${n.copyright}</p>
<p>Licensed under <a href="${n.licenseUrl}">${n.licenseId}</a>. <a href="${n.noticeUrl}">Third-party notices</a>. <a href="${n.sourceUrl}">Source</a>. <a href="${n.commercialUrl}">Commercial licence</a>.</p>`
    : html``;
  // Signed out, there's no account menu: the footer links to the guide (D163).
  const help = frame.email === undefined ? html`<p><a href="${helpHref(frame.help ?? "home")}" data-help="${frame.help ?? "home"}">Help</a></p>` : "";
  if (!n && !connect && !version && !help) return html``;
  return html`<footer class="foot">${help}${connect}${version}${legal}</footer>`;
}

/**
 * A whole HTML document. Signed-in pages get the shell: the header, the
 * left panel and the content pane, which holds the page and the footer
 * (UI-SPEC 2.1). Every page is still whole at its own address; shell.js
 * improves it and nothing needs it to read.
 */
export function documentHtml(title: string, main: Html, frame: Frame): string {
  const signedIn = frame.email !== undefined;
  const product = frame.licence?.productName ?? "10x Wiki";
  const foot = footer(frame);
  const notice = frame.notice ? html`<div class="notice-bar">${frame.notice}</div>` : "";
  const body = signedIn
    ? html`<div class="app shelled">
<a class="skip" href="#content">Skip to page</a>
${header(frame as Frame & { email: string }, title)}
<div class="shell" id="shell">
${frame.nav ?? ""}
<div class="content" id="content" tabindex="-1">
${notice}
${main}
${foot}
</div>
${frame.aside ?? ""}
</div>
${frame.nav ? html`<a class="scrim" id="scrim" href="#" tabindex="-1" aria-hidden="true"></a>` : ""}
<div class="sr-only" aria-live="polite" id="live-polite"></div>
<div class="sr-only" aria-live="assertive" id="live-assertive"></div>
${shortcuts}
</div>`
    : html`<div class="app">
${notice}
${main}
${foot}
</div>`;
  return html`<!doctype html>
<html lang="en" class="no-js${signedIn ? " shelled" : ""}" data-one="${W.one}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="referrer" content="no-referrer">
<title>${title} · ${product}</title>
${frame.user && signedIn ? html`<meta name="wiki-user" content="${frame.user}">
` : ""}${frame.clearState ? html`<meta name="wiki-clear" content="1">
` : ""}${frame.refresh ? html`<meta http-equiv="refresh" content="0; url=${frame.refresh}">
` : ""}<link rel="stylesheet" href="/assets/app.css?v=${frame.version}">
<link rel="stylesheet" href="/assets/shell.css?v=${frame.version}">
<link rel="icon" href="/assets/icons/favicon.svg" type="image/svg+xml">
<script src="/assets/shell.js?v=${frame.version}"></script>
${(frame.scripts ?? []).map((s) => html`<script src="/assets/${s}.js?v=${frame.version}" defer></script>
`)}</head><body>
${body}
</body></html>
`.value;
}

export const crumbs = (...parts: (readonly [string, string] | string)[]) =>
  html`<nav class="crumbs" aria-label="Breadcrumb">${parts.map((p, i) => html`${i ? html`<span aria-hidden="true">/</span>` : ""}${typeof p === "string" ? html`<span>${p}</span>` : html`<a href="${p[1]}">${p[0]}</a>`}`)}</nav>`;

export const ROLE = { viewer: "Viewer", contributor: "Contributor", admin: "Admin" } as const;

export const chips = (b: BundleSummary) => html`<div class="chips">${b.personal ? html`<span class="chip personal">Personal</span>` : ""}<span class="chip role">${ROLE[b.role]}</span></div>`;

/**
 * What a bundle says about itself. A personal bundle's description is
 * written to its owner (D37), so others see whose it is instead.
 */
export function about(b: BundleSummary, me: string): { description: string; audience: string } {
  if (b.personal && b.owner !== me) return { description: `Personal notes of ${b.owner}.`, audience: b.owner };
  return { description: b.description, audience: b.audience };
}

// ── Bundle list ───────────────────────────────────────────────────────────

export function bundleList(bundles: readonly BundleSummary[], me: string, notice: Html | null = null): Html {
  const sorted = [...bundles].sort((a, b) => Number(b.personal && b.owner === me) - Number(a.personal && a.owner === me) || a.name.localeCompare(b.name));
  const list = sorted.length
    ? html`<ul class="cards">${sorted.map((b) => {
        const a = about(b, me);
        return html`<li class="card">${chips(b)}<h2><a href="${bundleHref(b.id)}">${b.name}</a></h2><p>${a.description}</p><span class="meta">For: ${a.audience}</span></li>`;
      })}</ul>`
    : html`<div class="empty spaced"><h2>You're not in any ${W.one} yet</h2><p>Ask an admin to add you to one.</p></div>`;
  return html`<main class="main">
<div class="page-head"><div><h1>Your ${W.many}</h1><p class="lede">The ${W.many} you can read. Your role in each one sets what you can do there.</p></div></div>
${notice ?? ""}
${list}
</main>`;
}

// ── Bundle view ───────────────────────────────────────────────────────────

export interface IndexItem {
  readonly path: string;
  readonly title: string;
  readonly description: string | null;
}

const ROLE_SAYS = {
  viewer: "Viewer. You can read here.",
  contributor: "Contributor. You can read, edit and add pages here.",
  admin: "Admin. You can read, edit and add pages here, and manage its members.",
} as const;

// ── Tabs, banners, actions (S6) ───────────────────────────────────────────

export type BundleTab = "pages" | "history" | "health" | "members";

/** Pages, History and Health for anyone who can read; Members for those who manage members (one table in core). */
export function bundleTabs(bundle: string, current: BundleTab, can: BundleActions, pageCount?: number, memberCount?: number): Html {
  const tab = (id: BundleTab, label: string, href: string, count?: number) =>
    html`<a href="${href}"${current === id ? trusted(' aria-current="page"') : ""}>${label}${count !== undefined ? html` <span class="count">${count}</span>` : ""}</a>`;
  return html`<nav class="tabs" aria-label="${W.One}">${can.read ? tab("pages", "Pages", bundleHref(bundle), pageCount) : ""}${can.read ? tab("history", "History", `${bundleHref(bundle)}/history`) : ""}${can.read ? tab("health", "Health", `${bundleHref(bundle)}/health`) : ""}${can.members ? tab("members", "Members", `${bundleHref(bundle)}/members`, memberCount) : ""}</nav>`;
}

export interface Banner {
  readonly kind: "ok" | "warn";
  readonly title: string;
  readonly lines?: readonly (string | Html)[];
  /** A "Learn more" link to the guide page that has the fix (D163). */
  readonly help?: HelpTopic;
}

export const banner = (b: Banner | null | undefined) =>
  b ? html`<div class="banner ${b.kind}" role="${b.kind === "warn" ? "alert" : "status"}">${b.kind === "ok" ? ICON.check : ICON.alert}<div><strong>${b.title}</strong>${(b.lines ?? []).map((l) => html`<p>${l}</p>`)}${b.help ? html`<p>${learnMore(b.help)}</p>` : ""}</div></div>` : "";

const actionLink = (href: string, icon: Html, label: string, cls = "btn small ghost") => html`<a class="${cls}" href="${href}">${icon}${label}</a>`;

export function bundleView(b: BundleSummary, me: string, items: readonly IndexItem[] | null, recent: readonly ChangeRecord[], now: Date, titles: ReadonlyMap<string, string>, can: BundleActions, done?: Banner | null): Html {
  const a = about(b, me);
  const pages = items?.length
    ? html`<ul class="index-list">${items.map((i) => {
        const folder = i.path.slice("memory/".length).includes("/") ? `${i.path.slice("memory/".length)} · ` : "";
        return html`<li><a href="${bundleHref(b.id, i.path)}"><strong>${i.title}</strong><span>${folder}${i.description ?? ""}</span></a></li>`;
      })}</ul>`
    : html`<div class="empty"><h2>No pages yet</h2><p>Ask your AI to save something here, for example: “Save what we decided about pricing to ${b.name}.”</p></div>`;
  const changes = recent.length
    ? html`<ul class="changes">${recent.map((c) => {
        const page = c.paths.find((p) => p.startsWith("memory/") && p !== "memory/index.md" && p !== "memory/log.md");
        // A New folder change (D174) names the folder, never its .keep.
        const label = page ? (isFolderMarker(page) ? `Folder ${markerFolder(page)}` : (titles.get(page) ?? page.slice("memory/".length))) : c.meta.summary;
        const href = page && titles.has(page) ? bundleHref(b.id, page) : bundleHref(b.id, "memory/log.md");
        return html`<li><a href="${href}">${label}</a><small>${c.meta.summary} · ${c.meta.actor.split("@")[0]} · <time datetime="${c.meta.time}">${shortDate(c.meta.time, now)}</time></small></li>`;
      })}</ul>`
    : html`<p>No changes in the last 30 days.</p>`;
  return html`<main class="main">
${crumbs([W.Many, "/"], b.name)}
<div class="title-row"><div class="title-chips"><h1>${b.name}</h1>${chips(b)}</div>${can.write ? html`<div class="page-actions">${actionLink(`${bundleHref(b.id)}/new`, ICON.plus, "New page", "btn small")}</div>` : ""}</div>
<p class="lede">${a.description}</p>
${bundleTabs(b.id, "pages", can, items?.length ?? 0)}
${banner(done)}
<div class="split">
<section aria-labelledby="pages-h"><h2 id="pages-h" class="sr-only">Pages</h2>${pages}</section>
<aside class="aside">
<div class="panel"><h2>About this ${W.one}</h2><p><strong>For:</strong> ${a.audience}</p><p><strong>Your role:</strong> ${ROLE_SAYS[b.role]}</p></div>
<div class="panel"><h2>Recent changes</h2>${changes}<p class="more"><a href="${bundleHref(b.id, "memory/log.md")}">Full log</a></p></div>
</aside>
</div>
</main>`;
}

// ── Page view ─────────────────────────────────────────────────────────────

export interface PageDetails {
  readonly title: string;
  readonly description: string | null;
  readonly data: Readonly<Record<string, FrontmatterValue>> | null;
  /** Lines of the frontmatter the app doesn't read, as written (security review AI-M1). */
  readonly unread?: readonly string[];
}

const text = (v: FrontmatterValue | undefined): v is string => typeof v === "string" && v.trim() !== "";
const list = (v: FrontmatterValue | undefined): string[] => (Array.isArray(v) ? v.filter(text) : text(v) ? [v] : []);
const FILED_BY: Record<string, string> = { "/sync": "from a source (/sync)", "/save": "saved by a person or their AI (/save)", "/health-check": "by a health check (/health-check)" };

/** UI-SPEC 3: the tooltip on every locked row. */
export const LOCK_TIP = "Kept exactly as filed. Ask your AI to change it.";
const LABEL: Record<string, string> = { type: "Kind", aliases: "Also called", sources: "Sources", generated: "Filed", title: "Title", description: "Description" };
const lock = html`<button type="button" class="why" data-tip="${LOCK_TIP}" title="${LOCK_TIP}" aria-label="Locked. ${LOCK_TIP}">${ICON.lock}</button>`;

/** Any frontmatter value as text: lists as chips, maps as "key: value" lines. Never Markdown or HTML. */
function value(v: FrontmatterValue): Html {
  if (typeof v === "string") return html`${v}`;
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "string")) return html`<span class="chips">${v.map((x) => html`<span class="chip">${x}</span>`)}</span>`;
    return html`${v.map((x) => value(x))}`;
  }
  return html`${Object.entries(v).map(([k, x]) => html`<span class="kv">${k}: ${typeof x === "string" ? x : value(x)}</span>`)}`;
}

/**
 * The rows people read first, as the page details showed them before
 * (Sources with their links, Also called, Kind, Filed), each locked.
 */
function friendlyRows(bundle: string, d: Readonly<Record<string, FrontmatterValue>>, titles: ReadonlyMap<string, string>): Html[] {
  const rows: Html[] = [];
  const sources = list(d.sources);
  if (sources.length) {
    rows.push(html`<dt>Sources</dt><dd><ul>${sources.map((s) => {
      if (s.startsWith("raw/")) return html`<li><a href="${bundleHref(bundle, s)}">${s}</a><span class="src-kind">source, read-only</span></li>`;
      if (s.startsWith("memory/")) return html`<li><a href="${bundleHref(bundle, s)}">${titles.get(s) ?? s}</a><span class="src-kind">page</span></li>`;
      const day = /^session:(\d{4}-\d{2}-\d{2})$/.exec(s);
      return html`<li>${day ? `Written on ${longDate(day[1]!)}, in a conversation or the web app` : s}</li>`;
    })}</ul></dd>${lock}`);
  }
  const aliases = list(d.aliases);
  if (aliases.length) rows.push(html`<dt>Also called</dt><dd>${aliases.join(", ")}</dd>${lock}`);
  if (text(d.type)) rows.push(html`<dt>Kind</dt><dd>${d.type.charAt(0).toUpperCase()}${d.type.slice(1)}</dd>${lock}`);
  const g = d.generated;
  if (g && typeof g === "object" && !Array.isArray(g) && text(g.at)) {
    const by = text(g.by) ? FILED_BY[g.by] : undefined;
    const answer = d.origin === "query" ? ", a filed answer" : "";
    rows.push(html`<dt>Filed</dt><dd>${longDate(g.at)}${by ? `, ${by}` : ""}${answer}</dd>${lock}`);
  }
  return rows;
}

/**
 * The properties block (UI-SPEC 3): every top-level field of the page's
 * frontmatter, in the file's order, as values only (the browser never gets
 * the YAML, D47). Title and description are edited where they stand, in
 * the heading and the lede; the pencil goes there. Everything else is
 * locked: core keeps it exactly as filed.
 */
function propsBlock(bundle: string, d: Readonly<Record<string, FrontmatterValue>>, titles: ReadonlyMap<string, string>, editHref: string | null, unread: readonly string[] = []): Html {
  const keys = Object.keys(d);
  if (!keys.length && !unread.length) return html``;
  const pencil = (k: string) =>
    editHref ? html`<a class="why edit" href="${editHref}" data-action="edit" data-field="${k}" aria-label="Edit the ${k}" title="Edit">${ICON.edit}</a>` : html`<span></span>`;
  const all = keys.map((k) => {
    const editable = k === "title" || k === "description";
    return html`<dt>${LABEL[k] ? LABEL[k] : html`<span class="key">${k}</span>`}</dt><dd>${value(d[k]!)}</dd>${editable ? pencil(k) : lock}`;
  });
  // Comments and lines we don't read are in the file an AI reads: never hidden here.
  if (unread.length) all.push(html`<dt>Other lines</dt><dd><pre class="unread">${unread.join("\n")}</pre></dd>${lock}`);
  const shown = friendlyRows(bundle, d, titles);
  const n = keys.length;
  return html`<details class="props" id="props" open><summary>${trusted('<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"></path></svg>')}Properties <span class="count">${n} ${n === 1 ? "field" : "fields"}</span></summary>
<div class="props-body">${shown.length ? html`<dl class="prop-rows">${shown}</dl>` : ""}
<details class="all-props"${unread.length ? html` open` : ""}><summary>All properties (${n})${unread.length ? `, and ${unread.length} other ${unread.length === 1 ? "line" : "lines"}` : ""}</summary><dl class="prop-rows">${all}</dl></details></div></details>`;
}

/**
 * Edit in place (UI-SPEC 2.3), for those the role table lets write: the
 * page's own form, around the reading view. Built in forms.ts.
 */
export interface InPlace {
  /** POST /b/<bundle>/edit/<path>: the same route, fields and checks as the edit page. */
  readonly action: string;
  /** Opened at /b/<bundle>/edit/<path>: the page starts in edit mode. */
  readonly editing: boolean;
  /** The form token and the base revision. */
  readonly hidden: Html;
  /** The title and description as inputs, where the heading and the lede stand. */
  readonly head: Html;
  readonly editor: Html;
  /** The save bar: its state, "What did you change?", Done and Save (UI-SPEC 2.4). */
  readonly bar: Html;
}

export function pageView(b: BundleSummary, path: string, page: PageDetails, body: Html, titles: ReadonlyMap<string, string>, can: BundleActions, done?: Banner | null, edit: InPlace | null = null): Html {
  const editHref = edit ? edit.action : null;
  const actions = html`<div class="page-actions">${editHref ? html`<a class="btn small" href="${editHref}" data-action="edit">${ICON.edit}Edit <kbd class="kbd hide-phone" aria-hidden="true">e</kbd></a>` : ""}${moreButton}</div>`;
  const chip = b.role === "viewer" ? html`<span class="chip role" title="${VIEWER_TIP}">${ROLE.viewer}</span>` : "";
  const read = html`<div class="title-row"><div class="title-wrap"><h1>${page.title}</h1>${chip}</div>${actions}</div>
${page.description ? html`<p class="lede">${page.description}</p>` : ""}`;
  const props = page.data ? propsBlock(b.id, page.data, titles, editHref, page.unread) : "";
  const crumbsHtml = crumbs([W.Many, "/"], [b.name, bundleHref(b.id)], page.title);
  if (!edit) {
    return html`<main class="main" id="page">
${crumbsHtml}
${banner(done)}
<article>
${read}
${props}
<div class="prose">${body}</div>
</article>
<p class="small page-path">${path}</p>
</main>`;
  }
  // Both views are in the page; the class picks one, so Edit (or e) needs no new page.
  return html`<main class="main in-place${edit.editing ? trusted(" editing") : ""}" id="page" data-page="${bundleHref(b.id, path)}" data-title="${page.title}" data-bundle-name="${b.name}">
${crumbsHtml}
${banner(done)}
<form class="page-form" id="edit-form" method="post" action="${edit.action}" novalidate data-inplace>
${edit.hidden}
<div class="read-part">${read}</div>
<div class="edit-part">${edit.head}</div>
${props}
<div class="prose read-part">${body}</div>
<div class="edit-part">${edit.editor}</div>
<p class="small page-path">${path}</p>
${edit.bar}
</form>
</main>`;
}

/** Opens the right panel (UI-SPEC 2.5): the page's history, Delete, Copy link, the bundle's log and members. */
const moreButton = html`<a class="btn small ghost more-btn" href="#right" data-action="toggle-right" aria-controls="right" aria-label="Page and ${W.one} panel" title="History, delete, link and more">${SHELL_ICON.more}</a>`;

export function sourceView(b: BundleSummary, path: string, content: string, _can: BundleActions, confirm?: Html): Html {
  // Remove source is in the right panel, for bundle admins (UI-SPEC 2.5).
  const remove = confirm ? "" : html`<div class="page-actions">${moreButton}</div>`;
  // Hidden characters made visible; the file is unchanged (FIX-PLAN D-L).
  const shown = showHidden(content);
  return html`<main class="main">
${crumbs([W.Many, "/"], [b.name, bundleHref(b.id)], "Source")}
<div class="title-row"><h1 class="source-name">${path.split("/").pop() ?? path}</h1>${remove}</div>
${confirm ?? ""}
<div class="source-banner">${ICON.lock}<span><strong>Source, read-only.</strong> Kept exactly as it was filed, in raw/. Pages cite it; nobody edits it.</span></div>
${shown === content ? "" : html`<p class="hidden-chars">${ICON.alert}<span><strong>This source holds characters people can't see.</strong> They're shown here as ⟨U+…⟩. The file keeps them, and an AI reading it reads them.</span></p>`}
<div class="source-text">${shown}</div>
<p class="small page-path">${path}</p>
</main>`;
}

// ── Search ────────────────────────────────────────────────────────────────

/** Marks words in the snippet that start with a searched word ("price" marks "pricing"). */
export function highlight(snippet: string, words: readonly string[]): Html {
  const starts = words.map((w) => w.toLowerCase()).filter(Boolean);
  if (!starts.length) return html`${snippet}`;
  const parts: Html[] = [];
  let last = 0;
  for (const m of snippet.matchAll(/[\p{L}\p{N}_]+/gu)) {
    if (!starts.some((w) => m[0].toLowerCase().startsWith(w))) continue;
    parts.push(html`${snippet.slice(last, m.index)}<mark>${m[0]}</mark>`);
    last = m.index + m[0].length;
  }
  parts.push(html`${snippet.slice(last)}`);
  return html`${parts}`;
}

export const SEARCH_LIMIT = 50;

export function searchView(q: string, scope: string, bundles: readonly BundleSummary[], hits: readonly SearchHit[] | null): Html {
  const names = new Map(bundles.map((b) => [b.id, b.name]));
  const words = q.split(/\s+/).filter(Boolean);
  const form = html`<form class="search-form" role="search" method="get" action="/search">
<label>Words to find<input type="search" name="q" value="${q}"></label>
<label>In<select name="b"><option value="">All my ${W.many}</option>${[...bundles].sort((a, b) => a.name.localeCompare(b.name)).map((b) => html`<option value="${b.id}"${b.id === scope ? trusted(" selected") : ""}>${b.name}</option>`)}</select></label>
<button class="btn" type="submit">Search</button>
</form>`;
  let results: Html | string = "";
  if (hits && hits.length === 0) {
    results = html`<div class="empty spaced"><h2>No pages match “${q}”</h2><p>Every word must match. Try fewer words, or word starts: “price” finds “pricing”.</p></div>`;
  } else if (hits) {
    const count = hits.length === 1 ? "1 page matches." : hits.length >= SEARCH_LIMIT ? `Showing the best ${SEARCH_LIMIT} pages.` : `${hits.length} pages match.`;
    results = html`<p class="count">${count} Every word must match; word starts count, so “price” finds “pricing”.</p>
<ul class="results">${hits.map((h) => html`<li><h2><a href="${bundleHref(h.bundle, h.path)}">${h.title}</a></h2><div class="where"><span class="chip">${names.get(h.bundle) ?? ""}</span><span>${h.path.replace(/^memory\//, "")}</span></div><p>${highlight(h.snippet, words)}</p></li>`)}</ul>`;
  }
  const everywhere = q && scope ? html`<p class="small"><a href="/search?q=${encodeURIComponent(q)}">Search all ${W.many}</a></p>` : "";
  return html`<main class="main"><h1>Search</h1>${form}${everywhere}${results}</main>`;
}

// ── Leaving the bundle ────────────────────────────────────────────────────

export function leaveView(to: URL, from: { title: string; href: string } | null, productName: string): Html {
  const host = to.protocol === "mailto:" ? to.pathname : to.host;
  const rest = to.protocol === "mailto:" ? "" : to.href.slice(to.href.indexOf(to.host) + to.host.length);
  const prefix = to.protocol === "mailto:" ? "mailto:" : `${to.protocol}//`;
  const goes = to.protocol === "mailto:" ? `opens an email to someone outside your ${productName}:` : `goes to a website outside your ${productName}:`;
  return html`<main class="center">
<div class="message">
<div class="badge-icon warn">${to.protocol === "mailto:" ? ICON.mail : ICON.out}</div>
<h1>You are leaving this ${W.one}</h1>
<p>This link${from ? html` on <strong>${from.title}</strong>` : ""} ${goes}</p>
<div class="url">${prefix}<b>${host}</b>${rest}</div>
<p>Pages are written by AI from your sources, so check the address before you go. The other site won't be told which page you came from.</p>
<div class="actions">
<a class="btn" href="${to.href}" rel="noopener noreferrer" target="_blank" referrerpolicy="no-referrer">Continue to ${host.replace(/^www\./, "")}</a>
${from ? html`<a class="btn ghost" href="${from.href}">Back to the page</a>` : html`<a class="btn ghost" href="/">Your ${W.many}</a>`}
</div>
</div>
</main>`;
}

// ── Messages: refusals, sign-in, errors ───────────────────────────────────

interface MessageOptions {
  readonly icon?: "lock" | "alert" | "file" | "check";
  /** Replaces the icon. The sign-in pages pass the wordmark. */
  readonly badge?: Html;
  readonly warn?: boolean;
  readonly title: string;
  readonly lines: readonly (string | Html)[];
  readonly actions?: readonly { label: string; href: string; ghost?: boolean; block?: boolean; icon?: Html }[];
  /** Fills the window (no header above it). */
  readonly full?: boolean;
  /** A "Learn more" link to the guide page that has the fix (D163). */
  readonly help?: HelpTopic;
}

export function message(o: MessageOptions): Html {
  const icon = o.badge ?? (o.icon ? html`<div class="badge-icon${o.warn ? " warn" : ""}">${ICON[o.icon]}</div>` : "");
  const actions = o.actions?.length
    ? html`<div class="actions">${o.actions.map((a) => html`<a class="btn${a.ghost ? " ghost" : ""}${a.block ? " block" : ""}" href="${a.href}">${a.icon ?? ""}${a.label}</a>`)}</div>`
    : "";
  const help = o.help ? html`<p class="small">${learnMore(o.help)}</p>` : "";
  return html`<main class="center${o.full ? " full" : ""}"><div class="message">${icon}<h1>${o.title}</h1>${o.lines.map((l) => (typeof l === "string" ? html`<p>${l}</p>` : l))}${actions}${help}</div></main>`;
}

export const notAllowed = (why: string, back: { label: string; href: string }) =>
  message({ icon: "lock", title: "You can't do that here", lines: [why], actions: [{ label: back.label, href: back.href, ghost: true }] });

export const formExpired = () =>
  message({
    icon: "alert",
    warn: true,
    title: "This form can't be sent",
    lines: ["It came from another site, or it was opened before you last signed in. Nothing was changed. Go back, reload the page and try again."],
    actions: [{ label: `Your ${W.many}`, href: "/", ghost: true }],
  });

export const NO_ACCESS_TITLE = `You don't have access to that ${W.one}, or it doesn't exist`;

export const noAccess = () =>
  message({ icon: "lock", title: NO_ACCESS_TITLE, lines: [`If you need it, ask the ${W.one}'s admin to add you.`], actions: [{ label: `Your ${W.many}`, href: "/", ghost: true }], help: "readingAndAccess" });

export const noPage = (b: BundleSummary, path: string) =>
  message({ icon: "file", title: `There's no page ${path} in ${b.name}`, lines: [`It may have been renamed or deleted. The ${W.one}'s index lists every page.`], actions: [{ label: "Open the index", href: bundleHref(b.id), ghost: true }] });

/** A file saved before the path checks, which can't be opened (FIX-PLAN D-L). Bundle admins get the way to delete it. */
export const stuckView = (b: BundleSummary, path: string, can: BundleActions) =>
  message({
    icon: "alert",
    warn: true,
    title: "This file's name has hidden characters",
    lines: [
      html`<p>Its name is <code>${shownPath(path)}</code>. It was saved before names were checked. A name like this can pass for another ${isRaw(path) ? "source" : "page"}'s, so it can't be opened.</p>`,
      can.removeSource ? `You're ${W.aOne} admin here, so you can delete it. It stays in the history.` : `${W.AOne} admin of ${b.name} can delete it.`,
    ],
    actions: [...(can.removeSource ? [{ label: "Delete it", href: `${bundleHref(b.id)}/delete/${path.split("/").map(encodeURIComponent).join("/")}` }] : []), { label: "Open the index", href: bundleHref(b.id), ghost: true }],
  });

export const notFound = () => message({ icon: "file", title: "There's nothing here", lines: [`Check the address, or start from your ${W.many}.`], actions: [{ label: `Your ${W.many}`, href: "/", ghost: true }] });

export const unavailable = (retry: string) =>
  message({ icon: "alert", warn: true, title: "Storage isn't answering right now", lines: ["Nothing is lost. Try again in a minute."], actions: [{ label: "Try again", href: retry, ghost: true }] });

export const broken = () =>
  message({ icon: "alert", warn: true, title: "Something went wrong", lines: ["Nothing was changed. Try again, and if it keeps happening tell your install's admin."], actions: [{ label: `Your ${W.many}`, href: "/", ghost: true }] });

export const badLink = () => message({ icon: "alert", warn: true, title: "This link can't be opened", lines: ["Only web links, and email links that add no cc, bcc or text, can be followed from a page."], actions: [{ label: `Your ${W.many}`, href: "/", ghost: true }] });

/** About this install: the public build, and where the licence details sit (the footer). */
export function aboutView(): Html {
  return html`<main class="main"><div class="page-head"><div>
<h1>About</h1>
<p class="lede">This install runs the open source (AGPLv3) public build. A one-time commercial licence is available for anyone who cannot meet the AGPL's terms. The commercial build is not open source.</p>
</div></div></main>`;
}

export const signIn = (start: string, notice: LicenceNotice) =>
  message({
    full: true,
    badge: wordmark(notice),
    title: "Sign in",
    lines: ["Use your work email. On the next page, get a one-time code, or choose Google if your company has turned it on.", html`<p class="small">Only members of this ${notice.productName} can sign in. Your company runs it in its own Cloudflare account, and Cloudflare Access checks it's you.</p>`],
    actions: [{ label: "Continue", href: start, block: true, icon: ICON.mail }],
    help: "signIn",
  });

export const signedOut = (signInHref: string, notice: LicenceNotice) =>
  message({ full: true, badge: wordmark(notice), title: "You're signed out", lines: [`Sign in again to carry on. Your ${W.many} are as you left them.`, "On a shared computer? If you signed in with Google, sign out of Google too."], actions: [{ label: "Sign in", href: signInHref, block: true }], help: "signIn" });

/** On the way to the identity provider's own sign-out (PAR-105). It moves on by itself; the button is for a browser that doesn't. For another email, a session of ours may still be open, so it doesn't say otherwise. */
export const signingOut = (to: string, notice: LicenceNotice, another = false) =>
  message({ full: true, badge: wordmark(notice), title: another ? "Signing you out of Cloudflare…" : "Signing you out…", lines: [another ? "So you can sign in with another email." : `You're signed out of ${notice.productName}. Now signing you out of Cloudflare…`], actions: [{ label: "Continue", href: to, block: true }] });

/** Cloudflare didn't say it remembers nobody (PAR-105). After Sign out our own session has ended; for another email that isn't known, so it isn't said. */
export const stillRemembered = (signInHref: string, retry: string, notice: LicenceNotice, another = false) =>
  message({
    full: true,
    badge: wordmark(notice),
    title: another ? "Cloudflare may still remember you in this browser" : `You're signed out of ${notice.productName}`,
    lines: [another ? "So it may sign you in with the same email again. On a shared computer, close every browser window before someone else uses it." : "Cloudflare may still remember you in this browser. On a shared computer, close every browser window before someone else uses it."],
    actions: [{ label: "Try again", href: retry }, { label: "Sign in", href: signInHref, ghost: true }],
    help: "signingIn",
  });

export const notMember = (email: string, retry: string, notice: LicenceNotice) =>
  message({
    full: true,
    icon: "alert",
    warn: true,
    title: `${email} isn't a member of this ${notice.productName}`,
    lines: ["Ask an admin to invite you. If you use a different email for work, sign in with that one."],
    actions: [{ label: "Sign in with another email", href: retry }],
    help: "signingIn",
  });

export const signInFailed = (reason: string, retry: string) =>
  message({ full: true, icon: "alert", warn: true, title: "Sign-in didn't work", lines: [reason], actions: [{ label: "Try again", href: retry }], help: "signingIn" });

export const signInUnavailable = () =>
  message({
    full: true,
    icon: "alert",
    warn: true,
    title: "Sign-in is not set up yet",
    lines: ["Whoever installed this 10x Wiki finishes setting it up on its setup page. It takes about five minutes and needs the Cloudflare account that runs it."],
    actions: [{ label: "Set up sign-in", href: "/setup" }],
    help: "setUpSignIn",
  });
