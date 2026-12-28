/**
 * Signing in to the web app through the whole Worker (S5, D39): our OAuth
 * server, the session cookie, refresh, sign-out, revocation, the split
 * between web and MCP tokens, gate A4 on the real adapters, and logs.
 */
import { env, createExecutionContext, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INSTALL, type Identity, type Principal } from "@10x-wiki/interfaces";
import { memberRegistry } from "@10x-wiki/adapter-member-registry";
import { CSP } from "@10x-wiki/surface-web";
import type { Env } from "./env";
import { createWorker, MCP_ROUTE, NotConfigured, services } from "./worker";

const ORIGIN = "https://wiki.test";
const CLIENT_REDIRECT = "https://client.test/callback";

function fakeIdentity(endSessions: (p: Principal) => Promise<number>): Identity {
  return {
    provider: "fake",
    signInUrl: ({ state, redirectUri }) => `https://idp.test/authorize?state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
    async completeSignIn({ code }) {
      const email = code.replace(/^email:/, "").toLowerCase();
      return { type: "person", id: email, email };
    },
    principal(record) {
      const r = record as Principal | undefined;
      return r?.type === "person" && r.id === r.email ? { type: "person", id: r.id, email: r.email } : null;
    },
    revoke: endSessions,
    storageCredential: async () => null,
  };
}

const plain = createWorker({ version: "test", tree: "abc123", identity: (_env, endSessions) => fakeIdentity(endSessions) });
/** A provider that keeps its own sign-in session, as Access does (D44, PAR-105). `exchanged` counts the codes it was asked to check. */
let exchanged = 0;
const remembering = createWorker({
  version: "test",
  tree: "abc123",
  identity: (_env, endSessions) => {
    const fake = fakeIdentity(endSessions);
    return {
      ...fake,
      completeSignIn: (cb) => {
        exchanged++;
        return fake.completeSignIn(cb);
      },
      signOutUrl: ({ state, redirectUri, codeChallenge }) => `https://idp.test/logout?${new URLSearchParams({ state, redirect_uri: redirectUri, code_challenge: codeChallenge })}`,
      signOutAnswer: ({ error }) => (error === "nobody" ? "signed_out" : error === "somebody" ? "remembered" : null),
    };
  },
});
let worker = plain;
const registry = () => memberRegistry((env as Env).MEMBERS);

function call(path: string, init: RequestInit = {}) {
  const request = new Request(new URL(path, ORIGIN), { redirect: "manual", ...init });
  return worker.fetch!(request as Request<unknown, IncomingRequestCfProperties>, env as Env, createExecutionContext());
}

