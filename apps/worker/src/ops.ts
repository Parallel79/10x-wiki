/**
 * The host's side of running an install (S8): the doctor's checks that
 * reach Cloudflare (secrets, the sign-in provider, KV, Durable Objects, and
 * with a pasted read-only token, the Access app itself), and the newest
 * release from the installer's version feed.
 *
 * Every check has its own time limit and says what's wrong in plain words,
 * with the fix. Nothing here decides who may see them: core does
 * (Admin → Health is install admins only). Tokens are used for one check
 * and never stored, logged or shown.
 */
import {
  CloudflareApi,
  CloudflareError,
  inspectSignIn,
  locate,
  prerequisites,
  SECRET_NAMES,
  tokenTemplateLink,
  TOKENS_PAGE,
  WORKERS_PLANS_PAGE,
  type Finding,
  type InstallPlace,
  type Prerequisites,
} from "@10x-wiki/adapter-cloudflare-api";
import { durableCoordination } from "@10x-wiki/adapter-durable-objects";
import type { CheckResult, HostCheck } from "@10x-wiki/core";
import type { WebOps } from "@10x-wiki/surface-web";
import type { Env } from "./env";

export interface OpsOptions {
  /** The released version this install runs. */
  readonly release: string;
  /** Built by Cloudflare from a Git repository (Q3). */
  readonly fromGit?: boolean;
  /** Every outgoing request (Cloudflare's API, the sign-in provider, the version feed). Tests pass fakes. */
  readonly fetch?: typeof fetch;
  /** Per check. Default 8 seconds. */
  readonly timeoutMs?: number;
  readonly now?: () => number;
}

export const LATER = "If it keeps failing, Cloudflare may be having trouble: check cloudflarestatus.com, then try again later.";
const REPAIR_LINK = { label: "Repair sign-in", href: "/setup?repair=1" };
const SETUP_LINK = { label: "Set up sign-in", href: "/setup" };
const ISSUER = /^https:\/\/([a-z0-9-]+)\.cloudflareaccess\.com\/cdn-cgi\/access\/sso\/oidc\/([A-Za-z0-9]+)$/;

/** The version feed is asked at most this often; a failed ask is retried after FEED_RETRY. */
const FEED_FRESH = 6 * 3600 * 1000;
const FEED_RETRY = 10 * 60 * 1000;
export const FEED_KEY = "release:latest";
export const KV_CHECK_KEY = "doctor:check";

export function makeOps(env: Env, origin: string, o: OpsOptions): WebOps {
  const installer = installerBase(env);
  return {
    release: o.release,
    checks: () => hostChecks(env, o),
    accessChecks: (token) => accessChecks(env, origin, token, o),
    latestVersion: () => latestVersion(env, o),
    updateLink: installer ? `${installer}/update?site=${encodeURIComponent(origin)}` : null,
    fromGit: o.fromGit === true,
    checkTokenLink: tokenTemplateLink("check"),
    tokensPage: TOKENS_PAGE,
  };
}

/** The installer's origin, from the INSTALLER_URL setting the installer gives every install it deploys; null if absent or not https. */
export function installerBase(env: Pick<Env, "INSTALLER_URL">): string | null {
  try {
    const u = new URL(env.INSTALLER_URL ?? "");
    return u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1" ? u.origin : null;
  } catch {
    return null;
  }
}

// ── Time limits ────────────────────────────────────────────────────────────

function limited(id: string, title: string, run: () => Promise<CheckResult>, ms: number): HostCheck {
  return {
    id,
    title,
    run: () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<CheckResult>((resolve) => {
        timer = setTimeout(() => resolve({ status: "fail", detail: `This check got no answer within ${Math.round(ms / 1000)} seconds.`, fix: LATER }), ms);
      });
      return Promise.race([run(), late]).finally(() => timer !== undefined && clearTimeout(timer));
    },
  };
}

// ── The checks every Health page makes ────────────────────────────────────

export function hostChecks(env: Env, o: OpsOptions): HostCheck[] {
  const ms = o.timeoutMs ?? 8000;
  const f = o.fetch ?? fetch;
  return [
    limited("secrets", "Sign-in settings", async () => secrets(env), ms),
    limited("provider", "Sign-in provider (Cloudflare Access)", () => provider(env, f), ms),
    limited("kv", "Sign-in session storage (KV)", () => kv(env), ms),
    limited("durable-objects", "Save ordering (Durable Objects)", () => durableObjects(env), ms),
  ];
}

