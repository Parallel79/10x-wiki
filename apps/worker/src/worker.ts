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
 * - /api/sync is the Obsidian plugin's sync API (plugin spec S-1, D91). It
 *   takes only a device's token (one signed in through obsidian://10x-wiki-auth),
 *   checked here as the web app checks its own, then through core like /mcp.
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
import { IdentityError, type Identity, type Principal, type Reach, type SignOutAnswer } from "@10x-wiki/interfaces";
import { createCore, deviceLabel, Refused, type Core, type StartedSession } from "@10x-wiki/core";
import { brand, licenceNotice, sourceUrl } from "@10x-wiki/brand";
import { createMcpServer } from "@10x-wiki/surface-mcp";
import { handleSync, isSyncPath, refusal as syncRefusal } from "@10x-wiki/surface-sync";
import { makeOps } from "./ops";
import { setupPage } from "./setup";
import { acceptsPost, acceptsUpload, handleWeb, isWebPath, MAX_UPLOAD_BYTES, page as webPage, securityHeaders, views } from "@10x-wiki/surface-web";
import type { Env } from "./env";
import { registryAudit, registrySettings, registryPermissions } from "@10x-wiki/adapter-member-registry";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableRateLimit, durableSearch, type RateLimits } from "@10x-wiki/adapter-durable-objects";
import { backToApp, consentPage, escape, hostNotAllowedPage, page, reachPage, refusalPage } from "./pages";
import { DEVICE_HOST, DEVICE_REDIRECT, endAllSessions, endSession, hostOf, listSessions, sessionOwner, type GrantMetadata } from "./sessions";
import {
  clearCookie,
  finishWebSignIn,
  formToken,
  isWebProps,
  providerSignOutReturn,
  readCookie,
  readForm,
  readUpload,
  safeNext,
  sameOrigin,
  SESSION_COOKIE,
  signOut,
  SIGNOUT_COOKIE,
  startProviderSignOut,
  startWebSignIn,
  webProps,
  webSession,
  type AfterSignOut,
  type TokenEndpoint,
} from "./web";

export const MCP_ROUTE = "/mcp";
export const SCOPE = "wiki";
/**
 * The MCP SDK refuses an /mcp request body over 4 MiB, by its declared
 * length or by counting as it reads (its default, maxRequestBodySize). We
 * rely on that (review ST8); worker.test.ts pins it.
 */
export const MAX_MCP_BODY = 4 * 1024 * 1024;
const CALLBACK_ROUTE = "/callback";
/** After sign-in, an AI app's connection: what it may reach (F3). */
const REACH_ROUTE = "/authorize/reach";
/** Our session has ended; now the identity provider's (PAR-105). */
const SIGNING_OUT = "/signing-out";
/** "Sign in with another email": out of the provider first, then a fresh sign-in. */
const ANOTHER_EMAIL = "/sign-in/another";
/** The signed-out page when the provider didn't say it remembers nobody. */
const STILL_REMEMBERED = "/signed-out?still=1";
/** The same after "Sign in with another email", where a session of ours may still be open. */
const ANOTHER_STILL_REMEMBERED = "/signed-out?still=another";

/**
 * Each Obsidian device's sync API limits (plugin spec S-8, D93). Normal use is
 * a poll a minute while Obsidian is in front, plus batched uploads; a first
 * pairing of a few thousand notes takes a few hundred requests.
 */
export const DEVICE_RATE: RateLimits = { burst: 120, perSecond: 2, perDay: 5000 };

/** A device's session (D92): its record carries via "device" and its label. */
export const isDeviceProps = (props: unknown): props is Record<string, unknown> & { via: "device"; device: string } =>
  (props as { via?: unknown } | null)?.via === "device" && typeof (props as { device?: unknown }).device === "string";

/** Whether an authorization request is the Obsidian plugin's: its access goes to the plugin's own address (D92). */
const isDeviceRequest = (r: { redirectUri: string }) => r.redirectUri === DEVICE_REDIRECT;

