/**
 * Signing a person into the web app (S5, D39).
 *
 * The web app is a first-party client of our own OAuth server: the same
 * sign-in as an AI app (Access email code, then core admits members only),
 * the same grants in OAUTH_KV, the same revocation. Differences:
 *
 * - No consent page: the person is signing in to the install itself.
 * - The browser never sees a token in a URL. The code is exchanged here, on
 *   the server, and the tokens go into one cookie: __Host-, HttpOnly,
 *   Secure, SameSite=Lax. Tokens are stored hashed in KV, as for AI apps.
 * - The grant's props carry via: "web". /mcp refuses such a token, and the
 *   web app refuses every token that lacks it, so a stolen cookie is no use
 *   to an AI app and an AI app's token is no use in a browser.
 *
 * Every request unwraps the access token, refreshes it when it has expired
 * (the refresh re-checks membership through core), then core.authenticate()
 * checks membership against the member registry. Removal from the install
 * ends the session at the next request.
 */
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { brand } from "@10x-wiki/brand";
import type { Core, Principal } from "@10x-wiki/core";
import type { Identity } from "@10x-wiki/interfaces";
import type { Env } from "./env";

export const SESSION_COOKIE = "__Host-wiki";
export const SIGNIN_COOKIE = "__Host-wiki-signin";
export const WEB_REDIRECT = "/sign-in/done";
/** Holds the state of a sign-out under way at the identity provider (PAR-105). */
export const SIGNOUT_COOKIE = "__Host-wiki-signout";
/** A grant ends 30 days after sign-in (docs/IDENTITY.md); the cookie with it. */
const SESSION_SECONDS = 30 * 24 * 3600;
const SIGNIN_SECONDS = 600;

export interface WebSession {
  readonly props: Record<string, unknown>;
  /** The grant behind it, to end it when core refuses the session. */
  readonly grant: { readonly id: string; readonly userId: string };
  /** Set when the tokens were refreshed: send it with the response. */
  readonly setCookie: string | null;
}

interface Tokens {
  a: string;
  r: string;
  c: string;
}

/** Calls our own token endpoint in-process. */
export type TokenEndpoint = (body: URLSearchParams) => Promise<Response>;

// ── Cookies ───────────────────────────────────────────────────────────────

const b64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

function readJson<T>(request: Request, name: string): T | null {
  const raw = readCookie(request, name);
  if (!raw) return null;
  try {
    return JSON.parse(unb64(raw)) as T;
  } catch {
    return null;
  }
}

const cookie = (name: string, value: string, maxAge: number) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
export const clearCookie = (name: string) => cookie(name, "", 0);
const sessionCookie = (t: Tokens) => cookie(SESSION_COOKIE, b64(JSON.stringify(t)), SESSION_SECONDS);

/** Where to go after sign-in: a path on this site only. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || /[\u0000-\u001f]/.test(next)) return "/";
  return next;
}

const random = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
export function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function s256(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

// ── The web app's OAuth client ────────────────────────────────────────────

/** The web app's public client on this origin, created on first use. Not a secret: it is public. */
async function webClient(env: Env, origin: string): Promise<string> {
  const key = `web-client:${origin}`;
  const known = await env.OAUTH_KV.get(key);
  if (known && (await env.OAUTH_PROVIDER.lookupClient(known))) return known;
  // Two first sign-ins at once may each create one; both work, and the last stored is used.
  const client = await env.OAUTH_PROVIDER.createClient({
    clientName: `${brand.productName} web app`,
    redirectUris: [`${origin}${WEB_REDIRECT}`],
    tokenEndpointAuthMethod: "none",
    grantTypes: ["authorization_code", "refresh_token"],
    responseTypes: ["code"],
  });
  await env.OAUTH_KV.put(key, client.clientId);
  return client.clientId;
}

// ── Sign-in ───────────────────────────────────────────────────────────────

/**
 * GET /sign-in/start: an authorization request from the web client to our
 * own server, approved on the spot (first party), then off to the identity
 * provider like any other sign-in.
 */