export function secrets(env: Env): CheckResult {
  const missing = SECRET_NAMES.filter((k) => !env[k]);
  if (missing.length) {
    return {
      status: "fail",
      detail: `Sign-in isn't set up: the Worker is missing ${missing.length === SECRET_NAMES.length ? "all three sign-in settings" : missing.join(" and ")}. Nobody new can sign in.`,
      fix: "Open the setup page and set up sign-in. It takes about five minutes.",
      fixLink: missing.length === SECRET_NAMES.length ? SETUP_LINK : REPAIR_LINK,
    };
  }
  const m = ISSUER.exec(env.ACCESS_ISSUER!);
  if (!m) return { status: "fail", detail: "The sign-in address (ACCESS_ISSUER) isn't a Cloudflare Access address, so sign-in can't work.", fix: "Repair sign-in: it sets all three settings again.", fixLink: REPAIR_LINK };
  if (m[2] !== env.ACCESS_CLIENT_ID) return { status: "fail", detail: "The sign-in settings don't belong together: the client ID isn't the one in the sign-in address.", fix: "Repair sign-in: it sets all three settings again.", fixLink: REPAIR_LINK };
  return { status: "ok", detail: `The three sign-in settings are in place, for the Cloudflare team “${m[1]}”.` };
}

async function provider(env: Env, f: typeof fetch): Promise<CheckResult> {
  const issuer = env.ACCESS_ISSUER;
  if (!issuer || !ISSUER.test(issuer)) return { status: "skipped", detail: "Not checked: the sign-in settings above need fixing first." };
  let res: Response;
  try {
    res = await f(`${issuer}/.well-known/openid-configuration`, { headers: { accept: "application/json" } });
  } catch {
    return { status: "fail", detail: "Cloudflare Access didn't answer, so nobody can sign in right now.", fix: LATER };
  }
  if (res.status >= 500 || res.status === 429) return { status: "fail", detail: "Cloudflare Access is having trouble answering, so sign-in may fail.", fix: LATER };
  if (!res.ok) {
    return {
      status: "fail",
      detail: "Cloudflare Access doesn't know this 10x Wiki's sign-in app any more. It may have been deleted in Zero Trust. Nobody can sign in.",
      fix: "Repair sign-in: it makes the sign-in app again. Members keep their roles.",
      fixLink: REPAIR_LINK,
    };
  }
  let doc: { issuer?: unknown; authorization_endpoint?: unknown; token_endpoint?: unknown; jwks_uri?: unknown; code_challenge_methods_supported?: unknown };
  try {
    doc = (await res.json()) as typeof doc;
  } catch {
    return { status: "fail", detail: "Cloudflare Access answered with something that isn't sign-in settings.", fix: LATER };
  }
  if (doc.issuer !== issuer || typeof doc.authorization_endpoint !== "string" || typeof doc.token_endpoint !== "string" || typeof doc.jwks_uri !== "string") {
    return { status: "fail", detail: "Cloudflare Access answered with settings for a different sign-in app.", fix: "Repair sign-in: it sets the settings again.", fixLink: REPAIR_LINK };
  }
  const methods = doc.code_challenge_methods_supported;
  if (Array.isArray(methods) && !methods.includes("S256")) {
    return { status: "fail", detail: "The sign-in app doesn't offer PKCE, which sign-in needs.", fix: "Repair sign-in: it makes the sign-in app again with PKCE on.", fixLink: REPAIR_LINK };
  }
  return { status: "ok", detail: "Cloudflare Access answers for this 10x Wiki's sign-in app." };
}

async function kv(env: Env): Promise<CheckResult> {
  const value = crypto.randomUUID();
  try {
    await env.OAUTH_KV.put(KV_CHECK_KEY, value, { expirationTtl: 60 });
    const back = await env.OAUTH_KV.get(KV_CHECK_KEY);
    await env.OAUTH_KV.delete(KV_CHECK_KEY);
    if (back !== value) return { status: "warn", detail: "KV took the test value but didn't give it back straight away. KV can take a moment to catch up.", fix: "Check again in a minute. If it stays like this, people may be asked to sign in again more often." };
    return { status: "ok", detail: "KV saved a test value and gave it back." };
  } catch {
    return { status: "fail", detail: "The KV storage for sign-in sessions didn't answer. People can't sign in, and AI apps can't connect.", fix: LATER };
  }
}

async function durableObjects(env: Env): Promise<CheckResult> {
  try {
    const answered = await durableCoordination(env.LOCKS, { leaseMs: 5000 }).withBundleLock("doctor-check", async () => true, { waitMs: 3000 });
    if (answered) return { status: "ok", detail: "The Durable Object that keeps saves in order answered." };
  } catch {
    // fall through
  }
  return { status: "fail", detail: "The Durable Objects that keep saves in order didn't answer. Saving pages will fail.", fix: LATER };
}

// ── The deeper sign-in check, with a read-only token ──────────────────────

interface Inspection {
  readonly place: InstallPlace | null;
  readonly findings: readonly Finding[];
  readonly pre: Prerequisites | null;
}

const FINDINGS: [id: string, title: string][] = [
  ["app", "Sign-in app in Cloudflare"],
  ["redirect", "Return address after sign-in"],
  ["scopes", "What sign-in asks for"],
  ["pkce", "PKCE"],
  ["secret", "Client secret required"],
  ["methods", "Login methods"],
  ["instant", "Straight to the email code"],
];

