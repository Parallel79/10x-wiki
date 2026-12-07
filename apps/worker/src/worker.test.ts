import { env, createExecutionContext, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { brand, sourceUrl } from "@10x-wiki/brand";
import { IdentityError, INSTALL, type Identity, type Principal } from "@10x-wiki/interfaces";
import { memberRegistry } from "@10x-wiki/adapter-member-registry";
import type { Env } from "./env";
import { createWorker, MCP_ROUTE } from "./worker";

const ORIGIN = "https://wiki.test";
const CLIENT_REDIRECT = "https://client.test/callback";

/**
 * A fake identity provider. The code it is handed decides the outcome:
 * "email:<address>" proves that address, "forged" and "expired" fail as the
 * real Access adapter would.
 */
function fakeIdentity(endSessions: (p: Principal) => Promise<number>, revokes = true): Identity {
  return {
    provider: "fake",
    signInUrl: ({ state, redirectUri }) => `https://idp.test/authorize?state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
    async completeSignIn({ code }) {
      if (code === "forged") throw new IdentityError("invalid_token", "The sign-in could not be verified.");
      if (code === "expired") throw new IdentityError("expired", "The sign-in has expired. Try again.");
      const email = code.replace(/^email:/, "").toLowerCase();
      return { type: "person", id: email, email };
    },
    principal(record) {
      const r = record as Principal | undefined;
      return r?.type === "person" && r.id === r.email ? r : null;
    },
    revoke: revokes ? endSessions : async () => 0,
    storageCredential: async () => null,
  };
}

const normalWorker = createWorker({ version: "test", tree: "abc123", identity: (_env, endSessions) => fakeIdentity(endSessions) });
/** A worker whose session revocation never reaches KV: grants and tokens stay valid there. */
const staleKvWorker = createWorker({ version: "test", tree: "abc123", identity: (_env, endSessions) => fakeIdentity(endSessions, false) });
let worker = normalWorker;

const registry = () => memberRegistry((env as Env).MEMBERS);
/** Removes someone from the install, as the member admin (S6) will: by opaque id. */
async function removeMember(email: string) {
  const member = (await registry().listMembers(INSTALL)).find((m) => m.email === email);
  return member ? registry().removeMember(INSTALL, member.id) : false;
}

function call(path: string, init: RequestInit = {}, overrides: Partial<Env> = {}, origin = ORIGIN) {
  const request = new Request(new URL(path, origin), { redirect: "manual", ...init });
  return worker.fetch!(request as Request<unknown, IncomingRequestCfProperties>, { ...(env as Env), ...overrides }, createExecutionContext());
}

/** Keeps cookies between requests, like the person's browser. */
class Browser {
  private jar = new Map<string, string>();
  async get(path: string, overrides?: Partial<Env>) {
    return this.store(await call(path, { headers: this.header() }, overrides));
  }
  async post(path: string, form: Record<string, string>, overrides?: Partial<Env>) {
    const body = new URLSearchParams(form);
    return this.store(await call(path, { method: "POST", body, headers: this.header({ "content-type": "application/x-www-form-urlencoded" }) }, overrides));
  }
  private header(extra: Record<string, string> = {}) {
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    return cookie ? { ...extra, cookie } : extra;
  }
  private store(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const [name, value] = [pair!.slice(0, pair!.indexOf("=")), pair!.slice(pair!.indexOf("=") + 1)];
      if (attrs.some((a) => /max-age=0/i.test(a.trim())) || value === "") this.jar.delete(name.trim());
      else this.jar.set(name.trim(), value);
    }
    return res;
  }
}

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function registerClient(): Promise<string> {
  const res = await call("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Test AI",
      redirect_uris: [CLIENT_REDIRECT],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
    }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}

interface Flow {
  browser: Browser;
  clientId: string;
  verifier: string;
  upstreamState: string;
}

/** The AI app starts sign-in; the person sees consent and clicks Continue. */
/**
 * A browser blocks a redirect that follows a form submission unless the
 * page's CSP form-action allows the destination (Chrome does). Scripts and
 * this test runner do not, so check it explicitly.
 */
function expectFormMayRedirectTo(page: Response, location: string) {
  const policy = page.headers.get("content-security-policy") ?? "";
  const sources = (/form-action ([^;]+)/.exec(policy)?.[1] ?? "").trim().split(/\s+/);
  const target = new URL(location, ORIGIN);
  const allowed = sources.some((s) =>
    s === "'self'" ? target.origin === ORIGIN : s.endsWith(":") && !s.includes("/") ? target.protocol === s : target.origin === s,
  );
  expect(allowed, `form-action "${sources.join(" ")}" blocks the redirect to ${target.origin}`).toBe(true);
}

async function startSignIn(): Promise<Flow> {
  const clientId = await registerClient();
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const browser = new Browser();
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CLIENT_REDIRECT,
    state: "client-state",
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: "wiki",
    resource: `${ORIGIN}${MCP_ROUTE}`,
  });
  const consent = await browser.get(`/authorize?${query}`);
  expect(consent.status).toBe(200);
  const handle = (await consent.text()).match(/name="handle" value="([^"]+)"/)![1]!;
  const toIdp = await browser.post("/authorize", { handle, decision: "approve", scope: "wiki" });
  expect(toIdp.status).toBe(302);
  expectFormMayRedirectTo(consent, toIdp.headers.get("location")!);
  const upstreamState = new URL(toIdp.headers.get("location")!).searchParams.get("state")!;
  return { browser, clientId, verifier, upstreamState };
}

async function exchange(flow: Flow, callbackResponse: Response) {
  expect(callbackResponse.status).toBe(302);
  const back = new URL(callbackResponse.headers.get("location")!);
  expect(back.origin + back.pathname).toBe(CLIENT_REDIRECT);
  const res = await call("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: back.searchParams.get("code")!,
      redirect_uri: CLIENT_REDIRECT,
      client_id: flow.clientId,
      code_verifier: flow.verifier,
      resource: `${ORIGIN}${MCP_ROUTE}`,
    }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
}

/** A full sign-in as `email`, returning the tokens the AI app would hold. */
async function connect(email: string) {
  const flow = await startSignIn();
  const res = await flow.browser.get(`/callback?code=email:${encodeURIComponent(email)}&state=${encodeURIComponent(flow.upstreamState)}`);
  return { ...(await exchange(flow, res)), clientId: flow.clientId };
}

async function refresh(clientId: string, refreshToken: string, overrides?: Partial<Env>) {
  return call(
    "/oauth/token",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId }),
    },
    overrides,
  );
}

async function whoami(token: string | null, overrides?: Partial<Env>, origin = ORIGIN) {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await call(
    MCP_ROUTE,
    { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "whoami", arguments: {} } }) },
    overrides,
    origin,
  );
  if (res.status !== 200) return { status: res.status, challenge: res.headers.get("www-authenticate"), email: null };
  const text = await res.text();
  const json = JSON.parse(text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5));
  return { status: 200, challenge: null, email: json.result.structuredContent.email as string };
}

async function grantKeys() {
  return (await env.OAUTH_KV.list({ prefix: "grant:" })).keys.map((k) => k.name);
}

beforeEach(async () => {
  // A fresh install for every test: empty never-seeded registry, empty KV.
  // reset() deletes Durable Objects only (despite its docs, not KV).
  await reset();
  let cursor: string | undefined;
  do {
    const page = await env.OAUTH_KV.list(cursor ? { cursor } : {});
    await Promise.all(page.keys.map((k) => env.OAUTH_KV.delete(k.name)));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  worker = normalWorker;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sign-in through our OAuth server", () => {
  it("a member connects and whoami returns their email", async () => {
    const { access_token, expires_in } = await connect("ana@example.com");
    expect(expires_in).toBe(3600);
    expect(await whoami(access_token)).toMatchObject({ status: 200, email: "ana@example.com" });
  });

  it("matches the member list without regard to case", async () => {
    const { access_token } = await connect("BO@EXAMPLE.COM");
    expect((await whoami(access_token)).email).toBe("bo@example.com");
  });

  it("stores no token, code or email in plain text", async () => {
    const { access_token, refresh_token } = await connect("ana@example.com");
    const { keys } = await env.OAUTH_KV.list();
    expect(keys.length).toBeGreaterThan(0);
    for (const { name } of keys) {
      const value = (await env.OAUTH_KV.get(name)) ?? "";
      for (const secret of [access_token, refresh_token, access_token.split(":").at(-1)!, refresh_token.split(":").at(-1)!, "ana@example.com"]) {
        expect(name).not.toContain(secret);
        expect(value).not.toContain(secret);
      }
    }
  });
});

describe("rejected", () => {
  it("a request with no token gets a challenge pointing at our metadata", async () => {
    const res = await whoami(null);
    expect(res.status).toBe(401);
    expect(res.challenge).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`);
  });

  it("a made-up token", async () => {
    expect((await whoami("user:grant:not-a-real-token")).status).toBe(401);
  });

  it("a token used on another hostname", async () => {
    const { access_token } = await connect("ana@example.com");
    expect((await whoami(access_token, {}, "https://other.test")).status).toBe(401);
  });

  it("a forged identity at the callback: no code is issued", async () => {
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?code=forged&state=${encodeURIComponent(flow.upstreamState)}`);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("could not be verified");
    expect(await grantKeys()).toEqual([]);
  });

  it("a callback opened in another browser (no binding cookie)", async () => {
    const flow = await startSignIn();
    const stranger = new Browser();
    const res = await stranger.get(`/callback?code=email:ana@example.com&state=${encodeURIComponent(flow.upstreamState)}`);
    expect(res.status).toBe(403);
    expect(await grantKeys()).toEqual([]);
  });

  it("a callback replayed after use", async () => {
    const flow = await startSignIn();
    const url = `/callback?code=email:ana@example.com&state=${encodeURIComponent(flow.upstreamState)}`;
    await exchange(flow, await flow.browser.get(url));
    const again = await flow.browser.get(url);
    expect(again.status).toBe(403);
  });

  it("the person cancels at the identity provider: the app hears access_denied", async () => {
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?error=access_denied&state=${encodeURIComponent(flow.upstreamState)}`);
    expect(res.status).toBe(302);
    const back = new URL(res.headers.get("location")!);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("state")).toBe("client-state");
  });
});

