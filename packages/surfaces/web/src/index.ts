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
import { INDEX, LOG, isPage, isRaw, readFrontmatter, Refused, titleOf, type BundleId, type BundleSummary } from "@10x-wiki/core";
import * as admin from "./admin";
import { reminderBanner } from "./export-views";
import { updateBanner } from "./health-views";
import * as bundleActions from "./bundle-actions";
import { actionsFor, indexOf, readableSummary, type Ctx, type WebApp } from "./context";
import { bundleHref, trusted, type Html } from "./html";
import { leaveHref, renderMarkdown } from "./markdown";
import { page, securityHeaders } from "./respond";
import * as views from "./views";

export { views };
export type { WebApp, WebOps } from "./context";
export { renderMarkdown, sanitize, linkTarget } from "./markdown";
export { html, escape, type Html } from "./html";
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
    pathname === "/b" ||
    pathname.startsWith("/b/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}

/** Paths that take a POST: the forms that change something. Everything else is GET only. */
export function acceptsPost(pathname: string): boolean {
  if (pathname === "/admin/people" || pathname === "/admin/bundles/new" || pathname === "/admin/download" || pathname === "/admin/health" || acceptsUpload(pathname)) return true;
  const route = bundleRoute(pathname);
  return route !== null && route.action !== null && bundleActions.POST_ACTIONS.has(route.action);
}

/**
 * Paths whose form sends a file (multipart, larger): restoring a bundle
 * from a zip (S7). The host gives them the same origin and token checks.
 */
export function acceptsUpload(pathname: string): boolean {
  return pathname === "/admin/restore";
}

/** The largest zip a restore takes (S7). */
export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;

/**
 * Serves one request. Refusals core makes become pages. not_signed_in and
 * not_a_member are rethrown: the host ends the session and shows sign-in.
 */
export async function handleWeb(request: Request, app: WebApp): Promise<Response> {
  const url = new URL(request.url);
  const base: views.Frame = {
    version: app.version,
    email: app.principal.email,
    mcpUrl: app.mcpUrl,
    ...(app.signOutOrigin ? { signOutOrigin: app.signOutOrigin } : {}),
    ...(app.ops ? { release: app.ops.release } : {}),
  };
  const post = request.method === "POST";
  if ((request.method !== "GET" && !post) || (post && !acceptsPost(url.pathname))) {
    return page(405, "Not allowed", views.notFound(), base, new Headers({ allow: acceptsPost(url.pathname) ? "GET, POST" : "GET" }));
  }
  if (post && !app.form) return page(403, "Form not sent", views.formExpired(), base);
  let known: BundleSummary | undefined;
  let frame = base;
  try {
    const installRole = await app.core.installRole(app.principal);
    frame = { ...base, admin: installRole === "admin", notice: installRole === "admin" && !post ? await updateLine(app, url.pathname) : null };
    const ctx: Ctx = { app, url, frame, post, form: app.form ?? new URLSearchParams(), now: (app.now ?? (() => new Date()))(), installRole };
    if (url.pathname === "/") return await home(ctx);
    if (url.pathname === "/search") return await search(ctx);
    if (url.pathname === "/leave") return await leave(ctx);
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return await admin.route(ctx);
    const route = bundleRoute(url.pathname);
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
        return page(403, "Not allowed", views.notAllowed(error.message, known ? { label: `Back to ${known.name}`, href: bundleHref(known.id) } : { label: "Your bundles", href: "/" }), frame);
      case "not_found":
      case "bad_format":
        return known ? page(404, "No such page", views.noPage(known, bundleRoute(url.pathname)?.path ?? ""), frame) : page(404, "Not found", views.notFound(), frame);
      case "locked":
        return page(409, "Busy", views.message({ icon: "alert", warn: true, title: "Someone else is saving to this bundle right now", lines: ["Nothing was changed. Go back and try again in a moment."] }), frame);
      case "unavailable":
        return page(503, "Storage isn't answering", views.unavailable(post ? url.pathname : url.pathname + url.search), frame);
      default:
        app.log?.({ event: "web_refused", code: error.code });
        return page(500, "Something went wrong", views.broken(), frame);
    }
  }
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
  return page(200, "Your bundles", views.bundleList(bundles, app.principal.id, reminder ? reminderBanner(reminder, ctx.now) : null), ctx.frame);
}