export async function startWebSignIn(request: Request, env: Env, origin: string, resource: string, scope: string, identity: Identity, callback: string): Promise<Response> {
  const oauth: OAuthHelpers = env.OAUTH_PROVIDER;
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  const clientId = await webClient(env, origin);
  const state = random();
  const verifier = random();
  const authorize = new URL(`${origin}/authorize`);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: `${origin}${WEB_REDIRECT}`,
    scope,
    state,
    code_challenge: await s256(verifier),
    code_challenge_method: "S256",
    resource,
  }).toString();
  const authRequest = await oauth.parseAuthRequest(new Request(authorize));
  const upstreamVerifier = random();
  const { state: upstreamState, headers } = await oauth.beginUpstream(authRequest, { data: { verifier: upstreamVerifier, web: true } });
  headers.append("Set-Cookie", cookie(SIGNIN_COOKIE, b64(JSON.stringify({ s: state, v: verifier, c: clientId, n: next })), SIGNIN_SECONDS));
  headers.set("Location", identity.signInUrl({ redirectUri: callback, state: upstreamState, codeChallenge: await s256(upstreamVerifier) }));
  return new Response(null, { status: 302, headers });
}

/**
 * The props a web grant carries: the principal, marked as a web session,
 * and the session's form token (S6). Every form that changes something
 * carries the token, and every POST must match it. Props are encrypted at
 * rest and never reach the browser except as that hidden form field.
 */
/** A web session's props: core's session record (F12), marked as the web app's, with its form token. */
export const webProps = (record: Record<string, unknown>) => ({ ...record, via: "web" as const, csrf: random() });

/** The session's form token, or null for a web session from before S6 (it must sign in again). */
export const formToken = (props: Record<string, unknown>): string | null => (typeof props.csrf === "string" && props.csrf.length >= 32 ? props.csrf : null);

/** Compares two tokens in time that doesn't depend on where they differ. */
export function sameToken(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** The most a form may send: a page's text (at most 1 MB as JSON) and its fields. */
export const MAX_FORM_BYTES = 4 * 1024 * 1024;

/**
 * Reads a POST from our own pages, or says why not. Checked here, before
 * the surface sees it (spec 7.1): the Origin names this site, the body is a
 * normal form within the size limit, and its token matches the session's.
 */
export async function readForm(request: Request, origin: string, token: string): Promise<{ form: URLSearchParams } | { refused: "origin" | "type" | "size" | "token" }> {
  if (!sameOrigin(request, origin)) return { refused: "origin" };
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return { refused: "type" };
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_FORM_BYTES) return { refused: "size" };
  const body = await request.text();
  if (body.length > MAX_FORM_BYTES) return { refused: "size" };
  const form = new URLSearchParams(body);
  if (!sameToken(form.get("csrf") ?? "", token)) return { refused: "token" };
  return { form };
}
/**
 * Reads a file upload from our own pages (restore, S7): the same checks as
 * readForm (Origin, then the form token), for a multipart form of at most
 * `max` bytes. The body is read with a running count, so an upload that
 * lies about its size, or sends none, is cut off at the limit. Returns the
 * fields and the one file, named `fileField`.
 */
export async function readUpload(
  request: Request,
  origin: string,
  token: string,
  max: number,
  fileField: string,
): Promise<{ form: URLSearchParams; file: Uint8Array | null } | { refused: "origin" | "type" | "size" | "token" }> {
  if (!sameOrigin(request, origin)) return { refused: "origin" };
  const type = request.headers.get("content-type") ?? "";
  const boundary = /^multipart\/form-data;.*\bboundary=(?:"([^"]{1,70})"|([^\s;]{1,70}))/i.exec(type);
  if (!boundary) return { refused: "type" };
  if (Number(request.headers.get("content-length") ?? "0") > max) return { refused: "size" };
  const body = await readCapped(request, max);
  if (!body) return { refused: "size" };
  const parts = parseMultipart(body, boundary[1] ?? boundary[2]!);
  if (!parts) return { refused: "type" };
  const form = new URLSearchParams();
  let file: Uint8Array | null = null;
  for (const p of parts) {
    if (p.filename !== null) {
      if (p.name === fileField && file === null) {
        file = p.body;
        form.set(`${fileField}_name`, p.filename.slice(0, 200));
      }
    } else if (p.name !== `${fileField}_name`) form.append(p.name, new TextDecoder().decode(p.body));
  }
  if (!sameToken(form.get("csrf") ?? "", token)) return { refused: "token" };
  return { form, file };
}

