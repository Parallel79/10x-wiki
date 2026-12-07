/**
 * Web app surface, read side (spec 7 and 7.1; S5): browse, search, page view.
 *
 * Layer rules (spec 2.1): imports core only, plus markdown-it for this
 * package (D38). It calls the same core functions the MCP tools use
 * (listBundles, read, search, changes) and decides nothing about access:
 * every refusal comes from core, on the server, per request.
 *
 * The host signs the person in and hands over the authenticated principal.
 * This file turns a GET into a page. Pages ship no script; every response
 * carries the strict headers below.
 */
import { INDEX, LOG, isPage, isRaw, parseIndex, readFrontmatter, Refused, titleOf, type BundleId, type BundleSummary, type Core, type Principal } from "@10x-wiki/core";
import { bundleHref, trusted, type Html } from "./html";
import { leaveHref, renderMarkdown } from "./markdown";
import * as views from "./views";

export { views };
export type { LicenceNotice } from "./views";
export { renderMarkdown, sanitize, linkTarget } from "./markdown";
export { html, escape, type Html } from "./html";

export interface WebApp {
  readonly core: Core;
  readonly principal: Principal;
  /** The install's version, to cache-bust the stylesheet. */
  readonly version: string;
  /** The install's MCP address, shown in the footer. */
  readonly mcpUrl: string;
  /** Name, copyright and licence links, from the brand package via the host. */
  readonly notice: views.LicenceNotice;
  readonly now?: () => Date;
  /**
   * Where the sign-out form ends up when the identity provider has its own
   * sign-out (D44): its origin, added to the CSP's form-action.
   */
  readonly signOutOrigin?: string;
  /**
   * Event codes for failures we did not expect. Never page content, paths,
   * search words, emails or tokens (spec 7.1).
   */
  readonly log?: (event: { event: string; code: string }) => void;
}

/**
 * spec 7.1. No inline script or style; scripts, connections, styles, fonts
 * and images only from this origin (images: our own icons; page images are
 * never loaded). Forms post only to us. Not framable. Never cached by a
 * shared cache, and not by the browser either: pages hold bundle content.
 */
export const CSP =
  "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

/**
 * The CSP, with one more place a form may end up: the identity provider's
 * sign-out (D44). Browsers apply form-action to the redirects after a form
 * is sent, so sign-out's redirect there needs it. Anything but a plain
 * https origin is ignored.
 */
export function csp(signOutOrigin?: string): string {
  if (!signOutOrigin || !/^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(signOutOrigin)) return CSP;
  return CSP.replace("form-action 'self'", `form-action 'self' ${signOutOrigin}`);
}

export function securityHeaders(signOutOrigin?: string): Headers {
  return new Headers({
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": csp(signOutOrigin),
    "cache-control": "no-store, private",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "strict-transport-security": "max-age=31536000",
  });
}

/** A whole page with the security headers. `headers` adds to them (cookies, Location). */
export function page(status: number, title: string, main: Html, frame: views.Frame, headers?: Headers): Response {
  const h = securityHeaders(frame.signOutOrigin);
  headers?.forEach((value, key) => (key === "set-cookie" ? undefined : h.set(key, value)));
  for (const cookie of headers?.getSetCookie?.() ?? []) h.append("set-cookie", cookie);
  return new Response(views.documentHtml(title, main, frame), { status, headers: h });
}

/** Paths this surface answers. Everything else is the host's. */
export function isWebPath(pathname: string): boolean {
  return pathname === "/" || pathname === "/search" || pathname === "/leave" || pathname === "/b" || pathname.startsWith("/b/");
}

/**
 * Serves one GET. Refusals core makes become pages. not_signed_in and
 * not_a_member are rethrown: the host ends the session and shows sign-in.
 */
export async function handleWeb(request: Request, app: WebApp): Promise<Response> {
  const url = new URL(request.url);
  const frame: views.Frame = {
    version: app.version,
    email: app.principal.email,
    mcpUrl: app.mcpUrl,
    notice: app.notice,
    ...(app.signOutOrigin ? { signOutOrigin: app.signOutOrigin } : {}),
  };
  if (request.method !== "GET") {
    const h = new Headers({ allow: "GET" });
    return page(405, "Not allowed", views.notFound(), frame, h);
  }
  let bundle: BundleSummary | undefined;
  try {
    if (url.pathname === "/") return await home(app, frame);
    if (url.pathname === "/search") return await search(app, url, frame);
    if (url.pathname === "/leave") return await leave(app, url, frame);
    const parts = bundlePath(url.pathname);
    if (!parts) return page(404, "Not found", views.notFound(), frame);
    if (!parts.path) return await bundleView(app, parts.bundle, frame);
    return await pageView(app, parts.bundle, parts.path, frame, (b) => (bundle = b));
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
      case "not_found":
      case "bad_format":
        return bundle ? page(404, "No such page", views.noPage(bundle, bundlePath(url.pathname)?.path ?? ""), frame) : page(404, "Not found", views.notFound(), frame);
      case "unavailable":
        return page(503, "Storage isn't answering", views.unavailable(url.pathname + url.search), frame);
      default:
        app.log?.({ event: "web_refused", code: error.code });
        return page(500, "Something went wrong", views.broken(), frame);
    }
  }
}

