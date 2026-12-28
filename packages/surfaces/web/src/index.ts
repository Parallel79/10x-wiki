/**
 * Web app surface (spec 7 and 7.1): browse, search and read (S5); edit and
 * administer (S6).
 *
 * Layer rules (spec 2.1): imports core only, plus markdown-it for this
 * package (D38). It calls the same core functions the MCP tools use and
 * decides nothing about access: every refusal comes from core, on the
 * server, per request. Saves, deletes and undos go through core's write
 * path, the same one the AI uses. Which buttons a page shows comes from
 * core's one role table (bundleActions), the same table core checks.
 *
 * The host signs the person in, checks every POST's origin and form token,
 * and hands over the authenticated principal and the form. Every response
 * carries the strict headers in respond.ts; the only script is our own,
 * from /assets.
 */
import { bundleActions as roleTable, INDEX, LOG, isFolderMarker, isInstallAdmin, isPage, isRaw, isStuck, Refused, titleOf, type BundleId, type BundleSummary, type Core, type InstallRole } from "@10x-wiki/core";
import * as admin from "./admin";
import * as connections from "./connections";
import { reminderBanner } from "./export-views";
import { updateBanner } from "./health-views";
import * as bundleActions from "./bundle-actions";
import { actionsFor, indexFor, indexOf, readableSummary, type Ctx, type WebApp } from "./context";
import { bundleHref, trusted, type Html, W } from "./html";
import { leaveHref } from "./markdown";
import { renderPage } from "./page-view";
import { page, securityHeaders } from "./respond";
import { logLines, PAGE_HISTORY, RECENT, rightPanel } from "./right";
import { leftPanel, type Index, type TreeAt } from "./shell";
import * as skills from "./skills";
import * as views from "./views";

export { views };
export type { LicenceNotice } from "./views";
export type { WebApp, WebOps } from "./context";
export { renderMarkdown, sanitize, linkTarget } from "./markdown";
export { html, escape, type Html } from "./html";
export { HELP, helpHref, docsRoute, type HelpTopic } from "./help";
export { CSP, csp, securityHeaders, page, redirect } from "./respond";
export { leaveHref };
export { zipStream, openZip, ZipRefused } from "./zip";
export { openUpload } from "./restore-upload";
export { cloneCommand } from "./export-views";
export { updateBanner } from "./health-views";
export * as setupViews from "./setup-views";

/** Paths this surface answers. Everything else is the host's. */
export function isWebPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/search" ||
    pathname === "/leave" ||
    pathname === "/account/connections" ||
    connections.allowPath(pathname) !== null ||
    pathname === "/b" ||
    pathname.startsWith("/b/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    skills.isSkillsPath(pathname)
  );
}

/** Paths that take a POST: the forms that change something. Everything else is GET only. */
export function acceptsPost(pathname: string): boolean {
  if (connections.allowPath(pathname) !== null) return true;
  if (pathname === "/account/connections" || pathname === "/admin/connections" || pathname === "/admin/people" || pathname === "/admin/bundles/new" || pathname === "/admin/settings" || pathname === "/admin/download" || pathname === "/admin/health" || skills.skillsPost(pathname) || acceptsUpload(pathname)) return true;
  const route = bundleRoute(pathname);
  return route !== null && route.action !== null && bundleActions.POST_ACTIONS.has(route.action);
}

/**
 * Paths whose form sends a file (multipart, larger): restoring a bundle
 * from a zip (S7), importing a skill pack (SK7). The host gives them the
 * same origin and token checks.
 */
export function acceptsUpload(pathname: string): boolean {
  return pathname === "/admin/restore" || pathname === skills.IMPORT_PATH;
}

/** The largest zip a restore takes (S7). */
export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;

/**
 * Serves one request. Refusals core makes become pages. not_signed_in and
 * not_a_member are rethrown: the host ends the session and shows sign-in.
 */
