/**
 * The web app's pages (spec 7, read side), from the approved S5 mocks.
 * Server-rendered HTML, no script. One set of markup: the stylesheet changes
 * the layout by width (container queries), so phone and desktop match.
 */
import type { BundleSummary, ChangeRecord, FrontmatterValue, SearchHit } from "@10x-wiki/core";
import { bundleHref, html, longDate, shortDate, trusted, type Html } from "./html";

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
const ICON = {
  search: svg('<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path>'),
  alert: svg('<circle cx="12" cy="12" r="9"></circle><path d="M12 8v5"></path><path d="M12 16h.01"></path>'),
  file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path><path d="M14 3v5h5"></path>'),
  out: svg('<path d="M14 4h6v6"></path><path d="M20 4 10 14"></path><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"></path>'),
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m3 7 9 6 9-6"></path>'),
};

// ── Frame ─────────────────────────────────────────────────────────────────

export interface Frame {
  /** Cache-busts the stylesheet between versions. */
  readonly version: string;
  /** The signed-in person; absent on sign-in and signed-out pages. */
  readonly email?: string;
  /** The install's MCP address, for the footer. */
  readonly mcpUrl?: string;
  /** The identity provider's sign-out origin, allowed in the CSP's form-action (D44). */
  readonly signOutOrigin?: string;
  /** Kept in the header search box. */
  readonly q?: string;
  /** Name, copyright and licence links. On every page, signed in or not. */
  readonly notice: LicenceNotice;
}

function wordmark(notice: LicenceNotice): Html {
  return html`<a class="brand" href="/"><b><span>${notice.markLead}</span> ${notice.markRest}</b></a>`;
}

function header(frame: Frame & { email: string }): Html {
  const initial = (frame.email[0] ?? "?").toUpperCase();
  return html`<header class="top"><div class="top-in">
${wordmark(frame.notice)}
<form class="top-search" role="search" method="get" action="/search"><label class="sr-only" for="top-q">Search your bundles</label><input type="search" id="top-q" name="q" placeholder="Search your bundles" value="${frame.q ?? ""}"><button class="btn" type="submit" aria-label="Search">${ICON.search}</button></form>
<a class="top-search-link" href="/search" aria-label="Search">${ICON.search}</a>
<details class="account"><summary><span class="who">${frame.email}</span><span class="avatar" aria-hidden="true">${initial}</span><span class="sr-only">Account</span></summary><div class="account-menu"><p>Signed in as ${frame.email}</p><form method="post" action="/sign-out"><button class="btn ghost block" type="submit">Sign out</button></form></div></details>
</div></header>`;
}

/** Licence block on every page. AGPL §13: the source link is the running version's source. */
function footer(frame: Frame): Html {
  const n = frame.notice;
  const connect = frame.email !== undefined && frame.mcpUrl ? html`<p>Connect your AI app to <code>${frame.mcpUrl}</code>.</p>` : "";
  return html`<footer class="foot">
<p>${n.editionName} <span class="version">${frame.version}</span></p>
<p>${n.copyright}</p>
<p>Licensed under <a href="${n.licenseUrl}">${n.licenseId}</a>. <a href="${n.noticeUrl}">Third-party notices</a>. <a href="${n.sourceUrl}">Source</a>. <a href="${n.commercialUrl}">Commercial licence</a>.</p>
${connect}
</footer>`;
}