/** The label a device's grant and changes carry: what the plugin registered as its name, cleaned by core, naming Obsidian. */
async function labelFor(env: Env, clientId: string): Promise<string> {
  const name = (await env.OAUTH_PROVIDER.lookupClient(clientId).catch(() => null))?.clientName;
  const label = deviceLabel(name);
  if (!label) return DEVICE_HOST;
  return /obsidian/i.test(label) ? label : (deviceLabel(`${DEVICE_HOST}: ${label}`) ?? DEVICE_HOST);
}

export class NotConfigured extends Error {}

/** What web pages put in their stylesheet and script addresses. */
const webVersion = (options: HostOptions) => options.assetVersion ?? options.version;

export interface HostOptions {
  version: string;
  /** `git rev-parse HEAD^{tree}` for this build. The source offer is computed from it. */
  tree: string;
  /** Built by Cloudflare from a Git repository: Health says to update with Sync fork (Q3). */
  fromGit?: boolean;
  /** Builds the identity provider for this request. Throws NotConfigured if settings are missing. */
  identity(env: Env, endSessions: (principal: Principal) => Promise<number>): Identity;
  /** Seconds. Default one hour. */
  accessTokenTTL?: number;
  /** A hash of the stylesheet and scripts, for their addresses (?v=). Defaults to version. */
  assetVersion?: string;
  /** Outgoing requests made for setup and Admin → Health (S8). Tests pass a fake Cloudflare. */
  fetch?: typeof fetch;
  /** The user guide's index (llms.txt, links under /docs/), built at deploy, for get_guide("help") (D164). */
  guideIndex?: string;
}

