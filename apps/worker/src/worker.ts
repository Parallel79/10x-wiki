/**
 * The install's OAuth server (spec 5) and MCP endpoint.
 *
 * - @cloudflare/workers-oauth-provider issues and checks our tokens; they live
 *   hashed in OAUTH_KV (see docs/IDENTITY.md).
 * - /authorize shows consent, then hands the browser to the identity provider.
 * - /callback proves the email, asks core whether this person is a member,
 *   and only then completes the authorization.
 * - Every /mcp request and every refresh re-checks membership through core,
 *   against the member registry (a Durable Object), never KV.
 * - Everything else is the web app (S5): /sign-in signs a person in through
 *   the same server (see web.ts), and the pages come from the web surface.
 */
import {
  AuthorizationError,
  CimdFetchError,
  OAuthError,
  OAuthProvider,
  authorizationErrorRedirect,
} from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { IdentityError, type Identity, type Principal } from "@10x-wiki/interfaces";
import { createCore, Refused, type Core } from "@10x-wiki/core";
import { brand, licenceNotice, sourceUrl } from "@10x-wiki/brand";
import { createMcpServer } from "@10x-wiki/surface-mcp";
import { makeOps } from "./ops";
import { setupPage } from "./setup";
import { acceptsPost, acceptsUpload, handleWeb, isWebPath, MAX_UPLOAD_BYTES, page as webPage, securityHeaders, views } from "@10x-wiki/surface-web";
import type { Env } from "./env";
import { registryAudit, registrySettings, registryPermissions } from "@10x-wiki/adapter-member-registry";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { consentPage, page, refusalPage } from "./pages";
import { endAllSessions, sessionUserId } from "./sessions";
import {
  clearCookie,
  finishWebSignIn,
  formToken,
  isWebProps,
  readCookie,
  readForm,
  readUpload,
  safeNext,
  sameOrigin,
  SESSION_COOKIE,
  signOut,
  startWebSignIn,
  webProps,
  webSession,
  type TokenEndpoint,
} from "./web";

export const MCP_ROUTE = "/mcp";
export const SCOPE = "wiki";
const CALLBACK_ROUTE = "/callback";

export class NotConfigured extends Error {}

/** What web pages put in their stylesheet and script addresses. */
const webVersion = (options: HostOptions) => options.assetVersion ?? options.version;

export interface HostOptions {
  version: string;
  /** `git rev-parse HEAD^{tree}` for this build. The source offer is computed from it. */
  tree: string;
  /** Builds the identity provider for this request. Throws NotConfigured if settings are missing. */
  identity(env: Env, endSessions: (principal: Principal) => Promise<number>): Identity;
  /** Seconds. Default one hour. */
  accessTokenTTL?: number;
  /** A hash of the stylesheet and scripts, for their addresses (?v=). Defaults to version. */
  assetVersion?: string;
  /** Outgoing requests made for setup and Admin → Health (S8). Tests pass a fake Cloudflare. */
  fetch?: typeof fetch;
}

/** AGPL §13 source offer for this build. SOURCE_URL points a modified build at its own tree. */
function offer(env: Env, options: HostOptions): views.LicenceNotice {
  return licenceNotice(options.version, options.tree, env.SOURCE_URL);
}

function pageFrame(env: Env, options: HostOptions, extra: Partial<views.Frame> = {}): views.Frame & { licence: views.LicenceNotice } {
  return { version: webVersion(options), ...extra, licence: offer(env, options) };
}

