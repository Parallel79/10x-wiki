/**
 * The installer (S8, D62). GET / and POST /install: a fresh install with a
 * pasted token. GET and POST /update: bring an install up to this release.
 * GET /version.json: the release it carries, which installs read to know
 * when an update exists. GET /install.md: the guide for AI agents that
 * install with `npx 10x-wiki` (D79).
 *
 * It keeps nothing: no storage, no bindings. A token is used for the one
 * request it came with: never stored, logged, put in a URL or shown back.
 * Forms are refused unless they come from this origin and carry the value
 * the page set in a SameSite=Strict cookie (double submit).
 */
import {
  CloudflareApi,
  CloudflareError,
  installFresh,
  parseWorkersHost,
  tokenTemplateLink,
  TOKENS_PAGE,
  updateInstall,
  WORKERS_PLANS_PAGE,
  ZERO_TRUST_PAGE,
  type Release,
} from "@10x-wiki/adapter-cloudflare-api";
import { firstAdmin, Refused } from "@10x-wiki/core";
import { page, views, type setupViews } from "@10x-wiki/surface-web";
import * as pages from "./views";

export const FORM_COOKIE = "__Host-installer";
export const GUIDE_URL = "https://github.com/Parallel79/10x-wiki/blob/main/docs/user-guide/installing.md";
const MAX_BODY = 8 * 1024;

export interface InstallerOptions {
  readonly release: Release;
  /** Cache-busts the stylesheet address (the app's assets, served here too). */
  readonly assetVersion: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly log?: (e: { event: string; code: string }) => void;
  /** docs/guide/install-with-your-agent.md, served as /install.md for AI agents (D79). */
  readonly agentGuide?: string;
}

const links = (kind: "install"): setupViews.SetupLinks => ({
  tokenLink: tokenTemplateLink(kind),
  tokensPage: TOKENS_PAGE,
  zeroTrustPage: ZERO_TRUST_PAGE,
  plansPage: WORKERS_PLANS_PAGE,
  guide: GUIDE_URL,
});