describe("expired", () => {
  it("an access token past its lifetime is refused; refreshing gives a working one", async () => {
    const { access_token, refresh_token, clientId } = await connect("ana@example.com");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3601 * 1000);
    expect((await whoami(access_token)).status).toBe(401);
    const res = await refresh(clientId, refresh_token);
    expect(res.status).toBe(200);
    const renewed = (await res.json()) as { access_token: string };
    expect((await whoami(renewed.access_token)).email).toBe("ana@example.com");
  });

  it("a grant past its 30 days cannot be refreshed", async () => {
    const { refresh_token, clientId } = await connect("ana@example.com");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 24 * 3600 * 1000);
    const res = await refresh(clientId, refresh_token);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_grant");
  });

  it("an expired identity at the callback: no code is issued", async () => {
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?code=expired&state=${encodeURIComponent(flow.upstreamState)}`);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("expired");
    expect(await grantKeys()).toEqual([]);
  });
});

describe("unknown user", () => {
  it("is refused at sign-in, told why, and given nothing", async () => {
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?code=email:mallory@example.com&state=${encodeURIComponent(flow.upstreamState)}`);
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).toContain("mallory@example.com is not a member");
    const back = new URL(html.match(/href="([^"]+)"/)![1]!.replace(/&#38;/g, "&"));
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.has("code")).toBe(false);
    expect(await grantKeys()).toEqual([]);
  });
});