/** The guide's index with this install's address in front of its /docs/ links, for an AI in a chat (D164). */
export function absoluteGuide(index: string, origin: string): string {
  return index.replaceAll("](/docs/", `](${origin}/docs/`);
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

/** `origin`, where it's known, is the install's web address: core puts it in the links the AI's texts carry (D145). */
export function services(env: Env, options: HostOptions, origin?: string): { core: Core; identity: Identity } {
  const permissions = registryPermissions(env.MEMBERS, env.INSTALL_ADMINS);
  // Grants are kept under the member id, so ending them needs the person to still be a member.
  // Removal ends them first; after that their session key is gone, which refuses any left (F12).
  const provider = options.identity(env, async (principal) => {
    const member = await sessionOwner(permissions, principal);
    return member ? endAllSessions(env.OAUTH_PROVIDER, member) : 0;
  });
  // Sessions are our OAuth grants, so the host lists and ends them (F4); core decides whose.
  const identity: Identity = {
    ...provider,
    listSessions: (member) => listSessions(env.OAUTH_PROVIDER, member),
    endSession: (member, grant) => endSession(env.OAUTH_PROVIDER, member, grant),
  };
  const core = createCore({
    version: options.version,
    identity,
    permissions,
    storage: new ArtifactsStorage({ artifacts: env.ARTIFACTS, changes: env.CHANGES }),
    search: durableSearch(env.SEARCH),
    coordination: durableCoordination(env.LOCKS),
    audit: registryAudit(env.MEMBERS),
    settings: registrySettings(env.MEMBERS),
    ...(origin ? { webUrl: origin } : {}),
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
        if (isSyncPath(new URL(request.url).pathname)) return syncApi(request, env, resource, options);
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
    // Native apps' own addresses (RFC 8252), such as obsidian://10x-wiki-auth (D92). Only the
    // Obsidian plugin's is let through by default; any other needs its host on the allowed list.
    allowPrivateUseRedirectUris: true,
    scopesSupported: [SCOPE, "offline_access"],
    requiredScopes: [SCOPE],
    resourceMetadata: { resource, authorization_servers: [origin] },
    accessTokenTTL: options.accessTokenTTL ?? 3600,
    tokenExchangeCallback: ({ grantType, props, env, grantId }) => checkGrant(grantType, props, env, options, grantId),
    // Log the failed check only: never tokens, never request content (spec 7.1).
    onError: ({ code, internal }) => {
      console.warn(JSON.stringify({ event: "oauth_error", code, reason: internal?.reason }));
    },
  });
  return provider;
}

/**
 * Every token the library issues, except for the code the sign-in just
 * approved, goes through core.resume: someone removed from the install
 * cannot renew. It fails closed, so a grant type the library adds later is
 * checked too (security review ID6). Throwing invalid_grant makes the library
 * revoke the grant with its tokens.
 *
 * Then, at the code exchange and at a renewal, a connection whose scope is
 * still in its props moves it into the member registry under the grant's id
 * (D139), and the grant keeps the new props from then on. That is the only
 * thing it returns: never allowCrossClientExchange, so the library never
 * allows a cross-client token exchange.
 */
export async function checkGrant(grantType: string, props: unknown, env: Env, options: HostOptions, grantId?: string): Promise<{ newProps: Record<string, unknown> } | undefined> {
  try {
    const { core } = services(env, options);
    // The sign-in itself checked membership for the code it approved.
    if (grantType !== "authorization_code") await core.resume(props);
    // Only these two keep newProps with the grant.
    if (grantId === undefined || (grantType !== "authorization_code" && grantType !== "refresh_token")) return undefined;
    const moved = await core.moveConnection(props, grantId);
    return moved ? { newProps: moved } : undefined;
  } catch (error) {
    if (error instanceof Refused) throw new OAuthError("invalid_grant", { description: error.message });
    if (error instanceof NotConfigured) {
      throw new OAuthError("temporarily_unavailable", { description: "Sign-in is not set up.", statusCode: 503 });
    }
    throw error;
  }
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
    core = services(env, options, new URL(resource).origin).core;
    // A web app session is for the browser only (D39); a device's is for the sync API (D92).
    if (isWebProps(ctx.props)) throw new Refused("not_signed_in", "This token is the web app's. Connect your AI app to sign in.");
    if (isDeviceProps(ctx.props)) throw new Refused("not_signed_in", "This token is an Obsidian device's. Connect your AI app to sign in.");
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
  // The install's word for a bundle, for the instructions (D102). A failure gives the default (D75).
  const terms = await core.terms(principal);
  const handler = createMcpHandler(() => createMcpServer({
    version: options.version,
    title: brand.editionName,
    productName: brand.productName,
    sourceUrl: sourceUrl(options.version, options.tree, env.SOURCE_URL),
    terms,
    ...(options.guideIndex ? { guideIndex: absoluteGuide(options.guideIndex, new URL(resource).origin) } : {}),
    core,
    principal,
  }), {
    route: MCP_ROUTE,
  });
  return handler(request, env, ctx);
}

/**
 * /api/sync (plugin spec S-1, D91): a device's bearer token, checked the way
 * the web app checks its own (the library's token record, its audience and
 * scope), then membership and the session key through core, then the
 * device's rate limit (S-8). Only a device's token is accepted, so every
 * change made here is one of its own (S-5). Logs carry event codes only.
 */
async function syncApi(request: Request, env: Env, resource: string, options: HostOptions): Promise<Response> {
  const challenge = (message: string) =>
    syncRefusal(401, "not_signed_in", message, [], { "www-authenticate": `Bearer realm="10x-wiki-sync", error="invalid_token", scope="${SCOPE}"` });
  const plugin = `${brand.productName} Sync`;
  const bearer = /^Bearer[\t ]+([^\s,]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!bearer) return challenge(`Sign in from ${plugin} in Obsidian.`);
  const summary = await env.OAUTH_PROVIDER.unwrapToken(bearer).catch(() => null);
  const props: unknown = summary?.grant.props;
  const audience = summary?.audience;
  const forUs = audience === undefined || audience === resource || (Array.isArray(audience) && audience.length === 1 && audience[0] === resource);
  if (!summary || !forUs || !summary.grant.scope.includes(SCOPE)) return challenge(`This sign-in has ended or isn't for this install. Sign in again from ${plugin}.`);
  if (!isDeviceProps(props)) return challenge(`The sync API takes an Obsidian device's sign-in only. Sign in from ${plugin}.`);
  let core: Core;
  let principal: Principal;
  try {
    core = services(env, options).core;
    principal = await core.authenticate(props);
  } catch (error) {
    if (error instanceof NotConfigured) return syncRefusal(503, "unavailable", "Sign-in is not set up for this install.");
    if (!(error instanceof Refused)) throw error;
    console.warn(JSON.stringify({ event: "sync_auth_refused", code: error.code }));
    if (error.code === "not_a_member") return syncRefusal(403, "not_a_member", error.message);
    return challenge(error.message);
  }
  const allowed = await durableRateLimit(env.DEVICE_LIMITS, DEVICE_RATE)(summary.grantId).catch(() => {
    // Limits guard the operations budget, not access: if they can't be read, let the request through.
    console.warn(JSON.stringify({ event: "sync_rate_unavailable" }));
    return { ok: true, retryAfter: 0 };
  });
  if (!allowed.ok) {
    console.warn(JSON.stringify({ event: "sync_rate_limited" }));
    return syncRefusal(429, "rate_limited", `This device is syncing more than ${brand.productName} allows. Try again in ${allowed.retryAfter} seconds.`, [], { "retry-after": String(allowed.retryAfter) });
  }
  return handleSync(request, { core, principal, device: props.device, log: (e) => console.warn(JSON.stringify(e)) });
}

async function authorizationPages(request: Request, env: Env, origin: string, options: HostOptions, token: TokenEndpoint): Promise<Response> {
  const { pathname } = new URL(request.url);
  const signedOutFrame = pageFrame(env, options);
  try {
    if (pathname === "/about" && request.method === "GET") return webPage(200, "About", views.aboutView(), signedOutFrame);
    if (pathname === "/setup") return await setupPage(request, env, origin, { assetVersion: webVersion(options), ...(options.fetch ? { fetch: options.fetch } : {}), log: (e) => console.warn(JSON.stringify(e)) });
    if (pathname === "/authorize" && request.method === "GET") return await showConsent(request, env, origin, options);
    if (pathname === "/authorize" && request.method === "POST") return await afterConsent(request, env, origin, options);
    if (pathname === REACH_ROUTE && request.method === "POST") return await afterReach(request, env, origin, options);
    if (pathname === CALLBACK_ROUTE && request.method === "GET") return await callback(request, env, origin, options);
    if (pathname === "/sign-in" && request.method === "GET") return await signInPage(request, env, options, token);
    if (pathname === "/sign-in/start" && request.method === "GET") {
      return await startWebSignIn(request, env, origin, `${origin}${MCP_ROUTE}`, SCOPE, services(env, options).identity, `${origin}${CALLBACK_ROUTE}`);
    }
    if (pathname === "/sign-in/done" && request.method === "GET") {
      const done = await finishWebSignIn(request, origin, token);
      if (!done) return webPage(400, "Sign-in didn't work", views.signInFailed("This sign-in link no longer works. Start again.", "/sign-in"), { ...signedOutFrame, help: "signingIn" });
      return redirect(done.next, done.headers);
    }
    if (pathname === "/sign-out" && request.method === "POST") {
      if (!sameOrigin(request, origin)) return webPage(403, "Not allowed", views.notFound(), signedOutFrame);
      await signOut(request, env, token);
      // Then out of the identity provider too, so the next sign-in proves the email again.
      return await providerSignOut(env, origin, options, "signed-out", new Headers({ "set-cookie": clearCookie(SESSION_COOKIE) }));
    }
    if (pathname === SIGNING_OUT && request.method === "GET") {
      return (await homeIfSignedIn(request, env, token)) ?? (await providerSignOut(env, origin, options, "signed-out"));
    }
    if (pathname === ANOTHER_EMAIL && request.method === "GET") return await providerSignOut(env, origin, options, "sign-in");
    // UI-SPEC 5: the signed-out page has shell.js forget the panel state kept in this browser.
    if (pathname === "/signed-out" && request.method === "GET") {
      const still = new URL(request.url).searchParams.get("still");
      // This one speaks of Cloudflare only, so it's true for someone still signed in to ours.
      if (still === "another") return webPage(200, "Sign in with another email", views.stillRemembered("/sign-in", ANOTHER_EMAIL, signedOutFrame.licence, true), { ...signedOutFrame, help: "signingIn" });
      const home = await homeIfSignedIn(request, env, token);
      if (home) return home;
      const view = still === null ? views.signedOut("/sign-in", signedOutFrame.licence) : views.stillRemembered("/sign-in", SIGNING_OUT, signedOutFrame.licence);
      return webPage(200, "Signed out", view, { ...signedOutFrame, clearState: true, help: still === null ? "signIn" : "signingIn" });
    }
    if (isWebPath(pathname)) return await webApp(request, env, origin, options, token);
    return webPage(404, "Not found", views.notFound(), signedOutFrame);
  } catch (error) {
    if (error instanceof LateSignOut) {
      console.warn(JSON.stringify({ event: "provider_sign_out_unconfirmed", code: "no_cookie" }));
      return redirect(STILL_REMEMBERED);
    }
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError) {
      return refusalPage("This sign-in link no longer works", `${error.description} Start connecting again from your app.`, signedOutFrame);
    }
    if (error instanceof CimdFetchError) return refusalPage("This app could not be verified", "Try again later.", signedOutFrame);
    if (error instanceof NotConfigured) {
      if (pathname.startsWith("/authorize") || pathname === CALLBACK_ROUTE) return page(503, "Not set up yet", `<h1>Sign-in is not set up yet</h1><p>${escape(error.message)}</p>`, signedOutFrame);
      return webPage(503, "Not set up yet", views.signInUnavailable(), { ...signedOutFrame, help: "setUpSignIn" });
    }
    throw error;
  }
}