/** /b/<bundle>[/<path>], each part decoded. Null for anything malformed. */
function bundlePath(pathname: string): { bundle: BundleId; path: string } | null {
  const raw = pathname.split("/").slice(2);
  if (!raw.length || !raw[0]) return null;
  let parts: string[];
  try {
    parts = raw.map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.some((p) => p.includes("/"))) return null; // an encoded slash would move the path
  const path = parts.slice(1).join("/");
  return { bundle: parts[0]!, path };
}

async function home(app: WebApp, frame: views.Frame): Promise<Response> {
  const bundles = await app.core.listBundles(app.principal);
  return page(200, "Your bundles", views.bundleList(bundles, app.principal.id), frame);
}

async function search(app: WebApp, url: URL, frame: views.Frame): Promise<Response> {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const scope = url.searchParams.get("b") ?? "";
  const [bundles, hits] = await Promise.all([
    app.core.listBundles(app.principal),
    q ? app.core.search(app.principal, q, scope ? [scope] : undefined, views.SEARCH_LIMIT) : Promise.resolve(null),
  ]);
  return page(200, q ? `Search: ${q}` : "Search", views.searchView(q, scope, bundles, hits), { ...frame, q });
}

async function leave(app: WebApp, url: URL, frame: views.Frame): Promise<Response> {
  let to: URL | null = null;
  try {
    to = new URL(url.searchParams.get("to") ?? "");
  } catch {
    to = null;
  }
  // Only web and email links; no user:password@ (it can disguise the host).
  if (!to || !["http:", "https:", "mailto:"].includes(to.protocol) || to.username || to.password) return page(400, "Link can't be opened", views.badLink(), frame);
  const bundle = url.searchParams.get("b");
  const path = url.searchParams.get("p");
  let from: { title: string; href: string } | null = null;
  if (bundle && path) {
    // Read through core, so the way back names a page only to someone who may read it.
    const read = await app.core.read(app.principal, bundle, path).catch((e: unknown) => (e instanceof Refused && !["not_signed_in", "not_a_member"].includes(e.code) ? null : Promise.reject(e)));
    if (read) from = { title: titleOf(path, read.content).title, href: bundleHref(bundle, path) };
  }
  return page(200, "You are leaving this bundle", views.leaveView(to, from, app.notice.productName), frame);
}

/** The bundle's index as page titles, or null if it has none of ours. */
async function indexOf(app: WebApp, bundle: BundleId): Promise<Map<string, { title: string; description: string | null }> | null> {
  try {
    return parseIndex((await app.core.read(app.principal, bundle, INDEX)).content);
  } catch (error) {
    if (error instanceof Refused && error.code === "not_found") return null;
    throw error;
  }
}

async function summaryOf(app: WebApp, bundle: BundleId): Promise<BundleSummary> {
  const found = (await app.core.listBundles(app.principal)).find((b) => b.id === bundle);
  // Core already let us read it, so this does not happen; refuse the same way if it does.
  if (!found) throw new Refused("no_access", views.NO_ACCESS_TITLE);
  return found;
}

const DAY = 24 * 3600 * 1000;

async function bundleView(app: WebApp, bundle: BundleId, frame: views.Frame): Promise<Response> {
  const index = await indexOf(app, bundle); // authorises the read first, through core
  const now = (app.now ?? (() => new Date()))();
  const [b, recent] = await Promise.all([summaryOf(app, bundle), app.core.changes(app.principal, { bundles: [bundle], since: new Date(now.getTime() - 30 * DAY).toISOString(), limit: 5 })]);
  const items = index ? [...index].map(([path, e]) => ({ path, title: e.title, description: e.description })).sort((x, y) => x.title.localeCompare(y.title)) : null;
  const titles = new Map([...(index ?? [])].map(([p, e]) => [p, e.title]));
  return page(200, b.name, views.bundleView(b, app.principal.id, items, recent.changes, now, titles), frame);
}

async function pageView(app: WebApp, bundle: BundleId, path: string, frame: views.Frame, known: (b: BundleSummary) => void): Promise<Response> {
  if (path === INDEX) return new Response(null, { status: 303, headers: { ...Object.fromEntries(securityHeaders()), location: bundleHref(bundle) } });
  const read = app.core.read(app.principal, bundle, path);
  // The summary is needed for the not-found page too, once core has let us in.
  const found = await read.then(
    (r) => ({ r }),
    (e: unknown) => ({ e }),
  );
  if ("e" in found) {
    if (found.e instanceof Refused && (found.e.code === "not_found" || found.e.code === "bad_format")) known(await summaryOf(app, bundle));
    throw found.e;
  }
  const { content } = found.r;
  if (isRaw(path) || !(isPage(path) || path === LOG)) {
    const b = await summaryOf(app, bundle);
    return page(200, path.split("/").pop() ?? path, views.sourceView(b, path, content), frame);
  }
  const fm = readFrontmatter(content);
  const { title, description } = titleOf(path, content);
  const cites = fm && Array.isArray(fm.data.sources) && fm.data.sources.some((s) => typeof s === "string" && s.startsWith("memory/"));
  const [b, index] = await Promise.all([summaryOf(app, bundle), cites ? indexOf(app, bundle) : Promise.resolve(null)]);
  const titles = new Map([...(index ?? [])].map(([p, e]) => [p, e.title]));
  const body = renderMarkdown(fm ? fm.body : content, { bundle, path, title });
  return page(200, title, views.pageView(b, path, { title, description, data: fm?.data ?? null }, trustedBody(body), titles), frame);
}

/** renderMarkdown's output is sanitised; this is the one place it becomes markup. */
const trustedBody = (sanitised: string) => trusted(sanitised);

export { leaveHref };