describe("revocation", () => {
  it("removing a member ends all their sessions at their next request", async () => {
    const first = await connect("ana@example.com");
    const second = await connect("ana@example.com"); // a second AI app
    expect(await grantKeys()).toHaveLength(2);

    expect(await removeMember("ana@example.com")).toBe(true);
    expect((await whoami(first.access_token)).status).toBe(401);
    expect(await grantKeys()).toEqual([]);
    expect((await whoami(second.access_token)).status).toBe(401);
    expect((await refresh(second.clientId, second.refresh_token)).status).toBe(400);
  });

  it("a removed member cannot refresh, even before making a request", async () => {
    const { refresh_token, clientId } = await connect("ana@example.com");
    await removeMember("ana@example.com");
    const res = await refresh(clientId, refresh_token);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_grant");
    expect(await grantKeys()).toEqual([]);
  });

  it("an app can revoke its own token (RFC 7009)", async () => {
    const { access_token, clientId } = await connect("ana@example.com");
    const meta = (await (await call("/.well-known/oauth-authorization-server")).json()) as { revocation_endpoint: string };
    const res = await call(new URL(meta.revocation_endpoint).pathname, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: access_token, client_id: clientId }),
    });
    expect(res.status).toBe(200);
    expect((await whoami(access_token)).status).toBe(401);
  });

  it("other members are unaffected", async () => {
    const ana = await connect("ana@example.com");
    const bo = await connect("bo@example.com");
    await removeMember("ana@example.com");
    expect((await whoami(ana.access_token)).status).toBe(401);
    expect((await whoami(bo.access_token)).email).toBe("bo@example.com");
  });
});