/**
 * Out of the identity provider too (PAR-105), so neither sign-out nor "Sign
 * in with another email" leaves its remembered sign-in behind. A page that
 * moves on by itself, not a redirect: browsers hold redirects after a form to
 * the page's form-action, which on a page opened before an update doesn't
 * name the provider (as D179). It also stays on screen if the provider
 * doesn't answer, and says our own session has ended. The provider comes
 * back to /callback (afterProviderSignOut). Without a sign-out of its own,
 * or with sign-in not set up, straight to where that would have ended.
 */
async function providerSignOut(env: Env, origin: string, options: HostOptions, then: AfterSignOut, headers = new Headers()): Promise<Response> {
  let leaving: { url: string; cookie: string } | null = null;
  try {
    leaving = await startProviderSignOut(services(env, options).identity, `${origin}${CALLBACK_ROUTE}`, then);
  } catch (error) {
    if (!(error instanceof NotConfigured)) throw error;
  }
  if (!leaving) return redirect(then === "sign-in" ? "/sign-in/start" : "/signed-out", headers);
  headers.append("set-cookie", leaving.cookie);
  const frame = pageFrame(env, options, { help: "signIn" });
  return webPage(200, "Signing you out", views.signingOut(leaving.url, frame.licence, then === "sign-in"), { ...frame, refresh: leaving.url }, headers);
}