export async function handleWeb(request: Request, given: WebApp): Promise<Response> {
  const url = new URL(request.url);
  const post = request.method === "POST";
  // A page and its left panel share one bundle list and one index read (UI-SPEC answer 3).
  const app: WebApp = post ? given : { ...given, core: sharedReads(given.core) };
  const route = bundleRoute(url.pathname);
  // One level of the tree, fetched by the shell script: a fragment, so no panel around it.
  const fragment = route?.action === "tree";
  // The edit POST from the shell script answers in a line of JSON (UI-SPEC 2.4): no page, so no panels.
  // New folder's POST answers the same way (D174).
  const json = post && (route?.action === "edit" || route?.action === "folder") && (request.headers.get("accept") ?? "").includes("application/json");
  const [user, terms] = await Promise.all([userKey(app.principal.id), app.core.terms(app.principal)]);
  const base: views.Frame = {
    version: app.version,
    email: app.principal.email,
    mcpUrl: app.mcpUrl,
    user,
    terms,
    ...(app.licence ? { licence: app.licence } : {}),
    ...(app.signOutOrigin ? { signOutOrigin: app.signOutOrigin } : {}),
    ...(app.ops ? { release: app.ops.release } : {}),
  };
  if ((request.method !== "GET" && !post) || (post && !acceptsPost(url.pathname))) {
    return page(405, "Not allowed", views.notFound(), base, new Headers({ allow: acceptsPost(url.pathname) ? "GET, POST" : "GET" }));
  }
  if (post && !app.form) return page(403, "Form not sent", views.formExpired(), base);
  let known: BundleSummary | undefined;
  let frame = base;
  try {
    const now = (app.now ?? (() => new Date()))();
    const installRole = await app.core.installRole(app.principal);
    // A POST answers with a redirect, or a page saying why not: the right panel isn't built for it.
    const [nav, aside] = fragment || json ? [null, null] : await Promise.all([panelFor(app, route, installRole, url.pathname), post ? null : asideFor(app, route, installRole, url, now)]);
    frame = { ...base, nav, aside, admin: installRole === "admin", notice: installRole === "admin" && !post ? await updateLine(app, url.pathname) : null };
    const ctx: Ctx = { app, url, frame, post, json, form: app.form ?? new URLSearchParams(), now, installRole };
    if (url.pathname === "/") return await home(ctx);
    if (url.pathname === "/search") return await search(ctx);
    if (url.pathname === "/leave") return await leave(ctx);
    if (url.pathname === "/account/connections") return await connections.route(ctx, false);
    const allow = connections.allowPath(url.pathname);
    if (allow !== null) return await connections.allowRoute(ctx, allow);
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return await admin.route(ctx);
    if (skills.isSkillsPath(url.pathname)) return await skills.route(ctx);
    if (!route) return page(404, "Not found", views.notFound(), frame);
    if (route.action) return await bundleActions.route(ctx, route.bundle, route.action, route.path, (b) => (known = b));
    if (!route.path) return await bundleView(ctx, route.bundle);
    return await pageView(ctx, route.bundle, route.path, (b) => (known = b));
  } catch (error) {
    if (!(error instanceof Refused)) {
      app.log?.({ event: "web_error", code: error instanceof Error ? error.name : "unknown" });
      return page(500, "Something went wrong", views.broken(), frame);
    }
    switch (error.code) {
      case "not_signed_in":
      case "not_a_member":
        throw error;
      case "no_access":
        return page(403, "No access", views.noAccess(), frame);
      case "read_only":
        return page(403, "Not allowed", views.notAllowed(error.message, known ? { label: `Back to ${known.name}`, href: bundleHref(known.id) } : { label: `Your ${W.many}`, href: "/" }), frame);
      case "not_found":
      case "bad_format":
        return known ? page(404, "No such page", views.noPage(known, bundleRoute(url.pathname)?.path ?? ""), frame) : page(404, "Not found", views.notFound(), frame);
      case "locked":
        return page(409, "Busy", views.message({ icon: "alert", warn: true, title: `Someone else is saving to this ${W.one} right now`, lines: ["Nothing was changed. Go back and try again in a moment."] }), frame);
      case "unavailable":
        return page(503, "Storage isn't answering", views.unavailable(post ? url.pathname : url.pathname + url.search), frame);
      default:
        app.log?.({ event: "web_refused", code: error.code });
        return page(500, "Something went wrong", views.broken(), frame);
    }
  }
}

/**
 * The left panel (UI-SPEC 2.2): every bundle the person can read, and in
 * the bundle they're in, the levels on the way to the current page. Built
 * from the same core calls as the page, so it lists only what core lets
 * them read. A panel that can't be built leaves the page without it; it
 * never stops the page or changes its answer.
 */