describe("membership is checked against a strongly consistent source (D12, D19)", () => {
  it("a removed member is refused on every request even while KV still holds a valid session", async () => {
    worker = staleKvWorker; // revocation never reaches KV
    const { access_token, refresh_token, clientId } = await connect("ana@example.com");
    expect((await whoami(access_token)).email).toBe("ana@example.com");

    await removeMember("ana@example.com");

    for (let i = 0; i < 3; i++) {
      expect((await whoami(access_token)).status).toBe(401);
      // KV still says the session is valid: the refusal came from the registry.
      expect(await grantKeys()).toHaveLength(1);
    }
    const res = await refresh(clientId, refresh_token);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_grant");
  });

});

describe("INSTALL_ADMINS only seeds a never-seeded install (D13, D19)", () => {
  it("seeds the registry on first use, once", async () => {
    expect(await registry().state()).toEqual({ seeded: false, members: [] });
    await connect("ana@example.com");
    expect(await registry().state()).toEqual({ seeded: true, members: ["ana@example.com", "bo@example.com"] });
    expect((await registry().listMembers(INSTALL)).map((m) => m.role)).toEqual(["admin", "admin"]);
  });

  it("an unlisted person signing in first does not seed it; a typo can be fixed", async () => {
    const typo = { INSTALL_ADMINS: "ana@exmaple.com" };
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?code=email:ana@example.com&state=${encodeURIComponent(flow.upstreamState)}`, typo);
    expect(res.status).toBe(403);
    expect(await registry().state()).toEqual({ seeded: false, members: [] });
    // INSTALL_ADMINS corrected: the real admin gets in and the registry is seeded.
    const { access_token } = await connect("ana@example.com");
    expect((await whoami(access_token)).email).toBe("ana@example.com");
    expect((await registry().state()).seeded).toBe(true);
  });

  it("with INSTALL_ADMINS empty, nobody gets in and the install stays unseeded", async () => {
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?code=email:ana@example.com&state=${encodeURIComponent(flow.upstreamState)}`, { INSTALL_ADMINS: "" });
    expect(res.status).toBe(403);
    expect(await registry().state()).toEqual({ seeded: false, members: [] });
  });

  it("a removed admin cannot regain access through INSTALL_ADMINS", async () => {
    const before = await connect("ana@example.com");
    await removeMember("ana@example.com");
    // INSTALL_ADMINS still lists ana (see vitest.config.ts) ...
    expect((env as Env).INSTALL_ADMINS).toMatch(/ana@example\.com/i);
    // ... but her old token is refused and a fresh sign-in is refused.
    expect((await whoami(before.access_token)).status).toBe(401);
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?code=email:ana@example.com&state=${encodeURIComponent(flow.upstreamState)}`);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("ana@example.com is not a member");
  });

  it("even after every member is removed, INSTALL_ADMINS does not re-seed", async () => {
    await connect("ana@example.com");
    await removeMember("ana@example.com");
    await removeMember("bo@example.com");
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?code=email:bo@example.com&state=${encodeURIComponent(flow.upstreamState)}`);
    expect(res.status).toBe(403);
    expect(await registry().state()).toEqual({ seeded: true, members: [] });
  });

  it("changing INSTALL_ADMINS after seeding adds nobody", async () => {
    await connect("ana@example.com");
    const flow = await startSignIn();
    const res = await flow.browser.get(`/callback?code=email:carol@example.com&state=${encodeURIComponent(flow.upstreamState)}`, {
      INSTALL_ADMINS: "carol@example.com",
    });
    expect(res.status).toBe(403);
    expect((await registry().state()).members).toEqual(["ana@example.com", "bo@example.com"]);
  });
});