/** A link to a signed-out page must not tell someone who is signed in that they aren't. */
async function homeIfSignedIn(request: Request, env: Env, token: TokenEndpoint): Promise<Response | null> {
  const session = await webSession(request, env, token);
  return session ? redirect("/", session.setCookie ? new Headers({ "set-cookie": session.setCookie }) : undefined) : null;
}

function signOutAnswer(request: Request, env: Env, options: HostOptions): SignOutAnswer | null {
  const q = new URL(request.url).searchParams;
  return services(env, options).identity.signOutAnswer?.({ error: q.get("error"), code: q.get("code") }) ?? null;
}

/**
 * The identity provider's answer after a sign-out. Only "nobody is signed
 * in" counts. A code would mean someone still is: it is dropped here, never
 * exchanged, so signing out can't sign anyone in.
 */
function afterProviderSignOut(request: Request, env: Env, options: HostOptions, then: AfterSignOut): Response {
  const headers = new Headers({ "set-cookie": clearCookie(SIGNOUT_COOKIE) });
  const answer = signOutAnswer(request, env, options);
  if (answer === "signed_out") return redirect(then === "sign-in" ? "/sign-in/start" : "/signed-out", headers);
  console.warn(JSON.stringify({ event: "provider_sign_out_unconfirmed", code: answer ?? "unknown" }));
  return redirect(then === "sign-in" ? ANOTHER_STILL_REMEMBERED : STILL_REMEMBERED, headers);
}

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
  const frame = pageFrame(env, options, { help: "signIn" });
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
        const restoring = url.pathname === "/admin/restore";
        const lines = restoring
          ? ["Nothing was restored. A restore takes a zip of up to " + mb + " MB. Make a zip of just the one folder you want, under bundles/, and manifest.json, and restore that."]
          : ["Nothing was imported. A pack's zip can be up to " + mb + " MB. Import its skills in parts, a few folders per zip."];
        const back = restoring ? { label: "Back to Restore", href: "/admin/restore", ghost: true } : { label: "Back to Import", href: url.pathname, ghost: true };
        return webPage(413, "Zip too large", views.message({ icon: "alert", warn: true, title: `That zip is larger than ${mb} MB`, lines, actions: [back] }), pageFrame(env, options, { email: String(session.props.email ?? "") }));
      }
      return webPage(read.refused === "size" ? 413 : 403, "Form not sent", views.formExpired(), pageFrame(env, options, { email: String(session.props.email ?? "") }));
    }
    form = read.form;
    if ("file" in read) upload = read.file as Uint8Array | null;
  }
  const { core } = services(env, options, origin);
  const notMember = (email: string) =>
    webPage(403, "Not a member", views.notMember(email, ANOTHER_EMAIL, offer(env, options)), pageFrame(env, options, { help: "signingIn" }), new Headers({ "set-cookie": clearCookie(SESSION_COOKIE) }));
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
      log: (e) => console.warn(JSON.stringify(e)),
      ops: makeOps(env, origin, { release: options.version, fromGit: options.fromGit === true, ...(options.fetch ? { fetch: options.fetch } : {}) }),
    });
    if (session.setCookie) res.headers.append("set-cookie", session.setCookie);
    // Signed out everywhere, here too: forget this browser's cookie, after any refreshed one.
    if (res.headers.get("location") === SIGNING_OUT) res.headers.append("set-cookie", clearCookie(SESSION_COOKIE));
    return res;
  } catch (error) {
    // A refused session's grant ends here. Core's own clean-up can't find it once
    // the person has left the registry, since grants are kept under their member id.
    const end = () => env.OAUTH_PROVIDER.revokeGrant(session.grant.id, session.grant.userId).catch(() => undefined);
    if (error instanceof Refused && error.code === "not_a_member") return end().then(() => notMember(String(session.props.email ?? "")));
    if (error instanceof Refused && error.code === "not_signed_in") return end().then(toSignIn);
    throw error;
  }
}

