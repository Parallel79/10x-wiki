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
import { createMcpServer } from "@10x-wiki/surface-mcp";
import type { Env } from "./env";
import { registryPermissions } from "@10x-wiki/adapter-member-registry";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { consentPage, page, refusalPage } from "./pages";
import { endAllSessions, sessionUserId } from "./sessions";

export const MCP_ROUTE = "/mcp";
export const SCOPE = "wiki";
const CALLBACK_ROUTE = "/callback";

export class NotConfigured extends Error {}

export interface HostOptions {
  version: string;
  /** Builds the identity provider for this request. Throws NotConfigured if settings are missing. */
  identity(env: Env, endSessions: (principal: Principal) => Promise<number>): Identity;
  /** Seconds. Default one hour. */
  accessTokenTTL?: number;
}

export function createWorker(options: HostOptions): ExportedHandler<Env> {
  // One provider per origin: the token audience is this origin's /mcp, so a
  // token issued on one hostname is never accepted on another.
  const providers = new Map<string, OAuthProvider<Env>>();
  return {
    fetch(request, env, ctx) {
      const origin = new URL(request.url).origin;
      let provider = providers.get(origin);
      if (!provider) {
        provider = buildProvider(origin, options);
        providers.set(origin, provider);
      }
      return provider.fetch(request, env, ctx);
    },
  };
}

function services(env: Env, options: HostOptions): { core: Core; identity: Identity } {
  const identity = options.identity(env, (principal) => endAllSessions(env.OAUTH_PROVIDER, principal));
  const core = createCore({
    version: options.version,
    identity,
    permissions: registryPermissions(env.MEMBERS, env.INSTALL_ADMINS),
    storage: new ArtifactsStorage({ artifacts: env.ARTIFACTS, changes: env.CHANGES }),
    search: durableSearch(env.SEARCH),
    coordination: durableCoordination(env.LOCKS),
  });
  return { core, identity };
}

function buildProvider(origin: string, options: HostOptions): OAuthProvider<Env> {
  const resource = `${origin}${MCP_ROUTE}`;
  return new OAuthProvider<Env>({
    apiRoute: MCP_ROUTE,
    apiHandler: { fetch: (request, env, ctx) => mcp(request, env, ctx, resource, options) },
    defaultHandler: { fetch: (request, env) => authorizationPages(request, env, origin, options) },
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
  const handler = createMcpHandler(() => createMcpServer({ version: options.version, core, principal }), {
    route: MCP_ROUTE,
  });
  return handler(request, env, ctx);
}

async function authorizationPages(request: Request, env: Env, origin: string, options: HostOptions): Promise<Response> {
  const { pathname } = new URL(request.url);
  try {
    if (pathname === "/authorize" && request.method === "GET") return await showConsent(request, env, origin, options);
    if (pathname === "/authorize" && request.method === "POST") return await afterConsent(request, env, origin, options);
    if (pathname === CALLBACK_ROUTE && request.method === "GET") return await callback(request, env, origin, options);
    if (pathname === "/" && request.method === "GET") {
      return page(200, "10x Wiki", `<h1>10x Wiki</h1><p>Connect your AI app to <code>${origin}${MCP_ROUTE}</code>.</p>`);
    }
    return new Response("Not found", { status: 404 });
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError) {
      return refusalPage("This sign-in link no longer works", `${error.description} Start connecting again from your app.`);
    }
    if (error instanceof CimdFetchError) return refusalPage("This app could not be verified", "Try again later.");
    if (error instanceof NotConfigured) {
      return page(503, "Not set up yet", `<h1>Sign-in is not set up yet</h1><p>${error.message}</p>`);
    }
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
  return consentPage(details, consent.handle, consent.headers, signInUrl);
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
  const { request: original, data, headers } = await oauth.finishUpstream<{ verifier: string }>(request);
  const deny = (description: string) => authorizationErrorRedirect(original, "access_denied", description);

  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) {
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
      return refusalPage("Sign-in failed", error.message, deny(error.message), headers);
    }
    if (error instanceof Refused) {
      console.warn(JSON.stringify({ event: "sign_in_refused", code: error.code }));
      return refusalPage("Not a member", error.message, deny("Not a member of this 10x Wiki."), headers);
    }
    throw error;
  }

  const { redirectTo } = await oauth.completeAuthorization({
    request: original,
    userId: await sessionUserId(principal),
    metadata: { provider: identity.provider },
    scope: original.scope,
    props: principal, // encrypted at rest; returned as ctx.props on each request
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