/** `/source` redirects at the source. `/.well-known/10xwiki-source` returns it as JSON. */
function sourceResponse(request: Request, env: Env, options: HostOptions): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== "/source" && url.pathname !== "/.well-known/10xwiki-source") return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const source = sourceUrl(options.version, options.tree, env.SOURCE_URL);
  if (url.pathname === "/source") return Response.redirect(source, 302);
  const body = JSON.stringify({ name: brand.editionName, version: options.version, tree: options.tree, source });
  return new Response(request.method === "HEAD" ? null : body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export function createWorker(options: HostOptions): ExportedHandler<Env> {
  // One provider per origin: the token audience is this origin's /mcp, so a
  // token issued on one hostname is never accepted on another.
  const providers = new Map<string, OAuthProvider<Env>>();
  return {
    fetch(request, env, ctx) {
      const url = new URL(request.url);
      const offered = sourceResponse(request, env, options);
      if (offered) return offered;
      const origin = url.origin;
      let provider = providers.get(origin);
      if (!provider) {
        provider = buildProvider(origin, options);
        providers.set(origin, provider);
      }
      return provider.fetch(request, env, ctx);
    },
  };
}

export function services(env: Env, options: HostOptions): { core: Core; identity: Identity } {
  const identity = options.identity(env, (principal) => endAllSessions(env.OAUTH_PROVIDER, principal));
  const core = createCore({
    version: options.version,
    identity,
    permissions: registryPermissions(env.MEMBERS, env.INSTALL_ADMINS),
    storage: new ArtifactsStorage({ artifacts: env.ARTIFACTS, changes: env.CHANGES }),
    search: durableSearch(env.SEARCH),
    coordination: durableCoordination(env.LOCKS),
    audit: registryAudit(env.MEMBERS),
    settings: registrySettings(env.MEMBERS),
  });
  return { core, identity };
}

function buildProvider(origin: string, options: HostOptions): OAuthProvider<Env> {
  const resource = `${origin}${MCP_ROUTE}`;
  const provider: OAuthProvider<Env> = new OAuthProvider<Env>({
    apiRoute: MCP_ROUTE,
    apiHandler: { fetch: (request, env, ctx) => mcp(request, env, ctx, resource, options) },
    defaultHandler: {
      fetch: (request, env, ctx) => {
        // The web app's code exchange and refresh: our own token endpoint, in-process.
        const token: TokenEndpoint = (body) =>
          provider.fetch(new Request(`${origin}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }), env, ctx);
        return authorizationPages(request, env, origin, options, token);
      },
    },
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register", // ChatGPT and older clients
    clientIdMetadataDocumentEnabled: true, // Claude and newer clients
    scopesSupported: [SCOPE, "offline_access"],
    requiredScopes: [SCOPE],
    resourceMetadata: { resource, authorization_servers: [origin] },
    accessTokenTTL: options.accessTokenTTL ?? 3600,
    // Refresh: someone removed from the install cannot renew. Throwing
    // invalid_grant makes the library revoke this grant with its tokens.
    tokenExchangeCallback: async ({ grantType, props, env }) => {
      if (grantType !== "refresh_token") return;
      try {
        await services(env, options).core.resume(props);
      } catch (error) {
        if (error instanceof Refused) throw new OAuthError("invalid_grant", { description: error.message });
        if (error instanceof NotConfigured) {
          throw new OAuthError("temporarily_unavailable", { description: "Sign-in is not set up.", statusCode: 503 });
        }
        throw error;
      }
    },
    // Log the failed check only: never tokens, never request content (spec 7.1).
    onError: ({ code, internal }) => {
      console.warn(JSON.stringify({ event: "oauth_error", code, reason: internal?.reason }));
    },
  });
  return provider;
}

async function mcp(
  request: Request,
  env: Env,
  ctx: ExecutionContext & { props?: unknown },
  resource: string,
  options: HostOptions,
): Promise<Response> {
  let core: Core;
  let principal: Principal;
  try {
    core = services(env, options).core;
    // A web app session is for the browser only (D39).
    if (isWebProps(ctx.props)) throw new Refused("not_signed_in", "This token is the web app's. Connect your AI app to sign in.");
    principal = await core.authenticate(ctx.props);
  } catch (error) {
    if (error instanceof NotConfigured) return new Response("Sign-in is not set up for this install.", { status: 503 });
    if (!(error instanceof Refused)) throw error;
    // 401 sends the client back through sign-in, where a non-member is refused.
    const metadata = new URL(resource);
    metadata.pathname = `/.well-known/oauth-protected-resource${metadata.pathname}`;
    return new Response(JSON.stringify({ error: "invalid_token", error_description: error.message }), {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": `Bearer error="invalid_token", error_description="${error.message.replace(/"/g, "'")}", resource_metadata="${metadata}", scope="${SCOPE}"`,
      },
    });
  }
  const handler = createMcpHandler(() => createMcpServer({
    version: options.version,
    title: brand.editionName,
    productName: brand.productName,
    sourceUrl: sourceUrl(options.version, options.tree, env.SOURCE_URL),
    core,
    principal,
  }), {
    route: MCP_ROUTE,
  });
  return handler(request, env, ctx);
}

async function authorizationPages(request: Request, env: Env, origin: string, options: HostOptions, token: TokenEndpoint): Promise<Response> {
  const { pathname } = new URL(request.url);
  const signedOutFrame = pageFrame(env, options);
  try {
    if (pathname === "/about" && request.method === "GET") return webPage(200, "About", views.aboutView(), signedOutFrame);
    if (pathname === "/setup") return await setupPage(request, env, origin, { assetVersion: webVersion(options), ...(options.fetch ? { fetch: options.fetch } : {}), log: (e) => console.warn(JSON.stringify(e)) });
    if (pathname === "/authorize" && request.method === "GET") return await showConsent(request, env, origin, options);
    if (pathname === "/authorize" && request.method === "POST") return await afterConsent(request, env, origin, options);
    if (pathname === CALLBACK_ROUTE && request.method === "GET") return await callback(request, env, origin, options);
    if (pathname === "/sign-in" && request.method === "GET") return await signInPage(request, env, options, token);
    if (pathname === "/sign-in/start" && request.method === "GET") {
      return await startWebSignIn(request, env, origin, `${origin}${MCP_ROUTE}`, SCOPE, services(env, options).identity, `${origin}${CALLBACK_ROUTE}`);
    }
    if (pathname === "/sign-in/done" && request.method === "GET") {
      const done = await finishWebSignIn(request, origin, token);
      if (!done) return webPage(400, "Sign-in didn't work", views.signInFailed("This sign-in link no longer works. Start again.", "/sign-in"), signedOutFrame);
      return redirect(done.next, done.headers);
    }
    if (pathname === "/sign-out" && request.method === "POST") {
      if (!sameOrigin(request, origin)) return webPage(403, "Not allowed", views.notFound(), signedOutFrame);
      await signOut(request, env, token);
      // D44: then out of the identity provider too, so the next sign-in asks for the code again.
      return redirect(providerSignOut(env, options, `${origin}/signed-out`) ?? "/signed-out", new Headers({ "set-cookie": clearCookie(SESSION_COOKIE) }));
    }
    // UI-SPEC 5: the signed-out page has shell.js forget the panel state kept in this browser.
    if (pathname === "/signed-out" && request.method === "GET") return webPage(200, "Signed out", views.signedOut("/sign-in", signedOutFrame.licence), { ...signedOutFrame, clearState: true });
    if (isWebPath(pathname)) return await webApp(request, env, origin, options, token);
    return webPage(404, "Not found", views.notFound(), signedOutFrame);
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError) {
      return refusalPage("This sign-in link no longer works", `${error.description} Start connecting again from your app.`, undefined, undefined, signedOutFrame.licence);
    }
    if (error instanceof CimdFetchError) return refusalPage("This app could not be verified", "Try again later.", undefined, undefined, signedOutFrame.licence);
    if (error instanceof NotConfigured) {
      if (pathname.startsWith("/authorize") || pathname === CALLBACK_ROUTE) return page(503, "Not set up yet", `<h1>Sign-in is not set up yet</h1><p>${error.message}</p>`, undefined, undefined, signedOutFrame.licence);
      return webPage(503, "Not set up yet", views.signInUnavailable(), signedOutFrame);
    }
    throw error;
  }
}