/** The whole body, or null if it is longer than `max`. */
async function readCapped(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

interface Part {
  readonly name: string;
  readonly filename: string | null;
  /** A view into the body, not a copy. */
  readonly body: Uint8Array;
}

/** A multipart/form-data body (RFC 7578), or null if it isn't one. At most 20 parts. */
export function parseMultipart(body: Uint8Array, boundary: string): Part[] | null {
  const enc = new TextEncoder();
  const delimiter = enc.encode(`--${boundary}`);
  const parts: Part[] = [];
  let at = indexOf(body, delimiter, 0);
  if (at < 0) return null;
  for (let n = 0; n < 21; n++) {
    at += delimiter.length;
    if (body[at] === 0x2d && body[at + 1] === 0x2d) return parts; // "--": the end
    if (body[at] !== 0x0d || body[at + 1] !== 0x0a) return null;
    at += 2;
    const headersEnd = indexOf(body, enc.encode("\r\n\r\n"), at);
    if (headersEnd < 0 || headersEnd - at > 8192) return null;
    const headers = new TextDecoder().decode(body.subarray(at, headersEnd));
    const next = indexOf(body, enc.encode(`\r\n--${boundary}`), headersEnd + 4);
    if (next < 0) return null;
    const disposition = /^content-disposition:\s*form-data(.*)$/im.exec(headers)?.[1] ?? null;
    if (disposition === null) return null;
    const name = /;\s*name="([^"]*)"/i.exec(disposition)?.[1];
    const filename = /;\s*filename="([^"]*)"/i.exec(disposition)?.[1] ?? null;
    if (name === undefined) return null;
    parts.push({ name, filename, body: body.subarray(headersEnd + 4, next) });
    at = next + 2;
  }
  return null;
}

function indexOf(haystack: Uint8Array, needle: Uint8Array, from: number): number {
  const first = needle[0]!;
  outer: for (let i = haystack.indexOf(first, from); i >= 0 && i <= haystack.length - needle.length; i = haystack.indexOf(first, i + 1)) {
    for (let j = 1; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

export const isWebProps = (props: unknown) => (props as { via?: unknown } | null)?.via === "web";

/**
 * GET /sign-in/done: the code our server issued to the web client. Checked
 * against the sign-in cookie (same browser, same attempt), then exchanged
 * for tokens here. Returns null if this browser did not start the sign-in.
 */
export async function finishWebSignIn(request: Request, origin: string, token: TokenEndpoint): Promise<{ next: string; headers: Headers } | null> {
  const url = new URL(request.url);
  const started = readJson<{ s: string; v: string; c: string; n: string }>(request, SIGNIN_COOKIE);
  const code = url.searchParams.get("code");
  if (!started || !code || url.searchParams.get("state") !== started.s) return null;
  const res = await token(new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: `${origin}${WEB_REDIRECT}`, client_id: started.c, code_verifier: started.v }));
  if (!res.ok) return null;
  const t = (await res.json()) as { access_token: string; refresh_token?: string };
  const headers = new Headers();
  headers.append("Set-Cookie", clearCookie(SIGNIN_COOKIE));
  headers.append("Set-Cookie", sessionCookie({ a: t.access_token, r: t.refresh_token ?? "", c: started.c }));
  return { next: safeNext(started.n), headers };
}

// ── Each request ──────────────────────────────────────────────────────────

/** The session behind this request's cookie, refreshed if needed, or null. */
export async function webSession(request: Request, env: Env, token: TokenEndpoint): Promise<WebSession | null> {
  const t = readJson<Tokens>(request, SESSION_COOKIE);
  if (!t?.a) return null;
  let summary = await env.OAUTH_PROVIDER.unwrapToken(t.a).catch(() => null);
  let setCookie: string | null = null;
  if (!summary && t.r && t.c) {
    // Expired (one hour): refresh. Our token callback re-checks membership
    // through core and revokes the grant of someone no longer a member.
    const res = await token(new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.r, client_id: t.c }));
    if (res.ok) {
      const fresh = (await res.json()) as { access_token: string; refresh_token?: string };
      const next = { a: fresh.access_token, r: fresh.refresh_token ?? t.r, c: t.c };
      setCookie = sessionCookie(next);
      summary = await env.OAUTH_PROVIDER.unwrapToken(fresh.access_token).catch(() => null);
    }
  }
  const props = summary?.grant.props as Record<string, unknown> | undefined;
  if (!props || !isWebProps(props)) return null;
  return { props, setCookie, grant: { id: summary!.grantId, userId: summary!.userId } };
}