/** A whole HTML document. */
export function documentHtml(title: string, main: Html, frame: Frame): string {
  const signedIn = frame.email !== undefined;
  return html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<title>${title} · ${frame.notice.editionName}</title>
<link rel="stylesheet" href="/assets/app.css?v=${frame.version}">
<link rel="icon" href="/assets/icons/favicon.svg" type="image/svg+xml">
</head><body><div class="app">
${signedIn ? header(frame as Frame & { email: string }) : ""}
${main}
${footer(frame)}
</div></body></html>
`.value;
}

const crumbs = (...parts: (readonly [string, string] | string)[]) =>
  html`<nav class="crumbs" aria-label="Breadcrumb">${parts.map((p, i) => html`${i ? html`<span aria-hidden="true">/</span>` : ""}${typeof p === "string" ? html`<span>${p}</span>` : html`<a href="${p[1]}">${p[0]}</a>`}`)}</nav>`;

const ROLE = { viewer: "Viewer", contributor: "Contributor", admin: "Admin" } as const;

const chips = (b: BundleSummary) => html`<div class="chips">${b.personal ? html`<span class="chip personal">Personal</span>` : ""}<span class="chip role">${ROLE[b.role]}</span></div>`;

/**
 * What a bundle says about itself. A personal bundle's description is
 * written to its owner (D37), so others see whose it is instead.
 */
function about(b: BundleSummary, me: string): { description: string; audience: string } {
  if (b.personal && b.owner !== me) return { description: `Personal notes of ${b.owner}.`, audience: b.owner };
  return { description: b.description, audience: b.audience };
}

// ── Bundle list ───────────────────────────────────────────────────────────

export function bundleList(bundles: readonly BundleSummary[], me: string): Html {
  const sorted = [...bundles].sort((a, b) => Number(b.personal && b.owner === me) - Number(a.personal && a.owner === me) || a.name.localeCompare(b.name));
  const list = sorted.length
    ? html`<ul class="cards">${sorted.map((b) => {
        const a = about(b, me);
        return html`<li class="card">${chips(b)}<h2><a href="${bundleHref(b.id)}">${b.name}</a></h2><p>${a.description}</p><span class="meta">For: ${a.audience}</span></li>`;
      })}</ul>`
    : html`<div class="empty spaced"><h2>You're not in any bundle yet</h2><p>Ask an admin to add you to one.</p></div>`;
  return html`<main class="main">
<div class="page-head"><div><h1>Your bundles</h1><p class="lede">The bundles you can read. Your role in each one sets what you can do there.</p></div></div>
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
  contributor: "Contributor. You can read here. Saving is from your AI for now.",
  admin: "Admin. You can read here. Saving is from your AI for now.",
} as const;

export function bundleView(b: BundleSummary, me: string, items: readonly IndexItem[] | null, recent: readonly ChangeRecord[], now: Date, titles: ReadonlyMap<string, string>): Html {
  const a = about(b, me);
  const pages = items?.length
    ? html`<ul class="index-list">${items.map((i) => {
        const folder = i.path.slice("memory/".length).includes("/") ? `${i.path.slice("memory/".length)} · ` : "";
        return html`<li><a href="${bundleHref(b.id, i.path)}"><strong>${i.title}</strong><span>${folder}${i.description ?? "This page needs fixing."}</span></a></li>`;
      })}</ul>`
    : html`<div class="empty"><h2>No pages yet</h2><p>Ask your AI to save something here, for example: “Save what we decided about pricing to ${b.name}.”</p></div>`;
  const changes = recent.length
    ? html`<ul class="changes">${recent.map((c) => {
        const page = c.paths.find((p) => p.startsWith("memory/") && p !== "memory/index.md" && p !== "memory/log.md");
        const label = page ? (titles.get(page) ?? page.slice("memory/".length)) : c.meta.summary;
        const href = page && titles.has(page) ? bundleHref(b.id, page) : bundleHref(b.id, "memory/log.md");
        return html`<li><a href="${href}">${label}</a><small>${c.meta.summary} · ${c.meta.actor.split("@")[0]} · <time datetime="${c.meta.time}">${shortDate(c.meta.time, now)}</time></small></li>`;
      })}</ul>`
    : html`<p>No changes in the last 30 days.</p>`;
  return html`<main class="main">
${crumbs(["Bundles", "/"], b.name)}
<div class="title-row"><h1>${b.name}</h1>${chips(b)}</div>
<p class="lede">${a.description}</p>
<div class="split">
<section aria-labelledby="pages-h"><h2 id="pages-h" class="sr-only">Pages</h2>${pages}</section>
<aside class="aside">
<div class="panel"><h2>About this bundle</h2><p><strong>For:</strong> ${a.audience}</p><p><strong>Your role:</strong> ${ROLE_SAYS[b.role]}</p></div>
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
}

