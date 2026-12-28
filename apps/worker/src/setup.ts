/**
 * /setup: first-run sign-in setup, and "Repair sign-in" (S8).
 *
 * Reachable before anyone can sign in, so no session guards it. What
 * guards it is proof of owning the Cloudflare account: a pasted token that
 * can see this very Worker (core's decideSetup decides). The token is used
 * for this one request: never stored, logged, put in a URL or shown back.
 *
 * Cross-site protection: the form must come from this origin (Origin or
 * Sec-Fetch-Site), and carry the random value the page set in a
 * SameSite=Strict cookie (double submit).
 */
import {
  CloudflareApi,
  CloudflareError,
  createSignIn,
  locate,
  methodLines,
  prerequisites,
  SECRET_NAMES,
  storeSecrets,
  tokenTemplateLink,
  TOKENS_PAGE,
  WORKERS_PLANS_PAGE,
  ZERO_TRUST_PAGE,
} from "@10x-wiki/adapter-cloudflare-api";
import { decideSetup, firstAdmin, Refused } from "@10x-wiki/core";
import { page, setupViews, views } from "@10x-wiki/surface-web";
import type { Env } from "./env";
import { readCookie, sameOrigin, sameToken } from "./web";

export const SETUP_COOKIE = "__Host-setup";
/** Says on GET /setup whether sign-in is set up ("done" or "needed"). Public: the setup page already shows it. */
export const SETUP_STATE_HEADER = "x-10x-wiki-setup";
const MAX_BODY = 8 * 1024;

export interface SetupOptions {
  readonly assetVersion: string;
  readonly fetch?: typeof fetch;
  readonly log?: (e: { event: string; code: string }) => void;
}

const LINKS: setupViews.SetupLinks = {
  tokenLink: tokenTemplateLink("setup"),
  tokensPage: TOKENS_PAGE,
  zeroTrustPage: ZERO_TRUST_PAGE,
  plansPage: WORKERS_PLANS_PAGE,
};

export const isConfigured = (env: Env) => SECRET_NAMES.every((k) => !!env[k]);

const random = () => {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const setupCookie = (value: string) => `${SETUP_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600`;

export async function setupPage(request: Request, env: Env, origin: string, o: SetupOptions): Promise<Response> {
  const frame = { version: o.assetVersion, help: "setUpSignIn" as const };
  const url = new URL(request.url);
  const configured = isConfigured(env);
  if (request.method === "GET") {
    const repair = url.searchParams.get("repair") === "1";
    const res = configured && !repair ? page(200, "Sign-in is set up", setupViews.setupAlreadyView(), frame) : form(frame, { repair: configured || repair });
    // For `npx 10x-wiki doctor` (D79): whether sign-in is set up, and nothing else.
    res.headers.set(SETUP_STATE_HEADER, configured ? "done" : "needed");
    return res;
  }
  if (request.method !== "POST") return page(405, "Not allowed", views.notFound(), frame, new Headers({ allow: "GET, POST" }));

  // Cross-site protection first, before the body is read.
  const cookie = readCookie(request, SETUP_COOKIE);
  if (!sameOrigin(request, origin) || !cookie) return refused(frame, o, "origin");
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return refused(frame, o, "type");
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY) return refused(frame, o, "size");
  const body = await request.text();
  if (body.length > MAX_BODY) return refused(frame, o, "size");
  const fields = new URLSearchParams(body);
  if (!sameToken(fields.get("csrf") ?? "", cookie)) return refused(frame, o, "token");

  const repair = fields.get("repair") === "1";
  const email = (fields.get("email") ?? "").trim().slice(0, 320);
  const again = (problem: string | null, need: setupViews.SetupNeed = null, status = 400) =>
    form(frame, { repair: repair || configured, email, need, problem: problem ? { kind: "warn", title: "Sign-in isn't set up yet.", lines: [problem] } : null }, status);

  try {
    const api = new CloudflareApi((fields.get("token") ?? "").trim(), o.fetch ? { fetch: o.fetch } : {});
    // The first admin is asked for only on a first setup.
    const admin = configured ? null : firstAdmin(email);
    const place = await locate(api, origin);
    decideSetup({ configured, tokenOwnsThisWorker: place !== null, repair });
    const pre = await prerequisites(api, place!.accountId);
    if (!pre.zeroTrust) return again("Zero Trust isn't turned on in this Cloudflare account yet. Turn it on (step 2), then paste the token again.", "zero_trust", 409);
    if (pre.plan === "free" && fields.get("paid") !== "1") {
      return again("This Cloudflare account seems to be on the Workers Free plan. Upgrade to Workers Paid (step 1), then paste the token again. If you already have it, tick the box below.", "workers_paid", 409);
    }
    const steps: string[] = [];
    const settings = await createSignIn(api, place!, (s) => steps.push(s));
    await storeSecrets(api, place!, settings, admin, (s) => steps.push(s));
    if (admin) steps.push(`${admin} will be the first admin`);
    o.log?.({ event: repair ? "setup_repaired" : "setup_done", code: "ok" });
    const m = settings.methods;
    const methods = admin ? null : { lines: methodLines(m), googleGuide: !m.google && (m.dropped.length > 0 || m.acceptedEvery || !m.replaced) };
    return page(200, "Sign-in is set up", setupViews.setupDoneView({ steps, methods, email: admin, tokensPage: TOKENS_PAGE, planUnknown: pre.plan === "unknown" }), frame);
  } catch (error) {
    if (error instanceof Refused) return again(error.message, null, error.code === "read_only" ? 403 : 400);
    if (error instanceof CloudflareError) {
      o.log?.({ event: "setup_failed", code: error.kind });
      return again(error.message, null, error.kind === "unavailable" ? 503 : 400);
    }
    o.log?.({ event: "setup_failed", code: error instanceof Error ? error.name : "unknown" });
    return again("Something went wrong while talking to Cloudflare. Nothing you need to undo: paste the token and try again.", null, 500);
  }
}

function form(frame: { version: string }, v: Omit<setupViews.SetupView, "csrf" | "links">, status = 200): Response {
  const csrf = random();
  const title = v.repair ? "Repair sign-in" : "Set up sign-in";
  return page(status, title, setupViews.setupView({ ...v, csrf, links: LINKS }), frame, new Headers({ "set-cookie": setupCookie(csrf) }));
}

function refused(frame: { version: string }, o: SetupOptions, code: string): Response {
  o.log?.({ event: "setup_form_refused", code });
  return page(
    403,
    "Form not sent",
    views.message({ icon: "alert", warn: true, title: "This form can't be sent", lines: ["It came from another site, or the page was open too long. Nothing was changed. Open the setup page again and retry."], actions: [{ label: "Setup page", href: "/setup", ghost: true }] }),
    frame,
  );
}