export function createInstaller(o: InstallerOptions) {
  const frame = { version: o.assetVersion };
  const log = o.log ?? (() => {});
  return {
    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";
      if (path === "/version.json" && request.method === "GET") {
        return new Response(JSON.stringify({ version: o.release.version }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" } });
      }
      if (path === "/install.md" && request.method === "GET" && o.agentGuide) {
        return new Response(o.agentGuide, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" } });
      }
      if (path === "/" && request.method === "GET") return start(null);
      if (path === "/update" && request.method === "GET") return update(url.searchParams.get("site") ?? "", null);
      if ((path === "/install" || path === "/update") && request.method === "POST") {
        const fields = await readForm(request, url.origin);
        if (!fields) return refused();
        return path === "/install" ? install(fields, url.origin) : doUpdate(fields, url.origin);
      }
      if (path === "/install" && request.method === "GET") return start(null);
      return page(404, "Not found", views.notFound(), frame);
    },
  };

  function start(v: Partial<pages.StartView> | null, status = 200): Response {
    const csrf = random();
    return page(status, "Install 10x Wiki", pages.startView({ csrf, version: o.release.version, links: links("install"), script: "10x-wiki", email: "", ...v }), frame, cookieHeader(csrf));
  }

  function update(site: string, problem: views.Banner | null, status = 200): Response {
    const csrf = random();
    const clean = siteOf(site) ?? "";
    return page(status, "Update 10x Wiki", pages.updateView({ csrf, version: o.release.version, site: clean, links: links("install"), problem }), frame, cookieHeader(csrf));
  }

  async function install(f: URLSearchParams, origin: string): Promise<Response> {
    const script = (f.get("script") ?? "10x-wiki").trim().toLowerCase().slice(0, 63);
    const email = (f.get("email") ?? "").trim().slice(0, 320);
    const again = (problem: string | null, extra: Partial<pages.StartView> = {}, status = 400) =>
      start({ script, email, problem: problem ? { kind: "warn", title: "Nothing was installed yet.", lines: [problem] } : null, ...extra }, status);
    try {
      const admin = firstAdmin(email);
      const api = new CloudflareApi((f.get("token") ?? "").trim(), o.fetch ? { fetch: o.fetch } : {});
      const r = await installFresh(api, o.release, { script, firstAdmin: admin, installerUrl: origin, accountId: f.get("account") || null, workersPaidConfirmed: f.get("paid") === "1" }, o.now);
      switch (r.kind) {
        case "choose_account":
          return again("That token can see more than one Cloudflare account. Choose the one for 10x Wiki, then paste the token again.", { accounts: r.accounts }, 409);
        case "need":
          return r.need === "zero_trust"
            ? again("Zero Trust isn't turned on in this Cloudflare account yet. Turn it on (step 3), then paste the token again.", { need: "zero_trust" }, 409)
            : again("This Cloudflare account seems to be on the Workers Free plan. Upgrade to Workers Paid (step 2), then paste the token again. If you already have it, tick the box below.", { need: "workers_paid" }, 409);
        case "refused":
          return again(r.message);
        case "done":
          log({ event: "installed", code: "ok" });
          return page(200, "Installed", pages.installedView({ origin: r.origin, steps: r.steps, tokensPage: TOKENS_PAGE, email: admin, planUnknown: r.planUnknown }), frame);
      }
      return again(null);
    } catch (error) {
      return failed(error, (m, s) => again(m, {}, s), "install_failed");
    }
  }

  async function doUpdate(f: URLSearchParams, origin: string): Promise<Response> {
    const site = siteOf(f.get("site") ?? "");
    if (!site) return update(f.get("site") ?? "", { kind: "warn", title: "Nothing was updated.", lines: ["Type your 10x Wiki's address, the one that ends in workers.dev."] }, 400);
    try {
      const api = new CloudflareApi((f.get("token") ?? "").trim(), o.fetch ? { fetch: o.fetch } : {});
      const r = await updateInstall(api, o.release, site, origin, o.now);
      if (r.kind === "refused") return update(site, { kind: "warn", title: "Nothing was updated.", lines: [r.message] }, 403);
      log({ event: "updated", code: "ok" });
      return page(200, "Updated", pages.updatedView({ origin: r.origin, version: r.version, steps: r.steps, tokensPage: TOKENS_PAGE }), frame);
    } catch (error) {
      return failed(error, (m, s) => update(site, { kind: "warn", title: "Nothing was updated.", lines: [m] }, s), "update_failed");
    }
  }

  function failed(error: unknown, show: (message: string, status: number) => Response, event: string): Response {
    if (error instanceof Refused) return show(error.message, 400);
    if (error instanceof CloudflareError) {
      log({ event, code: error.kind });
      return show(error.message, error.kind === "unavailable" ? 503 : 400);
    }
    log({ event, code: error instanceof Error ? error.name : "unknown" });
    return show("Something went wrong while talking to Cloudflare. Paste the token and try again; anything already done is picked up where it stopped.", 500);
  }

  function refused(): Response {
    log({ event: "form_refused", code: "csrf" });
    return page(403, "Form not sent", views.message({ icon: "alert", warn: true, title: "This form can't be sent", lines: ["It came from another site, or the page was open too long. Nothing was changed. Open the page again and retry."], actions: [{ label: "Start again", href: "/", ghost: true }] }), frame);
  }
}

/** A workers.dev address as an origin, or null. */
export function siteOf(input: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
    return parseWorkersHost(u.hostname) ? `https://${u.hostname.toLowerCase()}` : null;
  } catch {
    return null;
  }
}

/** The form's fields if it came from our own page with the cookie's value, else null. */
async function readForm(request: Request, origin: string): Promise<URLSearchParams | null> {
  const from = request.headers.get("origin");
  const sameSite = from && from !== "null" ? from === origin : request.headers.get("sec-fetch-site") === "same-origin";
  const cookie = readCookie(request, FORM_COOKIE);
  if (!sameSite || !cookie) return null;
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY) return null;
  const body = await request.text();
  if (body.length > MAX_BODY) return null;
  const fields = new URLSearchParams(body);
  return sameToken(fields.get("csrf") ?? "", cookie) ? fields : null;
}

function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

function sameToken(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0 && a.length >= 20;
}

function random(): string {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const cookieHeader = (value: string) => new Headers({ "set-cookie": `${FORM_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600` });