// GET /authorize: validate the client's request, then ask for consent.
async function showConsent(request: Request, env: Env, origin: string, options: HostOptions): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const parsed = await oauth.parseAuthRequest(request);
  const details = await oauth.describeConsent(parsed);
  // An Obsidian device's access goes to the plugin's own address on this computer (D92).
  const device = isDeviceRequest(parsed);
  // Only apps whose access goes to a host an install admin allowed (F4; review ID1).
  if (!device && !(await services(env, options).core.appHostAllowed(details.redirectHost))) {
    console.warn(JSON.stringify({ event: "app_host_refused" }));
    return hostNotAllowedPage(details, pageFrame(env, options));
  }
  // Where Continue will redirect: the page's form-action must allow it.
  // Building it here also shows "not set up" before consent, not after.
  const { identity } = services(env, options);
  const signInUrl = identity.signInUrl({ redirectUri: `${origin}${CALLBACK_ROUTE}`, state: "-", codeChallenge: "-" });
  const consent = await oauth.beginConsent(parsed);
  if (device) return consentPage({ ...details, redirectHost: DEVICE_HOST, redirectIsLoopback: false }, consent.handle, consent.headers, signInUrl, pageFrame(env, options), `${brand.productName} Sync in Obsidian`);
  return consentPage(details, consent.handle, consent.headers, signInUrl, pageFrame(env, options));
}