describe("consent page works in a real browser (A1 regression)", () => {
  async function openConsent() {
    const clientId = await registerClient();
    const browser = new Browser();
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CLIENT_REDIRECT,
      state: "client-state",
      code_challenge: b64url(crypto.getRandomValues(new Uint8Array(32))),
      code_challenge_method: "S256",
      scope: "wiki",
      resource: `${ORIGIN}${MCP_ROUTE}`,
    });
    const consent = await browser.get(`/authorize?${query}`);
    const html = await consent.text();
    return { browser, consent, handle: html.match(/name="handle" value="([^"]+)"/)![1]! };
  }

  it("lets the form go only to us, the identity provider and the app that asked", async () => {
    const { consent } = await openConsent();
    expect(consent.headers.get("content-security-policy")).toContain("form-action 'self' https://idp.test https://client.test;");
  });

  it("Continue's redirect to the identity provider is allowed by the page", async () => {
    const { browser, consent, handle } = await openConsent();
    const res = await browser.post("/authorize", { handle, decision: "approve", scope: "wiki" });
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!).origin).toBe("https://idp.test");
    expectFormMayRedirectTo(consent, res.headers.get("location")!);
  });

  it("Cancel sends access_denied back to the app, and the page allows that redirect", async () => {
    const { browser, consent, handle } = await openConsent();
    const res = await browser.post("/authorize", { handle, decision: "deny" });
    expect(res.status).toBe(302);
    const back = new URL(res.headers.get("location")!);
    expect(back.origin + back.pathname).toBe(CLIENT_REDIRECT);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expectFormMayRedirectTo(consent, back.href);
  });

  it("pages without a redirecting form keep form-action 'self' only", async () => {
    const res = await call("/");
    expect(res.headers.get("content-security-policy")).toContain("form-action 'self';");
  });
});