/** Keeps cookies between requests, like the person's browser. */
class Browser {
  jar = new Map<string, string>();
  setCookies: string[] = [];
  async get(path: string) {
    return this.store(await call(path, { headers: this.header() }));
  }
  async post(path: string, headers: Record<string, string> = {}) {
    return this.store(await call(path, { method: "POST", headers: this.header(headers) }));
  }
  header(extra: Record<string, string> = {}) {
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    return cookie ? { ...extra, cookie } : extra;
  }
  store(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      this.setCookies.push(line);
      const [pair, ...attrs] = line.split(";");
      const [name, value] = [pair!.slice(0, pair!.indexOf("=")), pair!.slice(pair!.indexOf("=") + 1)];
      if (attrs.some((a) => /max-age=0/i.test(a.trim())) || value === "") this.jar.delete(name.trim());
      else this.jar.set(name.trim(), value);
    }
    return res;
  }
  get session() {
    return this.jar.get("__Host-wiki");
  }
  /** Sends a form on the page at `from`, with the page's own form token, as the browser would. A list sends the field once per value. */
  async submit(from: string, to: string, fields: Record<string, string | string[]>) {
    const html = await (await this.get(from)).text();
    const csrf = html.match(/name="csrf" value="([^"]+)"/)![1]!;
    const body = new URLSearchParams({ csrf });
    for (const [k, v] of Object.entries(fields)) for (const one of [v].flat()) body.append(k, one);
    return this.store(await call(to, { method: "POST", body, headers: this.header({ "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }) }));
  }
}

const tokensIn = (cookie: string) => JSON.parse(atob(cookie.replace(/-/g, "+").replace(/_/g, "/"))) as { a: string; r: string; c: string };
const cookieOf = (t: { a: string; r: string; c: string }) => btoa(JSON.stringify(t)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Signs in through the web app's own flow. Returns the browser and the last response. */
async function webSignIn(email: string, browser = new Browser(), next?: string) {
  const start = await browser.get(next ? `/sign-in/start?next=${encodeURIComponent(next)}` : "/sign-in/start");
  expect(start.status).toBe(302);
  const idp = new URL(start.headers.get("location")!);
  expect(idp.origin).toBe("https://idp.test");
  expect(idp.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/callback`);
  const back = await browser.get(`/callback?code=email:${encodeURIComponent(email)}&state=${encodeURIComponent(idp.searchParams.get("state")!)}`);
  if (back.status !== 302) return { browser, res: back };
  const done = new URL(back.headers.get("location")!);
  expect(done.origin + done.pathname).toBe(`${ORIGIN}/sign-in/done`);
  return { browser, res: await browser.get(done.pathname + done.search), done };
}

// ── MCP side, for seeding content and the token split ─────────────────────

const b64url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The test app's host, allowed as an install admin would (F4). */
async function allowTestClient() {
  await memberRegistry(env.MEMBERS).setSetting("app_hosts", JSON.stringify(["claude.ai", "claude.com", "chatgpt.com", "client.test"]));
}

/** Connects an AI app. `meanwhile` happens in the same browser between Allow and the identity provider's answer. */
async function connect(email: string, browser = new Browser(), meanwhile: () => Promise<unknown> = async () => {}) {
  const reg = await call("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Test AI", redirect_uris: [CLIENT_REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] }),
  });
  const clientId = ((await reg.json()) as { client_id: string }).client_id;
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: CLIENT_REDIRECT, state: "s", code_challenge: challenge, code_challenge_method: "S256", scope: "wiki", resource: `${ORIGIN}${MCP_ROUTE}` });
  const consent = await browser.get(`/authorize?${q}`);
  const handle = (await consent.text()).match(/name="handle" value="([^"]+)"/)![1]!;
  const toIdp = await browser.store(await call("/authorize", { method: "POST", body: new URLSearchParams({ handle, decision: "approve", scope: "wiki" }), headers: browser.header({ "content-type": "application/x-www-form-urlencoded" }) }));
  const state = new URL(toIdp.headers.get("location")!).searchParams.get("state")!;
  await meanwhile();
  const reach = await browser.get(`/callback?code=email:${encodeURIComponent(email)}&state=${encodeURIComponent(state)}`);
  const html = await reach.text();
  const action = html.match(/<form method="post" action="([^"]+)"/)![1]!.replace(/&#38;/g, "&");
  const body = new URLSearchParams({ decision: "approve", read: "all" });
  for (const m of html.matchAll(/name="write" value="([^"]+)" checked/g)) body.append("write", m[1]!.replace(/&#58;/g, ":")); // as a browser sends the ticked box
  const cb = await browser.store(await call(action, { method: "POST", body, headers: browser.header({ "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }) }));
  // A web address: our page that moves on by itself, not a redirect after the form (D179).
  const to = /<meta http-equiv="refresh" content="0; url=([^"]+)">/.exec(await cb.clone().text())![1]!.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
  const code = new URL(to).searchParams.get("code")!;
  const res = await call("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: CLIENT_REDIRECT, client_id: clientId, code_verifier: verifier, resource: `${ORIGIN}${MCP_ROUTE}` }),
  });
  return { ...((await res.json()) as { access_token: string; refresh_token: string }), clientId };
}

/** Calls one MCP tool; an error's text comes back as `error`. */
async function tool(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await call(MCP_ROUTE, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  if (res.status !== 200) return { status: res.status, data: {} as Record<string, any>, error: null as string | null };
  const text = await res.text();
  const json = JSON.parse(text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5));
  return { status: 200, data: (json.result.structuredContent ?? {}) as Record<string, any>, error: json.result.isError ? (json.result.content[0].text as string) : null };
}

const grantKeys = async () => (await env.OAUTH_KV.list({ prefix: "grant:" })).keys.map((k) => k.name);
async function removeMember(email: string) {
  const member = (await registry().listMembers(INSTALL)).find((m) => m.email === email);
  return member ? registry().removeMember(INSTALL, member.id) : false;
}

beforeEach(async () => {
  await reset();
  await allowTestClient();
  let cursor: string | undefined;
  do {
    const page = await env.OAUTH_KV.list(cursor ? { cursor } : {});
    await Promise.all(page.keys.map((k) => env.OAUTH_KV.delete(k.name)));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
});

afterEach(() => {
  worker = plain;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("signing in to the web app", () => {
  it("sends a signed-out person to sign in, then back where they were going", async () => {
    const browser = new Browser();
    const first = await browser.get("/search?q=pricing");
    expect(first.status).toBe(303);
    expect(first.headers.get("location")).toBe("/sign-in?next=%2Fsearch%3Fq%3Dpricing");

    const signIn = await browser.get(first.headers.get("location")!);
    expect(signIn.status).toBe(200);
    const html = await signIn.text();
    expect(html).toContain("choose Google if your company has turned it on");
    expect(html).not.toContain("Continue with email");
    expect(html).toContain('href="/sign-in/start?next=%2Fsearch%3Fq%3Dpricing"');
    expect(signIn.headers.get("content-security-policy")).toBe(CSP);

    const { res } = await webSignIn("ana@example.com", browser, "/search?q=pricing");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/search?q=pricing");
    const cookie = browser.setCookies.find((c) => c.startsWith("__Host-wiki="))!;
    expect(cookie).toMatch(/; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
    expect(browser.jar.has("__Host-wiki-signin")).toBe(false);

    const search = await browser.get("/search?q=pricing");
    expect(search.status).toBe(200);
    expect(await search.text()).toContain("ana@example.com");
    const home = await browser.get("/");
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("Personal (ana@example.com)");
  });

  it("matches the member list without regard to case", async () => {
    const { browser } = await webSignIn("ANA@Example.com");
    expect(await (await browser.get("/")).text()).toContain("Signed in as ana@example.com");
  });

  it("never redirects off the site after sign-in", async () => {
    for (const next of ["//evil.example/x", "https://evil.example", "/\\evil.example", "javascript:alert(1)"]) {
      const { res } = await webSignIn("ana@example.com", new Browser(), next);
      expect(res.headers.get("location"), next).toBe("/");
    }
  });

  it("an already signed-in person going to /sign-in goes straight on", async () => {
    const { browser } = await webSignIn("ana@example.com");
    const res = await browser.get("/sign-in?next=%2Fsearch");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/search");
  });

  it("a cancelled sign-in says so in words true for the code and for Google (PAR-93)", async () => {
    const browser = new Browser();
    const start = await browser.get("/sign-in/start");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const res = await browser.get(`/callback?error=access_denied&state=${encodeURIComponent(state)}`);
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/Sign-in was cancelled or didn(&#39;|')t finish\./);
  });

  it("a sign-in finished in another browser does nothing", async () => {
    const mine = new Browser();
    const start = await mine.get("/sign-in/start");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const back = await mine.get(`/callback?code=email:ana%40example.com&state=${encodeURIComponent(state)}`);
    const done = new URL(back.headers.get("location")!);
    const thief = new Browser();
    const res = await thief.get(done.pathname + done.search);
    expect(res.status).toBe(400);
    expect(thief.session).toBeUndefined();
  });

  it("someone who isn't a member is told so and given nothing", async () => {
    const { browser, res } = await webSignIn("dan@example.com");
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).toContain("dan@example.com isn&#39;t a member of this 10x Wiki");
    expect(html).toContain('href="/sign-in/another">Sign in with another email</a>');
    expect(browser.session).toBeUndefined();
    expect(await grantKeys()).toEqual([]);
  });

  it("the old landing page is the bundle list now, behind sign-in", async () => {
    const res = await call("/");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/sign-in");
  });
});

describe("web and MCP sessions don't mix (D39)", () => {
  it("the web app's token is refused at /mcp", async () => {
    const { browser } = await webSignIn("ana@example.com");
    const { a } = tokensIn(browser.session!);
    expect((await tool(a, "whoami")).status).toBe(401);
  });

  it("an AI app's token is refused by the web app", async () => {
    const mcp = await connect("ana@example.com");
    const browser = new Browser();
    browser.jar.set("__Host-wiki", cookieOf({ a: mcp.access_token, r: mcp.refresh_token, c: mcp.clientId }));
    const res = await browser.get("/");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/sign-in");
    expect(browser.session).toBeUndefined();
  });

  it("a made-up cookie is no session", async () => {
    const browser = new Browser();
    for (const value of ["x", cookieOf({ a: "a:b:c", r: "a:b:d", c: "nope" }), "%00"]) {
      browser.jar.set("__Host-wiki", value);
      expect((await browser.get("/")).status).toBe(303);
    }
  });
});

describe("the session's life", () => {
  it("an expired access token is refreshed on the next page, and the cookie updated", async () => {
    const { browser } = await webSignIn("ana@example.com");
    const before = browser.session;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3601 * 1000);
    const res = await browser.get("/");
    expect(res.status).toBe(200);
    expect(browser.session).not.toBe(before);
    expect((await browser.get("/")).status).toBe(200);
  });

  it("after 30 days the person signs in again", async () => {
    const { browser } = await webSignIn("ana@example.com");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 24 * 3600 * 1000);
    const res = await browser.get("/");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/sign-in");
  });

  it("sign out revokes the grant: the old cookie no longer works", async () => {
    const { browser } = await webSignIn("ana@example.com");
    const old = browser.session!;
    expect(await grantKeys()).toHaveLength(1);
    const res = await browser.post("/sign-out", { origin: ORIGIN });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/signed-out");
    expect(browser.session).toBeUndefined();
    expect(await grantKeys()).toEqual([]);
    const signedOut = await (await browser.get("/signed-out")).text();
    expect(signedOut).toContain("You&#39;re signed out");
    // UI-SPEC 5: the shell script forgets every person's panel state kept in this browser.
    expect(signedOut).toContain('<meta name="wiki-clear" content="1">');
    expect(signedOut).toMatch(/<script src="\/assets\/shell\.js\?v=[\w.-]+"><\/script>/);

    browser.jar.set("__Host-wiki", old);
    expect((await browser.get("/")).status).toBe(303);
  });

  it("signing in on a second browser keeps the first signed in; signing out ends only that browser (D60)", async () => {
    const laptop = (await webSignIn("ana@example.com")).browser;
    const phone = (await webSignIn("ana@example.com")).browser;
    expect(await grantKeys()).toHaveLength(2);
    expect((await laptop.get("/")).status).toBe(200);
    expect((await phone.get("/")).status).toBe(200);
    expect((await phone.post("/sign-out", { origin: ORIGIN })).status).toBe(303);
    expect((await phone.get("/")).status).toBe(303);
    expect((await laptop.get("/")).status).toBe(200);
    expect(await grantKeys()).toHaveLength(1);
  });

  it("a sign-out posted from another site is refused", async () => {
    const { browser } = await webSignIn("ana@example.com");
    expect((await browser.post("/sign-out", { origin: "https://evil.example" })).status).toBe(403);
    expect((await browser.post("/sign-out")).status).toBe(403);
    expect((await browser.get("/")).status).toBe(200);
  });

  it("someone removed from the install is signed out at their next request", async () => {
    const { browser } = await webSignIn("ana@example.com");
    expect((await browser.get("/")).status).toBe(200);
    await removeMember("ana@example.com");
    const res = await browser.get("/");
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("ana@example.com isn&#39;t a member");
    expect(browser.session).toBeUndefined();
    expect(await grantKeys()).toEqual([]);
  });
});

describe("gate A4 through the whole Worker, on Artifacts", () => {
  const page = (title: string, body: string) =>
    `---\ntype: decision\ntitle: "${title}"\ndescription: "${title}."\nsources:\n  - session:2026-12-04\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n\n${body}\n`;

  it("a viewer reads; a member with no role gets the same refusal as for a bundle that doesn't exist; a non-member can't sign in", async () => {
    const { access_token } = await connect("ana@example.com");
    const bundle = (await tool(access_token, "list_bundles")).data.bundles[0].id as string;
    await tool(access_token, "save", { bundle, summary: "save: plan", changes: [{ path: "memory/plan.md", content: page("Plan", "The secret plan is Zebra."), base_revision: null }] });
    await registry().setRole("ana@example.com", INSTALL, "cy@example.com", "member");
    await registry().setRole("ana@example.com", bundle, "bo@example.com", "viewer");

    const bo = (await webSignIn("bo@example.com")).browser;
    const viewed = await bo.get(`/b/${encodeURIComponent(bundle)}/memory/plan.md`);
    expect(viewed.status).toBe(200);
    expect(await viewed.text()).toContain("The secret plan is Zebra.");
    expect(await (await bo.get("/search?q=zebra")).text()).toContain("<mark>Zebra</mark>");

    const cy = (await webSignIn("cy@example.com")).browser;
    const fake = "artifacts:b-0000000000000000";
    for (const suffix of ["", "/memory/plan.md", "/memory/none.md"]) {
      const real = await cy.get(`/b/${encodeURIComponent(bundle)}${suffix}`);
      const none = await cy.get(`/b/${encodeURIComponent(fake)}${suffix}`);
      expect(real.status).toBe(403);
      expect(none.status).toBe(403);
      expect(await real.text()).toBe(await none.text());
    }
    expect(await (await cy.get("/search?q=zebra")).text()).toContain("No pages match");
    expect((await cy.get(`/search?q=zebra&b=${encodeURIComponent(bundle)}`)).status).toBe(403);
    expect(await (await cy.get("/")).text()).not.toContain(bundle);

    const dan = await webSignIn("dan@example.com");
    expect(dan.res.status).toBe(403);
    expect(dan.browser.session).toBeUndefined();
  });
});

describe("logs (spec 7.1)", () => {
  it("carry no page content, search words, paths, emails, cookies or tokens", async () => {
    const lines: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
    }
    const { browser } = await webSignIn("ana@example.com");
    await browser.get("/search?q=confidential-word");
    await browser.get("/b/artifacts%3Ab-0000000000000000/memory/secret-path.md");
    await webSignIn("dan@example.com");
    await browser.post("/sign-out", { origin: "https://evil.example" });
    const { a, r } = tokensIn(browser.session!);
    for (const line of lines) {
      for (const secret of ["confidential-word", "secret-path", "ana@example.com", "dan@example.com", browser.session!, a, r, a.split(":").at(-1)!]) {
        expect(line).not.toContain(secret);
      }
    }
  });
});

describe("changing what a connection may reach (D139–D143; CONNECTION-REACH CR2)", () => {
  const options = { version: "test", tree: "abc123", identity: (_env: Env, endSessions: (p: Principal) => Promise<number>) => fakeIdentity(endSessions) };
  const ana = { type: "person", id: "ana@example.com", email: "ana@example.com" } as const;
  const page = (title: string) => `---\ntype: decision\ntitle: "${title}"\ndescription: "${title}."\nsources:\n  - session:2026-12-14\norigin: save\ngenerated: { by: "/save", at: "2026-12-14" }\n---\n\n${title}.\n`;
  const save = (token: string, bundle: string) => tool(token, "save", { bundle, summary: "save: note", changes: [{ path: "memory/note.md", content: page("Note"), base_revision: null }] });
  const grantOf = (token: string) => token.split(":")[1]!;

  /** Ana, the install admin, with an AI app connected the default way, and Team (contributor) and Wide (viewer). */
  async function setUp() {
    const app = await connect("ana@example.com");
    const core = services(env as Env, options).core;
    const made = async (name: string, role: "contributor" | "viewer") => {
      const { bundle } = await core.createBundle(ana, { name, description: `${name}.`, audience: `${name} people`, firstAdmin: "bo@example.com" });
      await registry().setRole("bo@example.com", bundle.id, "ana@example.com", role);
      return bundle.id;
    };
    const team = await made("Team", "contributor");
    const wide = await made("Wide", "viewer");
    const personal = (await core.listBundles(ana)).find((b) => b.personal)!.id;
    const { browser } = await webSignIn("ana@example.com");
    return { app, team, wide, personal, browser, change: `/account/connections?change=${encodeURIComponent(grantOf(app.access_token))}` };
  }

  it("CRT9: Change shows the connect page's choice, filled in; ticking a bundle lets the app save there on its next request", async () => {
    const { app, team, personal, browser, change } = await setUp();
    expect((await save(app.access_token, team)).error).toMatch(/read_only/);
    const list = await (await browser.get("/account/connections")).text();
    expect(list).toContain(`href="${change.replace(/&/g, "&#38;")}">Change</a>`);
    const form = await (await browser.get(change)).text();
    expect(form).toContain("What may <strong>client.test</strong> reach?");
    expect(form).toContain('<a class="learn-more" href="/docs/web/change-what-an-app-may-reach" data-help="reach">');
    expect(form).toMatch(/name="read" value="all" checked/);
    const ticks = Object.fromEntries([...form.matchAll(/name="write" value="([^"]+)"( checked)?/g)].map((m) => [m[1]!.replace(/&#58;/g, ":"), !!m[2]]));
    expect(ticks).toEqual({ [team]: false, [personal]: true });
    const done = await browser.submit(change, "/account/connections", { do: "change", session: grantOf(app.access_token), read: "all", write: [personal, team] });
    expect(done.status).toBe(200);
    const after = await done.text();
    expect(after).toContain("Saved.");
    expect(after).toContain("It applies to the app&#39;s next request.");
    expect((await save(app.access_token, team)).error).toBeNull();
  });

  it("D156: Change offers the skills bank to read, never to change; ticked, the app lists skills and Connected apps names it", async () => {
    const { app, team, browser, change } = await setUp();
    const { bundle: bank } = await services(env as Env, options).core.createSkillsBank(ana);
    const form = await (await browser.get(change)).text();
    expect(form).toContain(`<span>${bank.name} <span class="small">(the company's skills: read only)</span></span>`);
    const reads = [...form.matchAll(/name="read_bundle" value="([^"]+)"/g)].map((m) => m[1]!.replace(/&#58;/g, ":"));
    expect(reads.at(-1)).toBe(bank.id);
    expect([...form.matchAll(/name="write" value="([^"]+)"/g)].map((m) => m[1]!.replace(/&#58;/g, ":"))).not.toContain(bank.id);
    // Only Team: no skills.
    await browser.submit(change, "/account/connections", { do: "change", session: grantOf(app.access_token), read: "some", read_bundle: [team], write: [] });
    expect((await tool(app.access_token, "list_skills")).data.not_given).toMatch(/ticks the skills bank\.$/);
    // Team and the bank, the bank ticked to change too: it reads skills, and change is dropped.
    const done = await browser.submit(change, "/account/connections", { do: "change", session: grantOf(app.access_token), read: "some", read_bundle: [team, bank.id], write: [bank.id] });
    expect(await done.text()).toContain("Saved.");
    const listed = await tool(app.access_token, "list_skills");
    expect(listed.error).toBeNull();
    expect(listed.data.not_given).toBeUndefined();
    const list = await (await browser.get("/account/connections")).text();
    expect(list).toContain(`Reads: Team, ${bank.name}. Changes: nothing.`);
  });

  it("CRT10: unticking a bundle refuses the app's next save there as read_only", async () => {
    const { app, personal, browser, change } = await setUp();
    expect((await save(app.access_token, personal)).error).toBeNull();
    await browser.submit(change, "/account/connections", { do: "change", session: grantOf(app.access_token), read: "all" });
    expect((await save(app.access_token, personal)).error).toMatch(/read_only/);
  });

  it("CRT11: changing another person's connection is refused with the words for one that doesn't exist", async () => {
    const { app, team } = await setUp();
    await registry().setRole("ana@example.com", INSTALL, "dan@example.com", "member");
    const dan = await webSignIn("dan@example.com");
    const theirs = await (await dan.browser.submit("/account/connections", "/account/connections", { do: "change", session: grantOf(app.access_token), read: "all", write: [team] })).text();
    const none = await (await dan.browser.submit("/account/connections", "/account/connections", { do: "change", session: "NoSuchGrant00000", read: "all", write: [team] })).text();
    expect(theirs).toContain("That connection isn&#39;t one of yours, or it has ended.");
    const banner = (h: string) => h.slice(h.indexOf("Not changed."), h.indexOf("</div>", h.indexOf("Not changed.")));
    expect(banner(theirs)).toBe(banner(none));
    expect((await dan.browser.get(`/account/connections?change=${grantOf(app.access_token)}`)).status).toBe(200);
    expect(await (await dan.browser.get(`/account/connections?change=${grantOf(app.access_token)}`)).text()).not.toContain("What may");
    expect((await save(app.access_token, team)).error).toMatch(/read_only/);
  });

  it("CRT12: an install admin can't change someone else's reach, but can still disconnect it", async () => {
    const dan = await connect("ana@example.com").then(async () => {
      await registry().setRole("ana@example.com", INSTALL, "dan@example.com", "member");
      return connect("dan@example.com");
    });
    const admin = await webSignIn("ana@example.com");
    const danId = (await registry().listMembers(INSTALL)).find((m) => m.email === "dan@example.com")!.id;
    const danPage = `/admin/connections?member=${encodeURIComponent(danId)}`;
    const list = await (await admin.browser.get(danPage)).text();
    expect(list).not.toContain(">Change</a>");
    expect(list).toContain("Only they can change that.");
    const tried = await (await admin.browser.submit(danPage, danPage, { do: "change", session: grantOf(dan.access_token), read: "all", write: [] })).text();
    expect(tried).toContain("That connection isn&#39;t one of yours, or it has ended.");
    const out = await (await admin.browser.submit(danPage, danPage, { do: "disconnect", session: grantOf(dan.access_token) })).text();
    expect(out).toContain("Disconnected.");
    expect((await tool(dan.access_token, "whoami")).status).toBe(401);
  });

  it("CRT13: a viewer's bundle ticked to change is dropped; CRT14: the audit log shows the change by name", async () => {
    const { app, team, wide, personal, browser, change } = await setUp();
    await browser.submit(change, "/account/connections", { do: "change", session: grantOf(app.access_token), read: "some", read_bundle: [wide], write: [personal, team, wide] });
    expect((await save(app.access_token, wide)).error).toMatch(/read_only/);
    expect((await save(app.access_token, team)).error).toBeNull();
    const form = await (await browser.get(change)).text();
    expect(form).toMatch(/name="read" value="some" checked/);
    const audit = await (await browser.get("/admin/audit")).text();
    expect(audit).toContain("changed what <strong>client.test</strong> may reach: may now change Team; may now read");
    expect(audit).toContain("no longer reads every");
  });

  it("the connect page says the choice can be changed later under Connected apps", async () => {
    const reg = await call("/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Test AI", redirect_uris: [CLIENT_REDIRECT], token_endpoint_auth_method: "none" }) });
    const clientId = ((await reg.json()) as { client_id: string }).client_id;
    const browser = new Browser();
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: CLIENT_REDIRECT, state: "s", code_challenge: "x".repeat(43), code_challenge_method: "S256", scope: "wiki", resource: `${ORIGIN}${MCP_ROUTE}` });
    const handle = (await (await browser.get(`/authorize?${q}`)).text()).match(/name="handle" value="([^"]+)"/)![1]!;
    const toIdp = await browser.store(await call("/authorize", { method: "POST", body: new URLSearchParams({ handle, decision: "approve", scope: "wiki" }), headers: browser.header({ "content-type": "application/x-www-form-urlencoded" }) }));
    const state = new URL(toIdp.headers.get("location")!).searchParams.get("state")!;
    const reach = await (await browser.get(`/callback?code=email:ana@example.com&state=${encodeURIComponent(state)}`)).text();
    expect(reach).toContain("You can change this later under Connected apps.");
    expect(reach).not.toContain("connect again");
  });
});