// POST /authorize: approved, so start the identity provider's sign-in.
async function afterConsent(request: Request, env: Env, origin: string, options: HostOptions): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const form = await request.formData();
  const handle = String(form.get("handle") ?? "");
  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(request, handle);
    return backToApp(denied.redirectTo, denied.headers, pageFrame(env, options), false);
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

/** The provider's answer to a sign-out this browser no longer knows about. */
class LateSignOut extends Error {}

// GET /callback: prove the email, admit members only, then issue the grant.
async function callback(request: Request, env: Env, origin: string, options: HostOptions): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const url = new URL(request.url);
  const signingOut = providerSignOutReturn(request);
  if (signingOut) return afterProviderSignOut(request, env, options, signingOut);
  const { request: original, data, headers } = await oauth.finishUpstream<{ verifier: string; web?: boolean }>(request).catch((error: unknown) => {
    // A sign-out's answer whose cookie has gone (blocked, or older than 10 minutes).
    if (error instanceof AuthorizationError && signOutAnswer(request, env, options)) throw new LateSignOut();
    throw error;
  });
  const deny = (description: string) => authorizationErrorRedirect(original, "access_denied", description);
  const web = data.web === true;
  const frame = pageFrame(env, options);

  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) {
    if (web) return webPage(400, "Sign-in didn't work", views.signInFailed("Sign-in was cancelled or didn't finish.", "/sign-in"), { ...frame, help: "signingIn" }, headers);
    headers.set("Location", deny("Sign-in was cancelled or failed."));
    return new Response(null, { status: 302, headers });
  }

  const { core, identity } = services(env, options);
  let principal: Principal;
  let session: StartedSession | null = null;
  try {
    principal = await identity.completeSignIn({ code, codeVerifier: data.verifier, redirectUri: `${origin}${CALLBACK_ROUTE}` });
    if (web) session = await core.startSession(principal);
    else await core.admit(principal);
  } catch (error) {
    if (error instanceof IdentityError) {
      console.warn(JSON.stringify({ event: "sign_in_failed", failure: error.failure }));
      if (web) return webPage(403, "Sign-in didn't work", views.signInFailed(error.message, "/sign-in"), { ...frame, help: "signingIn" }, headers);
      return refusalPage("Sign-in failed", error.message, frame, deny(error.message), headers);
    }
    if (error instanceof Refused) {
      console.warn(JSON.stringify({ event: "sign_in_refused", code: error.code }));
      if (web && principal!) return webPage(403, "Not a member", views.notMember(principal.email, ANOTHER_EMAIL, frame.licence), { ...frame, help: "signingIn" }, headers);
      return refusalPage("Not a member", error.message, frame, deny(`Not a member of this ${brand.productName}.`), headers);
    }
    throw error;
  }

  if (!session) {
    // An AI app: next, what it may reach (F3). The approved request and who signed in
    // travel in a one-time, browser-bound transaction, as they did through sign-in.
    // The skills bank is a read-only tick for AI apps (D156); Obsidian never syncs it (D135).
    const device = isDeviceRequest(original);
    const choices = (await core.reachChoices(principal)).filter((c) => !(device && c.skills));
    const words = await core.terms(principal);
    const { state } = await oauth.beginUpstream(original, { data: { step: "reach", principal: { type: principal.type, id: principal.id, email: principal.email } } satisfies ReachData, headers });
    return reachPage({
      host: device ? DEVICE_HOST : hostOf(original.redirectUri),
      email: principal.email,
      one: words.one,
      many: words.many,
      bundles: choices,
      action: `${REACH_ROUTE}?state=${encodeURIComponent(state)}`,
      redirectUri: original.redirectUri,
      headers,
      look: pageFrame(env, options),
    });
  }

  const metadata: GrantMetadata = { provider: identity.provider, kind: "web" };
  const { redirectTo } = await oauth.completeAuthorization({
    request: original,
    userId: session.member,
    metadata,
    scope: original.scope,
    props: webProps(session.record), // encrypted at rest; returned as ctx.props on each request
    // The web app is one client for everyone, so the library's default (one grant
    // per person and client) would sign someone out on their laptop when they sign
    // in on their phone (D60). Sign-out and removal still end every session.
    revokeExistingGrants: false,
  });
  headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers });
}