async function search(ctx: Ctx): Promise<Response> {
  const { app, url } = ctx;
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const scope = url.searchParams.get("b") ?? "";
  const [bundles, hits] = await Promise.all([
    app.core.listBundles(app.principal),
    q ? app.core.search(app.principal, q, scope ? [scope] : undefined, views.SEARCH_LIMIT) : Promise.resolve(null),
  ]);
  return page(200, q ? `Search: ${q}` : "Search", views.searchView(q, scope, bundles, hits), { ...ctx.frame, q });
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
  const bundle = url.searchParams.get("b");
  const path = url.searchParams.get("p");
  let from: { title: string; href: string } | null = null;
  if (bundle && path) {
    // Read through core, so the way back names a page only to someone who may read it.
    const read = await app.core.read(app.principal, bundle, path).catch((e: unknown) => (e instanceof Refused && !["not_signed_in", "not_a_member"].includes(e.code) ? null : Promise.reject(e)));
    if (read) from = { title: titleOf(path, read.content).title, href: bundleHref(bundle, path) };
  }
  return page(200, "You are leaving this bundle", views.leaveView(to, from), ctx.frame);
}

const DAY = 24 * 3600 * 1000;

/** Banners after a form sent the person here (Post/Redirect/Get). Codes only: no content in URLs. */
const DONE: Record<string, views.Banner> = {
  saved: { kind: "ok", title: "Saved.", lines: ["Anyone with a role can see the change in History, and undo it."] },
  unchanged: { kind: "ok", title: "Nothing changed, so nothing was saved." },
  created: { kind: "ok", title: "Page created.", lines: ["It's in the index and search, and in History."] },
  deleted: { kind: "ok", title: "Page deleted.", lines: ["It's in the bundle's history, and Undo brings it back."] },
  removed: { kind: "ok", title: "Source removed.", lines: ["Pages that cite it keep their link text, but the link no longer opens it. Undo in History puts it back."] },
};
const done = (ctx: Ctx) => DONE[ctx.url.searchParams.get("done") ?? ""] ?? null;

async function bundleView(ctx: Ctx, bundle: BundleId): Promise<Response> {
  if (ctx.post) return page(405, "Not allowed", views.notFound(), ctx.frame);
  const { app, now } = ctx;
  const index = await indexOf(ctx, bundle); // authorises the read first, through core
  const [b, recent] = await Promise.all([readableSummary(ctx, bundle), app.core.changes(app.principal, { bundles: [bundle], since: new Date(now.getTime() - 30 * DAY).toISOString(), limit: 5 })]);
  const items = index ? [...index].map(([path, e]) => ({ path, title: e.title, description: e.description })).sort((x, y) => x.title.localeCompare(y.title)) : null;
  const titles = new Map([...(index ?? [])].map(([p, e]) => [p, e.title]));
  return page(200, b.name, views.bundleView(b, app.principal.id, items, recent.changes, now, titles, actionsFor(ctx, b), done(ctx)), ctx.frame);
}

async function pageView(ctx: Ctx, bundle: BundleId, path: string, known: (b: BundleSummary) => void): Promise<Response> {
  if (ctx.post) return page(405, "Not allowed", views.notFound(), ctx.frame);
  const { app } = ctx;
  if (path === INDEX) return new Response(null, { status: 303, headers: { ...Object.fromEntries(securityHeaders()), location: bundleHref(bundle) } });
  const read = app.core.read(app.principal, bundle, path);
  // The summary is needed for the not-found page too, once core has let us in.
  const found = await read.then(
    (r) => ({ r }),
    (e: unknown) => ({ e }),
  );
  if ("e" in found) {
    if (found.e instanceof Refused && (found.e.code === "not_found" || found.e.code === "bad_format")) known(await readableSummary(ctx, bundle));
    throw found.e;
  }
  const { content } = found.r;
  if (isRaw(path) || !(isPage(path) || path === LOG)) {
    const b = await readableSummary(ctx, bundle);
    return page(200, path.split("/").pop() ?? path, views.sourceView(b, path, content, actionsFor(ctx, b)), ctx.frame);
  }
  const fm = readFrontmatter(content);
  const { title, description } = titleOf(path, content);
  const cites = fm && Array.isArray(fm.data.sources) && fm.data.sources.some((s) => typeof s === "string" && s.startsWith("memory/"));
  const [b, index] = await Promise.all([readableSummary(ctx, bundle), cites ? indexOf(ctx, bundle) : Promise.resolve(null)]);
  const titles = new Map([...(index ?? [])].map(([p, e]) => [p, e.title]));
  const body = renderMarkdown(fm ? fm.body : content, { bundle, path, title });
  return page(200, title, views.pageView(b, path, { title, description, data: fm?.data ?? null }, trustedBody(body), titles, actionsFor(ctx, b), done(ctx)), ctx.frame);
}

/** renderMarkdown's output is sanitised; this is the one place it becomes markup. */
export const trustedBody = (sanitised: string) => trusted(sanitised);