async function panelFor(app: WebApp, route: ReturnType<typeof bundleRoute>, installRole: InstallRole | null, pathname: string): Promise<Html | null> {
  try {
    const bundles = await app.core.listBundles(app.principal);
    const at: TreeAt | null = route && bundles.some((b) => b.id === route.bundle) ? { bundle: route.bundle, path: route.path, current: route.action === null || route.action === "edit" } : null;
    let index: Index | undefined;
    let folders: readonly string[] | undefined;
    // The page reports a refusal; the tree loads it later.
    if (at) [index, folders] = await Promise.all([indexFor(app, at.bundle).catch(() => undefined), app.core.folders(app.principal, at.bundle).catch(() => undefined)]);
    const canWrite = (b: BundleSummary) => roleTable(b.role, installRole, b.personal).write;
    return leftPanel({
      bundles,
      me: app.principal.id,
      at,
      canWrite,
      canCreateBundle: isInstallAdmin(installRole),
      ...(index !== undefined ? { index, folders: folders ?? [] } : {}),
      csrf: app.csrf,
      skills: !skills.isSkillsPath(pathname) ? null : pathname === "/skills" ? "page" : "true",
      ...(app.licence ? { markLead: app.licence.markLead, markRest: app.licence.markRest } : {}),
    });
  } catch (error) {
    // The page decides what a refusal means (a non-member's bundle page is a 403, their home page ends the session).
    if (!(error instanceof Refused)) app.log?.({ event: "web_panel_failed", code: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

const EPOCH = "1970-01-01T00:00:00Z";
const DAY_MS = 24 * 3600 * 1000;

/**
 * The right panel (UI-SPEC 2.5) for the page asked for. Built from the
 * calls the pages it stands in for make (listBundles, changes, a read of
 * memory/log.md) and the same role table. A bundle the person has no role
 * in gets the same panel as one that doesn't exist (A4). Like the left
 * panel, a panel that can't be built never changes the page's answer.
 */
async function asideFor(app: WebApp, route: ReturnType<typeof bundleRoute>, installRole: InstallRole | null, url: URL, now: Date): Promise<Html | null> {
  const empty = { bundle: null, me: app.principal.id, can: null, page: null, source: null, recent: [], log: null, origin: url.origin, now };
  try {
    const b = route ? ((await app.core.listBundles(app.principal)).find((x) => x.id === route.bundle) ?? null) : null;
    if (!route || !b) return rightPanel(empty);
    const can = roleTable(b.role, installRole, b.personal);
    const { path, action } = route;
    const onPage = isPage(path) && path !== INDEX && path !== LOG && (action === null || action === "edit" || action === "delete");
    const onSource = isRaw(path) && (action === null || action === "remove");
    const [history, recent, log] = await Promise.all([
      onPage ? app.core.changes(app.principal, { bundles: [b.id], path, since: EPOCH, limit: PAGE_HISTORY }) : null,
      app.core.changes(app.principal, recentQuery(b.id, now)),
      app.core.read(app.principal, b.id, LOG).then(
        (r) => logLines(r.content),
        () => null,
      ),
    ]);
    return rightPanel({ ...empty, bundle: b, can, page: history ? { path, changes: history.changes, more: history.more } : null, source: onSource ? path : null, recent: recent.changes, log });
  } catch (error) {
    if (!(error instanceof Refused)) app.log?.({ event: "web_aside_failed", code: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

/** A bundle's recent changes: the same query for the bundle view and the right panel, so it's made once. */
export const recentQuery = (bundle: BundleId, now: Date) => ({ bundles: [bundle], since: new Date(now.getTime() - RECENT.days * DAY_MS).toISOString(), limit: RECENT.limit });

/**
 * Core, with the bundle list, bundle indexes and logs, and each changes
 * query made once per request: the panels and the page ask for the same
 * ones. GET only, so nothing is written between the reads.
 */
function sharedReads(core: Core): Core {
  const lists = new Map<string, ReturnType<Core["listBundles"]>>();
  const indexes = new Map<string, ReturnType<Core["read"]>>();
  const changes = new Map<string, ReturnType<Core["changes"]>>();
  const once = <T>(cache: Map<string, T>, key: string, make: () => T): T => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key)!;
  };
  return {
    ...core,
    listBundles: (principal) => once(lists, principal.id, () => core.listBundles(principal)),
    read: (principal, bundle, path, options) => (path === INDEX || path === LOG ? once(indexes, `${principal.id}\n${bundle}\n${path}`, () => core.read(principal, bundle, path)) : core.read(principal, bundle, path, options)),
    changes: (principal, query) => once(changes, `${principal.id}\n${JSON.stringify(query ?? {})}`, () => core.changes(principal, query)),
  };
}

/**
 * The key the shell script keeps this person's panel state under, in this
 * browser (UI-SPEC 5): a short SHA-256 of their id, so two people on one
 * browser don't share it and the id itself isn't in storage.
 */
async function userKey(id: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`10x-wiki panel\n${id}`)));
  return [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * "A newer version is out", for install admins on the home page and the
 * admin pages (S8). Core decides who sees it. A version feed that doesn't
 * answer shows nothing: it never stops a page.
 */
async function updateLine(app: WebApp, pathname: string): Promise<Html | null> {
  if (!app.ops || !(pathname === "/" || pathname === "/admin" || pathname.startsWith("/admin/"))) return null;
  try {
    const notice = await app.core.updateNotice(app.principal, await app.ops.latestVersion(), app.ops.updateLink);
    return notice ? updateBanner(notice) : null;
  } catch {
    return null;
  }
}

/**
 * /b/<bundle>[/<path>] or /b/<bundle>/<action>[/<path>], each part decoded.
 * Null for anything malformed. Bundle files live under memory/ and raw/, so
 * the action words can't be mistaken for one.
 */
export function bundleRoute(pathname: string): { bundle: BundleId; action: bundleActions.Action | null; path: string } | null {
  if (!pathname.startsWith("/b/")) return null;
  const raw = pathname.split("/").slice(2);
  if (!raw.length || !raw[0]) return null;
  let parts: string[];
  try {
    parts = raw.map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.some((p) => p.includes("/"))) return null; // an encoded slash would move the path
  const action = bundleActions.ACTIONS.has(parts[1] ?? "") ? (parts[1] as bundleActions.Action) : null;
  return { bundle: parts[0]!, action, path: parts.slice(action ? 2 : 1).join("/") };
}

// ── Read side (S5) ────────────────────────────────────────────────────────

async function home(ctx: Ctx): Promise<Response> {
  if (ctx.post) return page(405, "Not allowed", views.notFound(), ctx.frame);
  const { app } = ctx;
  // Install admins: a reminder when nobody has downloaded everything for a week (S7). Core decides who may see it.
  const [bundles, reminder] = await Promise.all([
    app.core.listBundles(app.principal),
    ctx.installRole === "admin" ? app.core.downloadReminder(app.principal).catch(() => null) : Promise.resolve(null),
  ]);
  return page(200, `Your ${W.many}`, views.bundleList(bundles, app.principal.id, reminder ? reminderBanner(reminder, ctx.now) : null), ctx.frame);
}

async function search(ctx: Ctx): Promise<Response> {
  const { app, url } = ctx;
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const scope = url.searchParams.get("b") ?? "";
  const [bundles, hits] = await Promise.all([
    app.core.listBundles(app.principal),
    q ? app.core.search(app.principal, q, scope ? [scope] : undefined, views.SEARCH_LIMIT) : Promise.resolve(null),
  ]);
  return page(200, q ? `Search: ${q}` : "Search", views.searchView(q, scope, bundles, hits), ctx.frame);
}

async function leave(ctx: Ctx): Promise<Response> {
  const { app, url } = ctx;
  let to: URL | null = null;
  try {
    to = new URL(url.searchParams.get("to") ?? "");
  } catch {
    to = null;
  }
  // Only web and email links; no user:password@ (it can disguise the host).
  if (!to || !["http:", "https:", "mailto:"].includes(to.protocol) || to.username || to.password) return page(400, "Link can't be opened", views.badLink(), ctx.frame);
  // An email link with a query can add cc, bcc and a body the step can't show plainly (security review AI-L1).
  if (to.protocol === "mailto:" && (to.search || to.hash)) return page(400, "Link can't be opened", views.badLink(), ctx.frame);
  const bundle = url.searchParams.get("b");
  const path = url.searchParams.get("p");
  let from: { title: string; href: string } | null = null;
  if (bundle && path) {
    // Read through core, so the way back names a page only to someone who may read it.
    const read = await app.core.read(app.principal, bundle, path).catch((e: unknown) => (e instanceof Refused && !["not_signed_in", "not_a_member"].includes(e.code) ? null : Promise.reject(e)));
    if (read) from = { title: titleOf(path, read.content).title, href: bundleHref(bundle, path) };
  }
  return page(200, `You are leaving this ${W.one}`, views.leaveView(to, from, app.licence?.productName ?? "10x Wiki"), ctx.frame);
}


/** Banners after a form sent the person here (Post/Redirect/Get). Codes only: no content in URLs. */
const DONE: Record<string, views.Banner> = {
  saved: { kind: "ok", title: "Saved.", lines: ["Anyone with a role can see the change in History, and undo it."] },
  unchanged: { kind: "ok", title: "Nothing changed, so nothing was saved." },
  created: { kind: "ok", title: "Page created.", lines: ["It's in the index and search, and in History."] },
  deleted: { kind: "ok", title: "Page deleted.", lines: [`It's in the ${W.one}'s history, and Undo brings it back.`] },
  removed: { kind: "ok", title: "Source removed.", lines: ["Pages that cite it keep their link text, but the link no longer opens it. Undo in History puts it back."] },
};
const done = (ctx: Ctx) => DONE[ctx.url.searchParams.get("done") ?? ""] ?? null;

async function bundleView(ctx: Ctx, bundle: BundleId): Promise<Response> {
  if (ctx.post) return page(405, "Not allowed", views.notFound(), ctx.frame);
  const { app, now } = ctx;
  const index = await indexOf(ctx, bundle); // authorises the read first, through core
  const [b, recent] = await Promise.all([readableSummary(ctx, bundle), app.core.changes(app.principal, recentQuery(bundle, now))]);
  const items = index ? [...index].map(([path, e]) => ({ path, title: e.title, description: e.description })).sort((x, y) => x.title.localeCompare(y.title)) : null;
  const titles = new Map([...(index ?? [])].map(([p, e]) => [p, e.title]));
  return page(200, b.name, views.bundleView(b, app.principal.id, items, recent.changes, now, titles, actionsFor(ctx, b), done(ctx)), ctx.frame);
}

async function pageView(ctx: Ctx, bundle: BundleId, path: string, known: (b: BundleSummary) => void): Promise<Response> {
  if (ctx.post) return page(405, "Not allowed", views.notFound(), ctx.frame);
  const { app } = ctx;
  if (path === INDEX) return new Response(null, { status: 303, headers: { ...Object.fromEntries(securityHeaders()), location: bundleHref(bundle) } });
  // A folder's .keep (D174) isn't a page: the same answer as a page that isn't there.
  if (isFolderMarker(path)) {
    known(await readableSummary(ctx, bundle));
    throw new Refused("not_found", "No such page.");
  }
  // A person viewing the page: counted for the brief's most-read line (RAW-SEARCH.md 6.10). Core counts memory/ pages only.
  const read = app.core.read(app.principal, bundle, path, { count: true });
  // The summary is needed for the not-found page too, once core has let us in.
  const found = await read.then(
    (r) => ({ r }),
    (e: unknown) => ({ e }),
  );
  if ("e" in found) {
    if (found.e instanceof Refused && (found.e.code === "not_found" || found.e.code === "bad_format")) {
      const b = await readableSummary(ctx, bundle);
      known(b);
      // Saved before the path checks: say why it won't open, and let a bundle admin delete it (FIX-PLAN D-L).
      if (found.e.code === "bad_format" && isStuck(path)) return page(409, "Can't open this file", views.stuckView(b, path, actionsFor(ctx, b)), ctx.frame);
    }
    throw found.e;
  }
  const { content } = found.r;
  if (isRaw(path) || !(isPage(path) || path === LOG)) {
    const b = await readableSummary(ctx, bundle);
    return page(200, path.split("/").pop() ?? path, views.sourceView(b, path, content, actionsFor(ctx, b)), ctx.frame);
  }
  const b = await readableSummary(ctx, bundle);
  return renderPage(ctx, b, path, found.r, { editing: false, done: done(ctx) });
}

/** renderMarkdown's output is sanitised; this is where it becomes markup (page-view.ts does the same). */
export const trustedBody = (sanitised: string) => trusted(sanitised);