interface ReachData {
  readonly step: "reach";
  readonly principal: Principal;
}

/**
 * POST /authorize/reach: the person chose what the app may reach (F3). Their
 * choice is checked against their bundles now, so it can't name one they
 * can't read, or change one they can't change. Then the grant is issued.
 */
async function afterReach(request: Request, env: Env, origin: string, options: HostOptions): Promise<Response> {
  if (!sameOrigin(request, origin)) return page(403, "Not allowed", "<h1>Not allowed</h1><p>Start connecting again from your app.</p>", pageFrame(env, options));
  const oauth = env.OAUTH_PROVIDER;
  const form = await request.formData();
  const { request: original, data, headers } = await oauth.finishUpstream<ReachData>(request);
  if (data?.step !== "reach") return refusalPage("This sign-in link no longer works", "Start connecting again from your app.", pageFrame(env, options), undefined, headers);
  if (form.get("decision") !== "approve") {
    return backToApp(authorizationErrorRedirect(original, "access_denied", "The connection was cancelled."), headers, pageFrame(env, options), false);
  }
  const { core, identity } = services(env, options);
  const device = isDeviceRequest(original);
  // The allowed hosts may have changed while they signed in.
  if (!device && !(await core.appHostAllowed(hostOf(original.redirectUri)))) return refusalPage("App not allowed", `This app's address is no longer allowed in this ${brand.productName}.`, pageFrame(env, options), authorizationErrorRedirect(original, "access_denied", "Not allowed."), headers);
  const principal = data.principal;
  let session: StartedSession;
  let reach: Reach;
  try {
    const choices = (await core.reachChoices(principal)).filter((c) => !(device && c.skills));
    const readable = new Set(choices.map((b) => b.id));
    const writable = new Set(choices.filter((b) => b.writable).map((b) => b.id));
    const write = [...new Set(form.getAll("write").map(String))].filter((id) => writable.has(id));
    const read: "all" | string[] = form.get("read") === "some" ? [...new Set([...form.getAll("read_bundle").map(String).filter((id) => readable.has(id)), ...write])] : "all";
    reach = { read, write };
    session = await core.startSession(principal, reach);
  } catch (error) {
    if (error instanceof Refused) return refusalPage("Not a member", error.message, pageFrame(env, options), authorizationErrorRedirect(original, "access_denied", `Not a member of this ${brand.productName}.`), headers);
    throw error;
  }
  if (device) {
    // An Obsidian device (D92): its label is kept with the grant, to list it, and in its session, for its changes (S-4, S-5).
    const label = await labelFor(env, original.clientId);
    const metadata: GrantMetadata = { provider: identity.provider, kind: "device", reach, label };
    const { redirectTo } = await oauth.completeAuthorization({ request: original, userId: session.member, metadata, scope: original.scope, props: { ...session.record, via: "device", device: label } });
    return backToApp(redirectTo, headers, pageFrame(env, options), true);
  }
  const metadata: GrantMetadata = { provider: identity.provider, kind: "app", reach };
  const { redirectTo } = await oauth.completeAuthorization({ request: original, userId: session.member, metadata, scope: original.scope, props: session.record });
  return backToApp(redirectTo, headers, pageFrame(env, options), true);
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function s256(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}