describe("AGPL source offer", () => {
  const upstream = sourceUrl("test", "abc123");

  it("shows the licence block and the source link before sign-in", async () => {
    const html = await (await call("/sign-in")).text();
    expect(html).toContain(brand.editionName);
    expect(html).toContain(brand.copyright);
    expect(html).toContain(`Licensed under <a href="${upstream.replace(/#.*$/, "")}/LICENSE">AGPL-3.0-only</a>`);
    expect(html).toContain("Third-party notices");
    expect(html).toContain(`<a href="${upstream}">Source</a>`);
    expect(html).toContain("Commercial licence");
  });

  it("redirects /source and serves /.well-known/10xwiki-source", async () => {
    const redirect = await call("/source");
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get("location")).toBe(upstream);
    const known = await call("/.well-known/10xwiki-source");
    expect(await known.json()).toEqual({ name: brand.editionName, version: "test", tree: "abc123", source: upstream });
  });

  it("SOURCE_URL changes the footer, /source and the well-known file", async () => {
    const fork = "https://fork.example/src";
    const html = await (await call("/about", {}, { SOURCE_URL: fork })).text();
    expect(html).toContain(fork);
    expect(html).not.toContain("github.com/Parallel79/10x-wiki/tree/");
    expect((await call("/source", {}, { SOURCE_URL: fork })).headers.get("location")).toBe(fork);
    expect(await (await call("/.well-known/10xwiki-source", {}, { SOURCE_URL: fork })).json()).toMatchObject({ source: fork, tree: "abc123" });
  });

  it("MCP initialize carries the source link, and SOURCE_URL changes it", async () => {
    const { access_token } = await connect("ana@example.com");
    const init = async (overrides?: Partial<Env>) => {
      const res = await call(
        MCP_ROUTE,
        {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${access_token}` },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "0" } } }),
        },
        overrides,
      );
      expect(res.status).toBe(200);
      const text = await res.text();
      const json = JSON.parse(text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5)) as { result: { serverInfo: { websiteUrl?: string }; instructions?: string } };
      return json.result;
    };
    expect((await init()).serverInfo.websiteUrl).toBe(upstream);
    expect((await init()).instructions).toContain(upstream);
    expect((await init({ SOURCE_URL: "https://fork.example/src" })).serverInfo.websiteUrl).toBe("https://fork.example/src");
  });
});

describe("discovery", () => {
  it("advertises CIMD and dynamic registration, and the wiki scope", async () => {
    const meta = (await (await call("/.well-known/oauth-authorization-server")).json()) as Record<string, unknown>;
    expect(meta.client_id_metadata_document_supported).toBe(true);
    expect(meta.registration_endpoint).toBe(`${ORIGIN}/oauth/register`);
    const resource = (await (await call("/.well-known/oauth-protected-resource/mcp")).json()) as Record<string, unknown>;
    expect(resource).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN], scopes_supported: ["wiki"] });
  });
});

/** Calls one MCP tool over /mcp with a signed-in token. */
async function tool(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await call(MCP_ROUTE, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  expect(res.status).toBe(200);
  const text = await res.text();
  const json = JSON.parse(text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5));
  const result = json.result as { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, any> };
  return { error: result.isError ? result.content[0]!.text : null, data: result.structuredContent ?? {}, text: result.content[0]?.text ?? "" };
}

describe("spec 8 tools end to end: OAuth, /mcp, core, Artifacts (S4)", () => {
  const page = (title: string, body: string) =>
    `---\ntype: decision\ntitle: "${title}"\ndescription: "${title}."\nsources:\n  - session:2026-12-04\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n\n${body}\n`;

  it("list_bundles, get_guide, save, read, search, changes and undo work for a member", async () => {
    const { access_token: token } = await connect("ana@example.com");
    const listed = await tool(token, "list_bundles");
    expect(listed.error).toBeNull();
    const mine = listed.data.bundles.find((b: { personal: boolean }) => b.personal);
    expect(mine).toMatchObject({ name: "Personal (ana@example.com)", my_role: "admin", owner: "ana@example.com" });
    const bundle = mine.id as string;
    expect(bundle).toMatch(/^artifacts:b-[0-9a-f]{16}$/);

    expect((await tool(token, "get_guide", { topic: "conventions" })).text).toContain("## Page format");
    expect((await tool(token, "get_guide", { topic: "nonsense" })).error).toBeTruthy();

    const saved = await tool(token, "save", {
      bundle,
      summary: "save: Staff shoe rental",
      changes: [{ path: "memory/staff-shoe-rental.md", content: page("Staff shoe rental", "Staff climb in rental shoes for free from 1 January 2027."), base_revision: null }],
    });
    expect(saved.error).toBeNull();
    const changeId = saved.data.change_id as string;
    expect(Object.keys(saved.data.revisions).sort()).toEqual(["memory/index.md", "memory/log.md", "memory/staff-shoe-rental.md"]);

    const read = await tool(token, "read", { bundle, path: "memory/staff-shoe-rental.md" });
    expect(read.data).toMatchObject({ path: "memory/staff-shoe-rental.md", revision: saved.data.revisions["memory/staff-shoe-rental.md"] });
    expect((await tool(token, "read", { bundle, path: "memory/index.md" })).data.content).toContain("[Staff shoe rental](staff-shoe-rental.md)");

    const found = await tool(token, "search", { query: "rental shoes" });
    expect(found.data.results.map((r: { path: string }) => r.path)).toEqual(["memory/staff-shoe-rental.md"]);

    const recent = await tool(token, "changes", {});
    expect(recent.data.changes[0]).toMatchObject({ change_id: changeId, actor: "ana@example.com", trigger: "ai", summary: "save: Staff shoe rental", undone_by: null });

    const undone = await tool(token, "undo", { bundle, change_id: changeId });
    expect(undone.error).toBeNull();
    expect((await tool(token, "read", { bundle, path: "memory/staff-shoe-rental.md" })).error).toMatch(/^Refused \(not_found\)/);
    expect((await tool(token, "search", { query: "rental" })).data.results).toEqual([]);
    expect((await tool(token, "changes", {})).data.changes[1]).toMatchObject({ change_id: changeId, undone_by: undone.data.change_id });
  });

  it("over /mcp, a viewer can read but not save, and someone without a role gets nothing (A4)", async () => {
    const { access_token: ana } = await connect("ana@example.com");
    const bundle = (await tool(ana, "list_bundles")).data.bundles[0].id as string;
    const saved = await tool(ana, "save", { bundle, summary: "save: plan", changes: [{ path: "memory/plan.md", content: page("Plan", "The secret plan."), base_revision: null }] });

    await registry().setRole("ana@example.com", INSTALL, "cy@example.com", "member");
    await registry().setRole("ana@example.com", bundle, "bo@example.com", "viewer");
    const { access_token: bo } = await connect("bo@example.com");
    const { access_token: cy } = await connect("cy@example.com");

    expect((await tool(bo, "read", { bundle, path: "memory/plan.md" })).data.content).toContain("The secret plan.");
    expect((await tool(bo, "save", { bundle, summary: "save: x", changes: [{ path: "memory/x.md", content: page("X", "x") }] })).error).toMatch(/^Refused \(read_only\)/);
    expect((await tool(bo, "undo", { bundle, change_id: saved.data.change_id })).error).toMatch(/^Refused \(read_only\)/);

    expect((await tool(cy, "read", { bundle, path: "memory/plan.md" })).error).toMatch(/^Refused \(no_access\)/);
    expect((await tool(cy, "save", { bundle, summary: "save: x", changes: [{ path: "memory/x.md", content: page("X", "x") }] })).error).toMatch(/^Refused \(no_access\)/);
    expect((await tool(cy, "search", { query: "secret" })).data.results).toEqual([]);
    expect((await tool(cy, "search", { query: "secret", bundles: [bundle] })).error).toMatch(/^Refused \(no_access\)/);
    expect((await tool(cy, "changes", { bundles: [bundle] })).error).toMatch(/^Refused \(no_access\)/);
    expect((await tool(cy, "list_bundles")).data.bundles.map((b: { id: string }) => b.id)).not.toContain(bundle);
  });
});