/** POST /sign-out: revoke this browser's grant and forget the cookie. */
export async function signOut(request: Request, env: Env, token: TokenEndpoint): Promise<void> {
  const session = await webSessionGrant(request, env, token);
  if (session) await env.OAUTH_PROVIDER.revokeGrant(session.grantId, session.userId);
}

/** Where someone goes once the provider remembers nobody: our signed-out page, or a fresh sign-in ("Sign in with another email"). */
export type AfterSignOut = "signed-out" | "sign-in";

/**
 * Signing out of the identity provider too (PAR-105): its sign-out address,
 * and the cookie that lets /callback know the answer when it comes back.
 * Null when the provider has no sign-out of its own. The code challenge is
 * for a verifier nobody keeps, so a code that came back could never be used.
 */
export async function startProviderSignOut(identity: Identity, callback: string, then: AfterSignOut): Promise<{ url: string; cookie: string } | null> {
  if (!identity.signOutUrl) return null;
  const state = random();
  const url = identity.signOutUrl({ redirectUri: callback, state, codeChallenge: await s256(random()) });
  return { url, cookie: cookie(SIGNOUT_COOKIE, b64(JSON.stringify({ s: state, t: then })), SIGNIN_SECONDS) };
}

/** At /callback: the sign-out this browser started, if this is its answer. Null for a sign-in, which the OAuth library then checks as always. */
export function providerSignOutReturn(request: Request): AfterSignOut | null {
  const started = readJson<{ s: unknown; t: unknown }>(request, SIGNOUT_COOKIE);
  const state = new URL(request.url).searchParams.get("state");
  if (typeof started?.s !== "string" || !started.s || !state || !sameToken(state, started.s)) return null;
  return started.t === "sign-in" ? "sign-in" : "signed-out";
}

async function webSessionGrant(request: Request, env: Env, token: TokenEndpoint): Promise<{ grantId: string; userId: string } | null> {
  const t = readJson<Tokens>(request, SESSION_COOKIE);
  if (!t?.a) return null;
  let summary = await env.OAUTH_PROVIDER.unwrapToken(t.a).catch(() => null);
  if (!summary && t.r && t.c) {
    const res = await token(new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.r, client_id: t.c }));
    if (res.ok) summary = await env.OAUTH_PROVIDER.unwrapToken(((await res.json()) as { access_token: string }).access_token).catch(() => null);
  }
  if (!summary || !isWebProps(summary.grant.props)) return null;
  return { grantId: summary.grantId, userId: summary.userId };
}

/**
 * A POST from our own pages: the Origin header names us (SameSite=Lax already
 * keeps cross-site cookies off). Our pages send Referrer-Policy: no-referrer,
 * and under it browsers send "Origin: null" on a form post, even to the same
 * origin (Fetch standard, "serializing a request origin"). So "null", like a
 * missing Origin, passes only with Sec-Fetch-Site: same-origin, which a
 * cross-site page (a sandboxed frame included) can't send.
 */
export function sameOrigin(request: Request, origin: string): boolean {
  const from = request.headers.get("origin");
  if (from && from !== "null") return from === origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

export type { Core };