/**
 * D44: the identity provider's own sign-out, coming back to `returnTo`, or
 * null when it has none (or sign-in isn't set up). Used by sign-out and by
 * "Sign in with another email", so neither reuses the provider's remembered sign-in.
 */
function providerSignOut(env: Env, options: HostOptions, returnTo: string): string | null {
  try {
    return services(env, options).identity.signOutUrl?.(returnTo) ?? null;
  } catch (error) {
    if (error instanceof NotConfigured) return null;
    throw error;
  }
}

/** "Sign in with another email": out of the provider first, then a fresh sign-in. */
const anotherEmail = (env: Env, options: HostOptions, origin: string) => providerSignOut(env, options, `${origin}/sign-in/start`) ?? "/sign-in/start";

/** A redirect with the web app's security headers. */
function redirect(location: string, headers?: Headers): Response {
  const h = securityHeaders();
  h.delete("content-type");
  headers?.forEach((value, key) => (key === "set-cookie" ? undefined : h.set(key, value)));
  for (const c of headers?.getSetCookie() ?? []) h.append("set-cookie", c);
  h.set("location", location);
  return new Response(null, { status: 303, headers: h });
}

// GET /sign-in: the sign-in page, or straight on if already signed in.
async function signInPage(request: Request, env: Env, options: HostOptions, token: TokenEndpoint): Promise<Response> {
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  if (await webSession(request, env, token)) return redirect(next);
  const start = next === "/" ? "/sign-in/start" : `/sign-in/start?next=${encodeURIComponent(next)}`;
  const frame = pageFrame(env, options);
  return webPage(200, "Sign in", views.signIn(start, frame.licence), frame);
}