const text = (v: FrontmatterValue | undefined): v is string => typeof v === "string" && v.trim() !== "";
const list = (v: FrontmatterValue | undefined): string[] => (Array.isArray(v) ? v.filter(text) : text(v) ? [v] : []);
const FILED_BY: Record<string, string> = { "/sync": "from a source (/sync)", "/save": "from a conversation (/save)", "/health-check": "by a health check (/health-check)" };

function details(bundle: string, d: Readonly<Record<string, FrontmatterValue>>, titles: ReadonlyMap<string, string>): Html {
  const rows: Html[] = [];
  const sources = list(d.sources);
  if (sources.length) {
    rows.push(html`<dt>Sources</dt><dd><ul>${sources.map((s) => {
      if (s.startsWith("raw/")) return html`<li><a href="${bundleHref(bundle, s)}">${s}</a><span class="src-kind">source, read-only</span></li>`;
      if (s.startsWith("memory/")) return html`<li><a href="${bundleHref(bundle, s)}">${titles.get(s) ?? s}</a><span class="src-kind">page</span></li>`;
      const day = /^session:(\d{4}-\d{2}-\d{2})$/.exec(s);
      return html`<li>${day ? `Conversation on ${longDate(day[1]!)}` : s}</li>`;
    })}</ul></dd>`);
  }
  const aliases = list(d.aliases);
  if (aliases.length) rows.push(html`<dt>Also called</dt><dd>${aliases.join(", ")}</dd>`);
  if (text(d.type)) rows.push(html`<dt>Kind</dt><dd>${d.type.charAt(0).toUpperCase()}${d.type.slice(1)}</dd>`);
  const g = d.generated;
  if (g && typeof g === "object" && !Array.isArray(g) && text(g.at)) {
    const by = text(g.by) ? FILED_BY[g.by] : undefined;
    const answer = d.origin === "query" ? ", a filed answer" : "";
    rows.push(html`<dt>Filed</dt><dd>${longDate(g.at)}${by ? `, ${by}` : ""}${answer}</dd>`);
  }
  return rows.length ? html`<dl class="details">${rows}</dl>` : html``;
}

export function pageView(b: BundleSummary, path: string, page: PageDetails, body: Html, titles: ReadonlyMap<string, string>): Html {
  return html`<main class="main">
${crumbs(["Bundles", "/"], [b.name, bundleHref(b.id)], page.title)}
<article>
<h1>${page.title}</h1>
${page.description ? html`<p class="lede">${page.description}</p>` : ""}
${page.data ? details(b.id, page.data, titles) : ""}
<div class="prose">${body}</div>
</article>
<p class="small page-path">${path}</p>
</main>`;
}

export function sourceView(b: BundleSummary, path: string, content: string): Html {
  return html`<main class="main">
${crumbs(["Bundles", "/"], [b.name, bundleHref(b.id)], "Source")}
<h1 class="source-name">${path.split("/").pop() ?? path}</h1>
<div class="source-banner">${ICON.lock}<span><strong>Source, read-only.</strong> Kept exactly as it was filed, in raw/. Pages cite it; nobody edits it.</span></div>
<div class="source-text">${content}</div>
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
<label>In<select name="b"><option value="">All my bundles</option>${[...bundles].sort((a, b) => a.name.localeCompare(b.name)).map((b) => html`<option value="${b.id}"${b.id === scope ? trusted(" selected") : ""}>${b.name}</option>`)}</select></label>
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
  return html`<main class="main"><h1>Search</h1>${form}${results}</main>`;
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
<h1>You are leaving this bundle</h1>
<p>This link${from ? html` on <strong>${from.title}</strong>` : ""} ${goes}</p>
<div class="url">${prefix}<b>${host}</b>${rest}</div>
<p>Pages are written by AI from your sources, so check the address before you go. The other site won't be told which page you came from.</p>
<div class="actions">
<a class="btn" href="${to.href}" rel="noopener noreferrer" target="_blank" referrerpolicy="no-referrer">Continue to ${host.replace(/^www\./, "")}</a>
${from ? html`<a class="btn ghost" href="${from.href}">Back to the page</a>` : html`<a class="btn ghost" href="/">Your bundles</a>`}
</div>
</div>
</main>`;
}

// ── Messages: refusals, sign-in, errors ───────────────────────────────────