describe("New memory bank: let your AI apps change it (D141; CONNECTION-REACH CR3)", () => {
  const page = (title: string) => `---\ntype: decision\ntitle: "${title}"\ndescription: "${title}."\nsources:\n  - session:2026-12-14\norigin: save\ngenerated: { by: "/save", at: "2026-12-14" }\n---\n\n${title}.\n`;
  const save = (token: string, bundle: string) => tool(token, "save", { bundle, summary: "save: note", changes: [{ path: "memory/note.md", content: page("Note"), base_revision: null }] });
  const grantOf = (token: string) => token.split(":")[1]!;
  const made = async (browser: Browser, name: string, fields: Record<string, string | string[]>) => {
    const res = await browser.submit("/admin/bundles/new", "/admin/bundles/new", { name, description: `${name}.`, audience: "Us", ...fields });
    expect(res.status, await res.clone().text()).toBe(303);
    return decodeURIComponent(res.headers.get("location")!.match(/\/b\/([^/]+)\/members/)![1]!);
  };

  it("CRT15: the box lists the creator's AI apps, ticked; ticked, an app connected before saves there at once", async () => {
    const app = await connect("ana@example.com");
    const { browser } = await webSignIn("ana@example.com");
    const form = await (await browser.get("/admin/bundles/new")).text();
    expect(form).toContain("<legend>Let your AI apps change it</legend>");
    expect(form).toContain(`name="connection" value="${grantOf(app.access_token)}" checked`);
    expect(form).toContain("<strong>client.test</strong>");
    const bundle = await made(browser, "Test", { first_admin: "ana@example.com", apps_offered: "1", connection: grantOf(app.access_token) });
    expect((await save(app.access_token, bundle)).error).toBeNull();
    const audit = await (await browser.get("/admin/audit")).text();
    expect(audit).toContain("changed what <strong>client.test</strong> may reach: may now change Test");
  });

  it("CRT16: unticked, the app can read the new bundle but not change it", async () => {
    const app = await connect("ana@example.com");
    const { browser } = await webSignIn("ana@example.com");
    const bundle = await made(browser, "Test", { first_admin: "ana@example.com", apps_offered: "1" });
    const listed = (await tool(app.access_token, "list_bundles")).data.bundles.find((b: { id: string }) => b.id === bundle);
    expect(listed.my_role).toBe("viewer");
    expect((await save(app.access_token, bundle)).error).toMatch(/read_only/);
  });

  it("CRT17: with someone else as first admin there's no box, and the creator's apps are unchanged even if one is sent", async () => {
    const app = await connect("ana@example.com");
    await registry().setRole("ana@example.com", INSTALL, "bo@example.com", "member");
    const { browser } = await webSignIn("ana@example.com");
    const refused = await browser.submit("/admin/bundles/new", "/admin/bundles/new", { name: "", description: "x", audience: "x", first_admin: "bo@example.com", apps_offered: "1", connection: grantOf(app.access_token) });
    expect(refused.status).toBe(400);
    expect(await refused.text()).not.toContain("Let your AI apps change it");
    const before = (await registry().sessionKey("ana@example.com", grantOf(app.access_token)))!.reach;
    const bundle = await made(browser, "Theirs", { first_admin: "bo@example.com", apps_offered: "1", connection: grantOf(app.access_token) });
    expect((await registry().sessionKey("ana@example.com", grantOf(app.access_token)))!.reach).toEqual(before);
    expect((await save(app.access_token, bundle)).error).not.toBeNull();
  });
});