/**
 * The web app's pages. Signed in or sent to sign in; then core decides
 * everything the surface shows (spec 7.1: every request authorised on the
 * server). Logs carry event codes only, never content or tokens.
 */
async function webApp(request: Request, env: Env, origin: string, options: HostOptions, token: TokenEndpoint): Promise<Response> {
  const url = new URL(request.url);
  const toSignIn = () => {
    const next = url.pathname + url.search;
    const headers = new Headers();
    if (readCookie(request, SESSION_COOKIE)) headers.append("set-cookie", clearCookie(SESSION_COOKIE));
    return redirect(next === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`, headers);
  };
  const session = await webSession(request, env, token);
  if (!session) return toSignIn();
  const csrf = formToken(session.props);
  if (!csrf) {
    // A web session from before forms had tokens (S6): end it and sign in again, once.
    await signOut(request, env, token);
    return toSignIn();
  }
  let form: URLSearchParams | undefined;
  let upload: Uint8Array | null = null;
  if (request.method === "POST" && acceptsPost(url.pathname)) {
    const read = acceptsUpload(url.pathname) ? await readUpload(request, origin, csrf, MAX_UPLOAD_BYTES, "zip") : await readForm(request, origin, csrf);
    if ("refused" in read) {
      console.warn(JSON.stringify({ event: "web_form_refused", code: read.refused }));
      if (read.refused === "size" && acceptsUpload(url.pathname)) {
        const mb = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));
        return webPage(413, "Zip too large", views.message({ icon: "alert", warn: true, title: `That zip is larger than ${mb} MB`, lines: ["Nothing was restored. A restore takes a zip of up to " + mb + " MB. Make a zip of just the one folder you want, under bundles/, and manifest.json, and restore that."], actions: [{ label: "Back to Restore", href: "/admin/restore", ghost: true }] }), pageFrame(env, options, { email: String(session.props.email ?? "") }));
      }
      return webPage(read.refused === "size" ? 413 : 403, "Form not sent", views.formExpired(), pageFrame(env, options, { email: String(session.props.email ?? "") }));
    }
    form = read.form;
    if ("file" in read) upload = read.file as Uint8Array | null;
  }
  const { core } = services(env, options);
  const signOutTo = providerSignOut(env, options, `${origin}/signed-out`);
  const notMember = (email: string) =>
    webPage(403, "Not a member", views.notMember(email, anotherEmail(env, options, origin), offer(env, options)), pageFrame(env, options), new Headers({ "set-cookie": clearCookie(SESSION_COOKIE) }));
  try {
    const principal = await core.authenticate(session.props);
    const res = await handleWeb(request, {
      core,
      principal,
      csrf,
      ...(form ? { form } : {}),
      ...(upload ? { upload } : {}),
      version: webVersion(options),
      mcpUrl: `${origin}${MCP_ROUTE}`,
      licence: offer(env, options),
      ...(signOutTo ? { signOutOrigin: new URL(signOutTo).origin } : {}),
      log: (e) => console.warn(JSON.stringify(e)),
      ops: makeOps(env, origin, { release: options.version, ...(options.fetch ? { fetch: options.fetch } : {}) }),
    });
    if (session.setCookie) res.headers.append("set-cookie", session.setCookie);
    return res;
  } catch (error) {
    if (error instanceof Refused && error.code === "not_a_member") return notMember(String(session.props.email ?? ""));
    if (error instanceof Refused && error.code === "not_signed_in") return toSignIn();
    throw error;
  }
}

// GET /authorize: validate the client's request, then ask for consent.
async function showConsent(request: Request, env: Env, origin: string, options: HostOptions): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const parsed = await oauth.parseAuthRequest(request);
  const details = await oauth.describeConsent(parsed);
  // Where Continue will redirect: the page's form-action must allow it.
  // Building it here also shows "not set up" before consent, not after.
  const { identity } = services(env, options);
  const signInUrl = identity.signInUrl({ redirectUri: `${origin}${CALLBACK_ROUTE}`, state: "-", codeChallenge: "-" });
  const consent = await oauth.beginConsent(parsed);
  return consentPage(details, consent.handle, consent.headers, signInUrl, offer(env, options));
}

// POST /authorize: approved, so start the identity provider's sign-in.
async function afterConsent(request: Request, env: Env, origin: string, options: HostOptions): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const form = await request.formData();
  const handle = String(form.get("handle") ?? "");
  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(request, handle);
    denied.headers.set("Location", denied.redirectTo);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const { identity } = services(env, options);
  const approved = await oauth.approveConsent(request, handle, { scope: form.getAll("scope").map(String) });
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const { state, headers } = await oauth.beginUpstream(approved.request, {
    data: { verifier },
    headers: approved.headers,
  });
  headers.set(
    "Location",
    identity.signInUrl({ redirectUri: `${origin}${CALLBACK_ROUTE}`, state, codeChallenge: await s256(verifier) }),
  );
  return new Response(null, { status: 302, headers });
}

// GET /callback: prove the email, admit members only, then issue the grant.
async function callback(request: Request, env: Env, origin: string, options: HostOptions): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const url = new URL(request.url);
  const { request: original, data, headers } = await oauth.finishUpstream<{ verifier: string; web?: boolean }>(request);
  const deny = (description: string) => authorizationErrorRedirect(original, "access_denied", description);
  const web = data.web === true;
  const frame = pageFrame(env, options);

  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) {
    if (web) return webPage(400, "Sign-in didn't work", views.signInFailed("Sign-in was cancelled, or the code didn't arrive.", "/sign-in"), frame, headers);
    headers.set("Location", deny("Sign-in was cancelled or failed."));
    return new Response(null, { status: 302, headers });
  }

  const { core, identity } = services(env, options);
  let principal: Principal;
  try {
    principal = await identity.completeSignIn({ code, codeVerifier: data.verifier, redirectUri: `${origin}${CALLBACK_ROUTE}` });
    await core.admit(principal);
  } catch (error) {
    if (error instanceof IdentityError) {
      console.warn(JSON.stringify({ event: "sign_in_failed", failure: error.failure }));
      if (web) return webPage(403, "Sign-in didn't work", views.signInFailed(error.message, "/sign-in"), frame, headers);
      return refusalPage("Sign-in failed", error.message, deny(error.message), headers, frame.licence);
    }
    if (error instanceof Refused) {
      console.warn(JSON.stringify({ event: "sign_in_refused", code: error.code }));
      if (web && principal!) return webPage(403, "Not a member", views.notMember(principal.email, anotherEmail(env, options, origin), frame.licence), frame, headers);
      return refusalPage("Not a member", error.message, deny(`Not a member of this ${brand.productName}.`), headers, frame.licence);
    }
    throw error;
  }

  const { redirectTo } = await oauth.completeAuthorization({
    request: original,
    userId: await sessionUserId(principal),
    metadata: { provider: identity.provider },
    scope: original.scope,
    props: web ? webProps(principal) : principal, // encrypted at rest; returned as ctx.props on each request
    // The web app is one client for everyone, so the library's default (one grant
    // per person and client) would sign someone out on their laptop when they sign
    // in on their phone (D60). Sign-out and removal still end every session.
    ...(web ? { revokeExistingGrants: false } : {}),
  });
  headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers });
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function s256(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}