interface MessageOptions {
  readonly icon?: "lock" | "alert" | "file";
  /** Replaces the icon. The sign-in pages pass the wordmark. */
  readonly badge?: Html;
  readonly warn?: boolean;
  readonly title: string;
  readonly lines: readonly (string | Html)[];
  readonly actions?: readonly { label: string; href: string; ghost?: boolean; block?: boolean; icon?: Html }[];
  /** Fills the window (no header above it). */
  readonly full?: boolean;
}

export function message(o: MessageOptions): Html {
  const icon = o.badge ?? (o.icon ? html`<div class="badge-icon${o.warn ? " warn" : ""}">${ICON[o.icon]}</div>` : "");
  const actions = o.actions?.length
    ? html`<div class="actions">${o.actions.map((a) => html`<a class="btn${a.ghost ? " ghost" : ""}${a.block ? " block" : ""}" href="${a.href}">${a.icon ?? ""}${a.label}</a>`)}</div>`
    : "";
  return html`<main class="center${o.full ? " full" : ""}"><div class="message">${icon}<h1>${o.title}</h1>${o.lines.map((l) => (typeof l === "string" ? html`<p>${l}</p>` : l))}${actions}</div></main>`;
}

export const NO_ACCESS_TITLE = "You don't have access to that bundle, or it doesn't exist";

export const noAccess = () =>
  message({ icon: "lock", title: NO_ACCESS_TITLE, lines: ["If you need it, ask the bundle's admin to add you."], actions: [{ label: "Your bundles", href: "/", ghost: true }] });

export const noPage = (b: BundleSummary, path: string) =>
  message({ icon: "file", title: `There's no page ${path} in ${b.name}`, lines: ["It may have been renamed or deleted. The bundle's index lists every page."], actions: [{ label: "Open the index", href: bundleHref(b.id), ghost: true }] });

export const notFound = () => message({ icon: "file", title: "There's nothing here", lines: ["Check the address, or start from your bundles."], actions: [{ label: "Your bundles", href: "/", ghost: true }] });

export const unavailable = (retry: string) =>
  message({ icon: "alert", warn: true, title: "Storage isn't answering right now", lines: ["Nothing is lost. Try again in a minute."], actions: [{ label: "Try again", href: retry, ghost: true }] });

export const broken = () =>
  message({ icon: "alert", warn: true, title: "Something went wrong", lines: ["Nothing was changed. Try again, and if it keeps happening tell your install's admin."], actions: [{ label: "Your bundles", href: "/", ghost: true }] });

export const badLink = () => message({ icon: "alert", warn: true, title: "This link can't be opened", lines: ["Only web and email links can be followed from a page."], actions: [{ label: "Your bundles", href: "/", ghost: true }] });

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
    lines: ["Use your work email. We'll send you a one-time code to confirm it's you.", html`<p class="small">Only members of this ${notice.productName} can sign in. Your company runs it in its own Cloudflare account, and Cloudflare Access sends the code.</p>`],
    actions: [{ label: "Continue with email", href: start, block: true, icon: ICON.mail }],
  });

export const signedOut = (signInHref: string, notice: LicenceNotice) =>
  message({ full: true, badge: wordmark(notice), title: "You're signed out", lines: ["Sign in again to carry on. Your bundles are as you left them."], actions: [{ label: "Sign in", href: signInHref, block: true }] });

export const notMember = (email: string, retry: string, notice: LicenceNotice) =>
  message({
    full: true,
    icon: "alert",
    warn: true,
    title: `${email} isn't a member of this ${notice.productName}`,
    lines: ["Ask an admin to invite you. If you use a different email for work, sign in with that one."],
    actions: [{ label: "Sign in with another email", href: retry }],
  });

export const signInFailed = (reason: string, retry: string) =>
  message({ full: true, icon: "alert", warn: true, title: "Sign-in didn't work", lines: [reason], actions: [{ label: "Try again", href: retry }] });

export const signInUnavailable = () =>
  message({ full: true, icon: "alert", warn: true, title: "Sign-in is not set up yet", lines: ["Your install's admin needs to finish setting up sign-in. See docs/IDENTITY.md."] });