/**
 * The Access app compared with how 10x Wiki needs it (INSTALL-NOTES A3 and
 * A4), and the Workers plan. One inspection, shared by the checks; the
 * token is used for these calls only.
 */
export function accessChecks(env: Env, origin: string, token: string, o: OpsOptions): HostCheck[] {
  const ms = o.timeoutMs ?? 8000;
  let inspection: Promise<Inspection> | null = null;
  const inspect = () =>
    (inspection ??= (async () => {
      const api = new CloudflareApi(token, o.fetch ? { fetch: o.fetch } : {});
      const place = await locate(api, origin);
      if (!place) return { place, findings: [], pre: null };
      const [findings, pre] = await Promise.all([inspectSignIn(api, place, env.ACCESS_CLIENT_ID ?? ""), prerequisites(api, place.accountId)]);
      return { place, findings, pre };
    })());
  const tokenCheck = async (): Promise<CheckResult> => {
    try {
      const i = await inspect();
      if (!i.place) return { status: "fail", detail: "That token can't see this 10x Wiki in Cloudflare. It may be from another account, or a permission is missing.", fix: "Make the token again from the link below, in the account that runs this 10x Wiki." };
      return { status: "ok", detail: "The token can see this 10x Wiki's Cloudflare account." };
    } catch (error) {
      return { status: "fail", detail: tokenProblem(error), fix: "Make the token again from the link below, then paste it." };
    }
  };
  const fromFinding = (id: string) => async (): Promise<CheckResult> => {
    const i = await inspect().catch(() => null);
    if (!i?.place) return { status: "skipped", detail: "Not checked: the token didn't work." };
    const f = i.findings.find((x) => x.id === id);
    if (!f && id === "app") return { status: "ok", detail: "Cloudflare has this 10x Wiki's sign-in app." };
    if (!f) return { status: "skipped", detail: "Not checked: the sign-in app wasn't found." };
    if (f.ok) return { status: "ok", detail: f.detail };
    return { status: id === "instant" ? "warn" : "fail", detail: f.detail, fix: f.fix, fixLink: REPAIR_LINK };
  };
  const plan = async (): Promise<CheckResult> => {
    const i = await inspect().catch(() => null);
    if (!i?.pre) return { status: "skipped", detail: "Not checked: the token didn't work." };
    if (i.pre.plan === "paid") return { status: "ok", detail: "The account has Workers Paid." };
    if (i.pre.plan === "unknown") return { status: "skipped", detail: "Couldn't tell which Workers plan the account has: the token can't read billing." };
    return {
      status: "fail",
      detail: "The account seems to be on the Workers Free plan. 10x Wiki needs Workers Paid ($5 a month); on Free it stops when a daily limit is reached.",
      fix: "Upgrade to Workers Paid in Cloudflare. If you already have it, nothing needs doing.",
      fixLink: { label: "Workers plans", href: WORKERS_PLANS_PAGE },
    };
  };
  return [
    limited("access-token", "Cloudflare token", tokenCheck, ms),
    ...FINDINGS.map(([id, title]) => limited(`access-${id}`, title, fromFinding(id), ms)),
    limited("plan", "Workers plan", plan, ms),
  ];
}

/** A token problem in plain words. Never includes the token. */
export function tokenProblem(error: unknown): string {
  if (error instanceof CloudflareError) return error.message;
  return "Cloudflare didn't answer. Try again in a minute.";
}

// ── The newest release ────────────────────────────────────────────────────

/**
 * From the installer's /version.json, kept in KV for six hours so pages
 * don't wait on it; a failed ask is retried after ten minutes. Null when
 * this install has no installer address or it never answered.
 */
export async function latestVersion(env: Env, o: OpsOptions): Promise<string | null> {
  const base = installerBase(env);
  if (!base) return null;
  const now = (o.now ?? Date.now)();
  const cached = (await env.OAUTH_KV.get(FEED_KEY, "json").catch(() => null)) as { version: string | null; at: number } | null;
  if (cached && now - cached.at < FEED_FRESH) return cached.version;
  let version: string | null = null;
  try {
    const res = await Promise.race([
      (o.fetch ?? fetch)(`${base}/version.json`, { headers: { accept: "application/json" } }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("late")), 3000)),
    ]);
    const body = res.ok ? ((await res.json()) as { version?: unknown }) : null;
    if (typeof body?.version === "string" && /^\d+(\.\d+){1,3}$/.test(body.version)) version = body.version;
  } catch {
    // keep what we had
  }
  const keep = version ?? cached?.version ?? null;
  const at = version ? now : now - FEED_FRESH + FEED_RETRY;
  await env.OAUTH_KV.put(FEED_KEY, JSON.stringify({ version: keep, at }), { expirationTtl: 7 * 24 * 3600 }).catch(() => undefined);
  return keep;
}