describe("the Allow page, linked from the AI's refusal (D145; CONNECTION-REACH CR4)", () => {
  const options = { version: "test", tree: "abc123", identity: (_env: Env, endSessions: (p: Principal) => Promise<number>) => fakeIdentity(endSessions) };
  const ana = { type: "person", id: "ana@example.com", email: "ana@example.com" } as const;
  const page = (title: string) => `---\ntype: decision\ntitle: "${title}"\ndescription: "${title}."\nsources:\n  - session:2026-12-14\norigin: save\ngenerated: { by: "/save", at: "2026-12-14" }\n---\n\n${title}.\n`;
  const save = (token: string, bundle: string) => tool(token, "save", { bundle, summary: "save: note", changes: [{ path: "memory/note.md", content: page("Note"), base_revision: null }] });
  const grantOf = (token: string) => token.split(":")[1]!;
  const allowPath = (token: string, bundle: string) => `/account/connections/${grantOf(token)}/allow?bundle=${encodeURIComponent(bundle)}`;

  /** Ana's app, connected the default way, refused on Team, where she is a contributor; and Wide, where she's a viewer. */
  async function setUp() {
    const app = await connect("ana@example.com");
    const core = services(env as Env, options).core;
    const made = async (name: string, role: "contributor" | "viewer") => {
      const { bundle } = await core.createBundle(ana, { name, description: `${name}.`, audience: `${name} people`, firstAdmin: "bo@example.com" });
      await registry().setRole("bo@example.com", bundle.id, "ana@example.com", role);
      return bundle.id;
    };
    const team = await made("Team", "contributor");
    const wide = await made("Wide", "viewer");
    const refused = await save(app.access_token, team);
    expect(refused.error).toContain(`${ORIGIN}${allowPath(app.access_token, team)}`);
    const { browser } = await webSignIn("ana@example.com");
    return { app, team, wide, browser, link: allowPath(app.access_token, team) };
  }

  it("CRT18: the link's page asks, names the app by its host and the bundle by name, and changes nothing", async () => {
    const { app, team, browser, link } = await setUp();
    const res = await browser.get(link);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<p>Let <strong>client.test</strong> (it calls itself Test AI), connected");
    expect(html).toContain("change <strong>Team</strong>?");
    expect(html).toContain("Its changes are saved as yours, and everyone in that memory bank sees them.");
    expect(html).toContain(">Allow</button>");
    expect(html).toContain('<a class="learn-more" href="/docs/web/allow-an-app" data-help="allow">');
    expect((await save(app.access_token, team)).error).toMatch(/read_only/);
    expect((await registry().sessionKey("ana@example.com", grantOf(app.access_token)))!.reach!.write).not.toContain(team);
  });

  it("CRT19: Allow by the owner adds the bundle to changing, and the app's next save there succeeds", async () => {
    const { app, team, browser, link } = await setUp();
    const done = await browser.submit(link, link, {});
    expect(done.status).toBe(200);
    expect(await done.text()).toMatch(/<p><strong>client\.test<\/strong> \(it calls itself Test AI\) can change <strong>Team<\/strong> from its next request\.<\/p>/);
    expect((await save(app.access_token, team)).error).toBeNull();
    expect(await (await browser.get(link)).text()).toContain("can already change <strong>Team</strong>.</p>");
    expect(await (await browser.get("/admin/audit")).text()).toContain("changed what <strong>client.test</strong> may reach: may now change Team");
  });

  it("CRT20: another person, an unknown connection, and a bundle the owner can't change all get the same page, and nothing changes", async () => {
    const { app, team, wide, browser, link } = await setUp();
    await registry().setRole("ana@example.com", INSTALL, "dan@example.com", "member");
    const dan = await webSignIn("dan@example.com");
    const answers = [
      await dan.browser.get(link),
      await browser.get(`/account/connections/NoSuchGrant00000/allow?bundle=${encodeURIComponent(team)}`),
      await browser.get(allowPath(app.access_token, wide)),
      await browser.get(allowPath(app.access_token, "artifacts:b-0000000000000000")),
    ];
    const titles = await Promise.all(answers.map(async (r) => [r.status, (await r.text()).match(/<h1>([^<]+)<\/h1>/)?.[1]]));
    expect(new Set(titles.map((t) => JSON.stringify(t)))).toEqual(new Set([JSON.stringify([404, "That link doesn&#39;t work for you"])]));
    // Posting doesn't help either: Dan sends the form from his own page.
    const posted = await dan.browser.submit("/account/connections", link, {});
    expect(posted.status).toBe(404);
    expect((await save(app.access_token, team)).error).toMatch(/read_only/);
    expect((await save(app.access_token, wide)).error).toMatch(/read_only/);
  });

  it("CRT21: an Allow form without the session token, or from another site, is refused and changes nothing (D52)", async () => {
    const { app, team, browser, link } = await setUp();
    const html = await (await browser.get(link)).text();
    const csrf = html.match(/name="csrf" value="([^"]+)"/)![1]!;
    const send = (body: URLSearchParams, origin: string) =>
      call(link, { method: "POST", body, headers: browser.header({ "content-type": "application/x-www-form-urlencoded", origin }) });
    expect((await send(new URLSearchParams(), ORIGIN)).status).toBe(403);
    expect((await send(new URLSearchParams({ csrf: "forged" }), ORIGIN)).status).toBe(403);
    expect((await send(new URLSearchParams({ csrf }), "https://evil.test")).status).toBe(403);
    expect((await save(app.access_token, team)).error).toMatch(/read_only/);
  });

  it("signed out, the link goes through sign-in and comes back to the same page", async () => {
    const { link } = await setUp();
    const res = await new Browser().get(link);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/sign-in?next=${encodeURIComponent(link)}`);
  });
});

describe("signing out of the identity provider too (PAR-105)", () => {
  const SIGNOUT = "__Host-wiki-signout";
  beforeEach(() => {
    worker = remembering;
    exchanged = 0;
  });

  /** Where a "Signing you out" page moves on to by itself, and its link. */
  async function movesTo(res: Response) {
    expect(res.status).toBe(200);
    const html = await res.text();
    const unescape = (t: string) => t.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
    const to = unescape(/<meta http-equiv="refresh" content="0; url=([^"]+)">/.exec(html)![1]!);
    expect(unescape(/<a class="btn[^"]*" href="([^"]+)">Continue<\/a>/.exec(html)![1]!)).toBe(to);
    return { html, url: new URL(to), state: new URL(to).searchParams.get("state")! };
  }
  const answer = (browser: Browser, state: string, query: string) => browser.get(`/callback?${query}&state=${encodeURIComponent(state)}`);
  async function signedOutTo(query: string) {
    const { browser } = await webSignIn("ana@example.com");
    exchanged = 0;
    const { state } = await movesTo(await browser.post("/sign-out", { origin: ORIGIN }));
    return { browser, state, res: await answer(browser, state, query) };
  }

  it("sign-out ends our session first, then moves on to the provider's from a page of ours", async () => {
    const { browser } = await webSignIn("ana@example.com");
    const res = await browser.post("/sign-out", { origin: ORIGIN });
    // Ours has ended already, whatever happens at the provider.
    expect(browser.session).toBeUndefined();
    expect(await grantKeys()).toEqual([]);
    // Not a redirect: a page opened before the update holds redirects after a form to our own address.
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const { html, url } = await movesTo(res);
    expect(html).toContain("Signing you out…");
    expect(html).toContain("You&#39;re signed out of 10x Wiki. Now signing you out of Cloudflare…");
    expect(html).not.toContain("ana@example.com");
    expect(url.origin + url.pathname).toBe("https://idp.test/logout");
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/callback`);
    expect(url.searchParams.get("state")).toMatch(/^[\w-]{43}$/);
    expect(url.searchParams.get("code_challenge")).toMatch(/^[\w-]{43}$/);
    const set = browser.setCookies.filter((c) => c.startsWith(`${SIGNOUT}=`));
    expect(set).toHaveLength(1);
    expect(set[0]).toMatch(/; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=600$/);
  });

  it("the provider remembers nobody: signed out, with the line about Google", async () => {
    const { browser, res } = await signedOutTo("error=nobody");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/signed-out");
    expect(browser.jar.has(SIGNOUT)).toBe(false);
    const html = await (await browser.get("/signed-out")).text();
    expect(html).toContain("You&#39;re signed out");
    expect(html).toContain("Your memory banks are as you left them.");
    expect(html).toContain("On a shared computer? If you signed in with Google, sign out of Google too.");
    expect(html).not.toContain("may still remember");
  });

  it.each(["error=somebody", "error=server_error", "code=email:ana%40example.com", "x=1"])("any other answer says Cloudflare may still remember you, and signs nobody in: %s", async (query) => {
    const { browser, res } = await signedOutTo(query);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/signed-out?still=1");
    expect(exchanged).toBe(0);
    expect(browser.session).toBeUndefined();
    expect(await grantKeys()).toEqual([]);
    expect(browser.jar.has(SIGNOUT)).toBe(false);
    const html = await (await browser.get("/signed-out?still=1")).text();
    expect(html).toContain("You&#39;re signed out of 10x Wiki");
    expect(html).toContain("Cloudflare may still remember you in this browser. On a shared computer, close every browser window before someone else uses it.");
    expect(html).toContain('href="/signing-out">Try again</a>');
    expect(html).toContain('href="/sign-in">Sign in</a>');
    expect(html).toContain('<meta name="wiki-clear" content="1">');
  });

  it("an answer works once, and only in the browser that signed out", async () => {
    const { browser, state } = await signedOutTo("error=nobody");
    // Again, with the cookie gone: nothing is known, and the page doesn't claim it.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await answer(browser, state, "error=nobody")).headers.get("location")).toBe("/signed-out?still=1");
    expect((await answer(new Browser(), state, "error=somebody")).headers.get("location")).toBe("/signed-out?still=1");
    expect(warn.mock.calls.map(([line]) => JSON.parse(line as string))).toEqual(Array(2).fill({ event: "provider_sign_out_unconfirmed", code: "no_cookie" }));
    // A code with no sign-in behind it is refused, as before.
    expect((await answer(new Browser(), state, "code=email:ana%40example.com")).status).toBe(403);
    expect(exchanged).toBe(0);
  });

  it("a wrong state isn't this sign-out's answer", async () => {
    const { browser } = await webSignIn("ana@example.com");
    await browser.post("/sign-out", { origin: ORIGIN });
    expect((await answer(browser, "wrong", "error=nobody")).headers.get("location")).toBe("/signed-out?still=1");
    expect(browser.jar.has(SIGNOUT)).toBe(true);
  });

  it("a sign-in under way in another tab still finishes, and a sign-out beside it too", async () => {
    const { browser } = await webSignIn("ana@example.com");
    const start = await browser.get("/sign-in/start");
    const inState = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const { state } = await movesTo(await browser.post("/sign-out", { origin: ORIGIN }));
    const back = await answer(browser, inState, "code=email:ana%40example.com");
    expect(back.status).toBe(302);
    const done = new URL(back.headers.get("location")!);
    expect((await browser.get(done.pathname + done.search)).status).toBe(303);
    expect(browser.session).toBeDefined();
    expect((await answer(browser, state, "error=nobody")).headers.get("location")).toBe("/signed-out");
  });

  it("a cancelled sign-in is still a cancelled sign-in", async () => {
    const browser = new Browser();
    const start = await browser.get("/sign-in/start");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const res = await answer(browser, state, "error=somebody");
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Sign-in was cancelled or didn&#39;t finish.");
  });

  it("an AI app being connected in the same browser finishes, and so does the sign-out", async () => {
    const { browser } = await webSignIn("ana@example.com");
    let state = "";
    const app = await connect("ana@example.com", browser, async () => {
      ({ state } = await movesTo(await browser.post("/sign-out", { origin: ORIGIN })));
    });
    expect((await tool(app.access_token, "whoami")).status).toBe(200);
    expect(browser.jar.has(SIGNOUT)).toBe(true);
    expect((await answer(browser, state, "error=nobody")).headers.get("location")).toBe("/signed-out");
    // The sign-out ended the web session only.
    expect(browser.session).toBeUndefined();
    expect((await tool(app.access_token, "whoami")).status).toBe(200);
  });

  it("\"Sign in with another email\" goes through the provider's sign-out, then to a fresh sign-in", async () => {
    const { res, browser } = await webSignIn("dan@example.com");
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('href="/sign-in/another">Sign in with another email</a>');
    const { html, url, state } = await movesTo(await browser.get("/sign-in/another"));
    expect(html).toContain("Signing you out of Cloudflare…");
    expect(html).toContain("So you can sign in with another email.");
    expect(url.pathname).toBe("/logout");
    expect((await answer(browser, state, "error=nobody")).headers.get("location")).toBe("/sign-in/start");
    // Still remembered: the page, not round in a circle.
    const again = await movesTo(await browser.get("/sign-in/another"));
    expect((await answer(browser, again.state, "error=somebody")).headers.get("location")).toBe("/signed-out?still=another");
    const still = await (await browser.get("/signed-out?still=another")).text();
    expect(still).toContain("Cloudflare may still remember you in this browser");
    // Try again carries on to a fresh sign-in, not to "You're signed out".
    expect(still).toContain('href="/sign-in/another">Try again</a>');
  });

  it("no page tells someone who is signed in that they are signed out", async () => {
    const { browser } = await webSignIn("ana@example.com");
    for (const path of ["/signed-out", "/signed-out?still=1"]) {
      const res = await browser.get(path);
      expect(res.status, path).toBe(303);
      expect(res.headers.get("location"), path).toBe("/");
    }
    // Another email, with a session of ours still open: these pages speak of Cloudflare only.
    const claim = "You&#39;re signed out";
    const { html, state } = await movesTo(await browser.get("/sign-in/another"));
    expect(html).not.toContain(claim);
    const still = (await answer(browser, state, "error=somebody")).headers.get("location")!;
    expect(still).toBe("/signed-out?still=another");
    expect(await (await browser.get(still)).text()).not.toContain(claim);
    expect((await browser.get("/")).status).toBe(200);
  });

  it("someone removed while signed in gets the same button", async () => {
    await webSignIn("ana@example.com");
    await registry().setRole("ana@example.com", INSTALL, "dan@example.com", "member");
    const dan = await webSignIn("dan@example.com");
    await removeMember("dan@example.com");
    const res = await dan.browser.get("/");
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('href="/sign-in/another">Sign in with another email</a>');
  });

  it("/signing-out ends nobody's session: it sends someone signed in home", async () => {
    const { browser } = await webSignIn("ana@example.com");
    const res = await browser.get("/signing-out");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    expect((await browser.get("/")).status).toBe(200);
    expect((await movesTo(await new Browser().get("/signing-out"))).url.pathname).toBe("/logout");
  });

  it("signing yourself out everywhere goes the same way, from Connected apps and from an admin's own row", async () => {
    const own = async (path: string) => {
      const { browser } = await webSignIn("ana@example.com");
      const res = await browser.submit(path, path, { do: "everywhere" });
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe("/signing-out");
      expect(browser.session).toBeUndefined();
      expect(await grantKeys()).toEqual([]);
      const { state } = await movesTo(await browser.get("/signing-out"));
      expect((await answer(browser, state, "error=nobody")).headers.get("location")).toBe("/signed-out");
    };
    await own("/account/connections");
    const id = (await registry().listMembers(INSTALL)).find((m) => m.email === "ana@example.com")!.id;
    await own(`/admin/connections?member=${encodeURIComponent(id)}`);
  });

  it("signing out everywhere forgets this browser's cookie even when the same request renewed it", async () => {
    const { browser } = await webSignIn("ana@example.com");
    const csrf = (await (await browser.get("/account/connections")).text()).match(/name="csrf" value="([^"]+)"/)![1]!;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3601 * 1000);
    const res = browser.store(await call("/account/connections", { method: "POST", body: new URLSearchParams({ csrf, do: "everywhere" }), headers: browser.header({ "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }) }));
    expect(res.headers.get("location")).toBe("/signing-out");
    const wiki = res.headers.getSetCookie().filter((c) => c.startsWith("__Host-wiki="));
    expect(wiki).toHaveLength(2); // renewed, then forgotten
    expect(browser.session).toBeUndefined();
  });

  it("a provider without a sign-out of its own: straight to our pages", async () => {
    worker = plain;
    const { browser } = await webSignIn("ana@example.com");
    expect((await browser.get("/")).headers.get("content-security-policy")).toBe(CSP);
    expect((await browser.post("/sign-out", { origin: ORIGIN })).headers.get("location")).toBe("/signed-out");
    expect((await browser.get("/sign-in/another")).headers.get("location")).toBe("/sign-in/start");
    expect((await browser.get("/signing-out")).headers.get("location")).toBe("/signed-out");
  });

  it("an install whose sign-in isn't set up still signs people out", async () => {
    const { browser } = await webSignIn("ana@example.com");
    worker = createWorker({
      version: "test",
      tree: "abc123",
      identity: () => {
        throw new NotConfigured("Missing Worker secrets.");
      },
    });
    const res = await browser.post("/sign-out", { origin: ORIGIN });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/signed-out");
    expect(browser.session).toBeUndefined();
    expect(await grantKeys()).toEqual([]);
  });
});

describe("connected apps (F4; review ID1)", () => {
  const ids = (html: string) => [...html.matchAll(/name="session" value="([^"]+)"/g)].map((m) => m[1]!);
  const memberId = async (email: string) => (await registry().listMembers(INSTALL)).find((m) => m.email === email)!.id;

  it("a person sees their apps and web sign-ins, with what each may reach, and disconnects one; the other keeps working", async () => {
    const first = await connect("ana@example.com");
    const second = await connect("ana@example.com");
    const { browser } = await webSignIn("ana@example.com");
    const res = await browser.get("/account/connections");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<strong>client.test</strong>");
    expect(html).toContain("calls itself Test AI");
    expect(html).toContain("Reads: every");
    expect(html).toContain("10x Wiki web app");
    expect(ids(html)).toHaveLength(3);
    // Disconnect one app (they connected in the same second, so either may be listed first).
    const app = html.slice(html.indexOf("<h2>AI apps</h2>"), html.indexOf("Signed in to the web app"));
    const done = await browser.submit("/account/connections", "/account/connections", { do: "disconnect", session: ids(app)[0]! });
    expect(done.status).toBe(200);
    const after = await done.text();
    expect(after).toContain("Disconnected.");
    expect(ids(after)).toHaveLength(2);
    const answers = [(await tool(first.access_token, "whoami")).status, (await tool(second.access_token, "whoami")).status];
    expect(answers.sort()).toEqual([200, 401]);
    expect((await browser.get("/")).status).toBe(200);
  });

  it("nobody ends another person's connection by naming it; an install admin sees and ends them from Admin", async () => {
    const app = await connect("ana@example.com");
    await registry().setRole("ana@example.com", INSTALL, "dan@example.com", "member");
    const ana = await webSignIn("ana@example.com");
    const session = ids(await (await ana.browser.get("/account/connections")).text()).find(Boolean)!;
    const dan = await webSignIn("dan@example.com");
    const own = await dan.browser.submit("/account/connections", "/account/connections", { do: "disconnect", session });
    expect(await own.text()).toContain("Already gone.");
    expect((await dan.browser.get(`/admin/connections?member=${encodeURIComponent(await memberId("ana@example.com"))}`)).status).toBe(403);
    expect((await tool(app.access_token, "whoami")).status).toBe(200);
    // Ana is the install admin (first to sign in): she opens Dan's list from People.
    const people = await (await ana.browser.get("/admin/people")).text();
    const danPage = `/admin/connections?member=${encodeURIComponent(await memberId("dan@example.com"))}`;
    expect(people).toContain(`href="${danPage.replace(/&/g, "&#38;")}"`);
    const list = await (await ana.browser.get(danPage)).text();
    expect(list).toContain("Connected apps of dan@example.com");
    const out = await ana.browser.submit(danPage, danPage, { do: "everywhere" });
    expect(await out.text()).toContain("dan@example.com is signed out everywhere.");
    expect((await dan.browser.get("/")).status).toBe(303);
    expect((await tool(app.access_token, "whoami")).status).toBe(200);
  });

  it("signing out everywhere ends every session at once, this browser included", async () => {
    const app = await connect("ana@example.com");
    const phone = await webSignIn("ana@example.com");
    const { browser } = await webSignIn("ana@example.com");
    const grants = await grantKeys();
    const res = await browser.submit("/account/connections", "/account/connections", { do: "everywhere" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/signing-out");
    expect((await tool(app.access_token, "whoami")).status).toBe(401);
    expect((await phone.browser.get("/")).status).toBe(303);
    expect((await browser.get("/")).status).toBe(303);
    expect(grants.length).toBeGreaterThan(0);
    expect(await grantKeys()).toEqual([]);
  });

  it("an install admin allows an app's address in Settings, on the record; anyone else can't", async () => {
    const ana = await webSignIn("ana@example.com");
    await registry().setRole("ana@example.com", INSTALL, "dan@example.com", "member");
    const settings = await (await ana.browser.get("/admin/settings")).text();
    for (const h of ["claude.ai", "claude.com", "chatgpt.com", "client.test"]) expect(settings).toContain(`<code>${h}</code>`);
    const bad = await ana.browser.submit("/admin/settings", "/admin/settings", { do: "add_host", host: "https://x.example/cb" });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain("Give a host name only");
    const added = await ana.browser.submit("/admin/settings", "/admin/settings", { do: "add_host", host: " LocalHost " });
    expect(await added.text()).toContain("<code>localhost</code>");
    const removed = await ana.browser.submit("/admin/settings", "/admin/settings", { do: "remove_host", host: "client.test" });
    expect(await removed.text()).not.toContain("<code>client.test</code>");
    const audit = await (await ana.browser.get("/admin/audit")).text();
    expect(audit).toContain("let AI apps at <strong>localhost</strong> connect");
    expect(audit).toContain("stopped AI apps at <strong>client.test</strong> connecting");
    const dan = await webSignIn("dan@example.com");
    expect((await dan.browser.get("/admin/settings")).status).toBe(403);
  });
});
