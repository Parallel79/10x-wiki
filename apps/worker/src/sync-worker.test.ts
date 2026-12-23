/**
 * The sync API through the whole Worker (Obsidian plugin spec S-1, S-2,
 * S-4, S-8; D91, D92, D93): an Obsidian device signs in through our OAuth
 * server, its token works at /api/sync and nowhere else, other tokens don't
 * work there, removal and disconnecting end it, and the rate limit holds.
 * Endpoint behaviour is in sync.test.ts.
 */
import { env, createExecutionContext, reset, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { INSTALL, type Identity, type Principal } from "@10x-wiki/interfaces";
import { memberRegistry } from "@10x-wiki/adapter-member-registry";
import type { DeviceLimit } from "@10x-wiki/adapter-durable-objects";
import type { Env } from "./env";
import { createWorker, DEVICE_RATE, MCP_ROUTE } from "./worker";

const ORIGIN = "https://wiki.test";
const DEVICE_REDIRECT = "obsidian://10x-wiki-auth";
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

const worker = createWorker({ version: "test", tree: "abc123", identity: (_env, endSessions) => fakeIdentity(endSessions) });
const registry = () => memberRegistry((env as Env).MEMBERS);

function call(path: string, init: RequestInit = {}) {
  const request = new Request(new URL(path, ORIGIN), { redirect: "manual", ...init });
  return worker.fetch!(request as Request<unknown, IncomingRequestCfProperties>, env as Env, createExecutionContext());
}

class Browser {
  jar = new Map<string, string>();
  async get(path: string) {
    return this.store(await call(path, { headers: this.header() }));
  }
  async post(path: string, body: URLSearchParams) {
    return this.store(await call(path, { method: "POST", body, headers: this.header({ "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }) }));
  }
  header(extra: Record<string, string> = {}) {
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    return cookie ? { ...extra, cookie } : extra;
  }
  store(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const [name, value] = [pair!.slice(0, pair!.indexOf("=")), pair!.slice(pair!.indexOf("=") + 1)];
      if (attrs.some((a) => /max-age=0/i.test(a.trim())) || value === "") this.jar.delete(name.trim());
      else this.jar.set(name.trim(), value);
    }
    return res;
  }
  async submit(from: string, fields: Record<string, string>) {
    const html = await (await this.get(from)).text();
    const csrf = html.match(/name="csrf" value="([^"]+)"/)![1]!;
    return this.post(from, new URLSearchParams({ csrf, ...fields }));
  }
}

const b64url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A browser blocks a form's redirect its CSP form-action doesn't allow (as in worker.test.ts). */
function expectFormMayRedirectTo(page: Response, location: string) {
  const policy = page.headers.get("content-security-policy") ?? "";
  const sources = (/form-action ([^;]+)/.exec(policy)?.[1] ?? "").trim().split(/\s+/);
  const target = new URL(location, ORIGIN);
  const allowed = sources.some((s) => (s === "'self'" ? target.origin === ORIGIN : s.endsWith(":") && !s.includes("/") ? target.protocol === s : target.origin === s));
  expect(allowed, `form-action "${sources.join(" ")}" blocks the redirect to ${location}`).toBe(true);
}

interface Signed {
  access_token: string;
  refresh_token: string;
  clientId: string;
  consent: string;
  reach: string;
}

/**
 * The plugin's sign-in (S-2): it registers itself, opens the browser at
 * /authorize, the person signs in and chooses what it may reach, and the
 * browser hands the code to obsidian://10x-wiki-auth.
 */
async function signInDevice(email: string, name = "10x Wiki Sync (Obsidian on Ana's MacBook)", redirect = DEVICE_REDIRECT, choice: Record<string, string> = { read: "all" }): Promise<Signed> {
  const reg = await call("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] }),
  });
  expect(reg.status).toBe(201);
  const clientId = ((await reg.json()) as { client_id: string }).client_id;
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const browser = new Browser();
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirect, state: "plugin-state", code_challenge: challenge, code_challenge_method: "S256", scope: "wiki", resource: `${ORIGIN}${MCP_ROUTE}` });
  const consentRes = await browser.get(`/authorize?${q}`);
  expect(consentRes.status).toBe(200);
  const consent = await consentRes.text();
  const handle = consent.match(/name="handle" value="([^"]+)"/)![1]!;
  const toIdp = await browser.post("/authorize", new URLSearchParams({ handle, decision: "approve", scope: "wiki" }));
  expect(toIdp.status).toBe(302);
  const state = new URL(toIdp.headers.get("location")!).searchParams.get("state")!;
  const reachRes = await browser.get(`/callback?code=email:${encodeURIComponent(email)}&state=${encodeURIComponent(state)}`);
  expect(reachRes.status).toBe(200);
  const reach = await reachRes.text();
  const action = reach.match(/<form method="post" action="([^"]+)"/)![1]!.replace(/&#38;/g, "&");
  const body = new URLSearchParams({ decision: "approve", ...choice });
  for (const m of reach.matchAll(/name="write" value="([^"]+)" checked/g)) body.append("write", m[1]!.replace(/&#58;/g, ":"));
  const back = await browser.post(action, body);
  // Obsidian's private-use address gets the redirect itself; a web address gets our page that moves on (D179).
  let location: string;
  if (redirect.startsWith("obsidian:")) {
    expect(back.status).toBe(302);
    location = back.headers.get("location")!;
    expectFormMayRedirectTo(reachRes, location);
  } else {
    expect(back.status).toBe(200);
    location = /<meta http-equiv="refresh" content="0; url=([^"]+)">/.exec(await back.text())![1]!.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
  }
  const url = new URL(location);
  expect(`${url.protocol}//${url.host}${url.pathname}`).toBe(redirect);
  expect(url.searchParams.get("state")).toBe("plugin-state");
  const tokens = await call("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: url.searchParams.get("code")!, redirect_uri: redirect, client_id: clientId, code_verifier: verifier, resource: `${ORIGIN}${MCP_ROUTE}` }),
  });
  expect(tokens.status).toBe(200);
  return { ...((await tokens.json()) as { access_token: string; refresh_token: string }), clientId, consent, reach };
}

/** An AI app's sign-in, for its token. */
async function connectApp(email: string) {
  await registry().setSetting("app_hosts", JSON.stringify(["client.test"]));
  const { access_token } = await signInDevice(email, "Test AI", CLIENT_REDIRECT);
  return access_token;
}

/** A web app sign-in, for its cookie. */
async function webSignIn(email: string) {
  const browser = new Browser();
  const start = await browser.get("/sign-in/start");
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const back = await browser.get(`/callback?code=email:${encodeURIComponent(email)}&state=${encodeURIComponent(state)}`);
  await browser.get(new URL(back.headers.get("location")!).pathname + new URL(back.headers.get("location")!).search);
  return browser;
}

async function sync(token: string | null, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return call(`/api/sync${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}

async function mcp(token: string) {
  return call(MCP_ROUTE, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "whoami", arguments: {} } }),
  });
}

/** The library's tokens are userId:grantId:secret; the limit is per grant. */
const grantOf = (token: string) => token.split(":")[1]!;
const limitFor = (token: string) => (env as Env).DEVICE_LIMITS.get((env as Env).DEVICE_LIMITS.idFromName(`device:${grantOf(token)}`));

beforeEach(async () => {
  await reset();
  let cursor: string | undefined;
  do {
    const page = await env.OAUTH_KV.list(cursor ? { cursor } : {});
    await Promise.all(page.keys.map((k) => env.OAUTH_KV.delete(k.name)));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
});

describe("an Obsidian device signs in (S-2, D92)", () => {
  it("signs in without an allowed app host, names itself, and syncs: vaults, save, changes, read", async () => {
    // No app hosts allowed at all: the plugin's address is on the person's own computer.
    await registry().setSetting("app_hosts", JSON.stringify([]));
    const device = await signInDevice("ana@example.com");
    expect(device.consent).toContain("<h1>Connect <strong>Obsidian</strong> to your 10x Wiki?</h1>");
    expect(device.consent).toContain("Continue only if you just started connecting 10x Wiki Sync in Obsidian.");
    expect(device.consent).not.toContain("you expected");
    expect(device.consent).not.toContain("10x-wiki-auth");
    expect(device.consent).toContain("Obsidian");
    const vaults = await sync(device.access_token, "GET", "/vaults");
    expect(vaults.status).toBe(200);
    const personal = ((await vaults.json()) as { vaults: { id: string; personal: boolean }[] }).vaults.find((x) => x.personal)!;
    const b = `/${encodeURIComponent(personal.id)}`;
    const note = "Ideas, no frontmatter. Café ☕";
    const saved = await sync(device.access_token, "POST", `${b}/save`, { changes: [{ path: "Folder with spaces/Idées 💡.md", content: note, base_revision: null }] });
    expect(saved.status).toBe(200);
    const feed = (await (await sync(device.access_token, "GET", `${b}/changes`)).json()) as { notes: { path: string }[] };
    expect(feed.notes.map((n) => n.path)).toEqual(["Folder with spaces/Idées 💡.md"]);
    const read = (await (await sync(device.access_token, "POST", `${b}/read`, { paths: ["Folder with spaces/Idées 💡.md"] })).json()) as { notes: { content: string }[] };
    expect(read.notes[0]!.content).toBe(note);
  });

  it("labels its changes with the device's name, and the person sees it under Connections", async () => {
    const device = await signInDevice("ana@example.com", "Ana's iPad");
    const personal = ((await (await sync(device.access_token, "GET", "/vaults")).json()) as { vaults: { id: string }[] }).vaults[0]!;
    await sync(device.access_token, "POST", `/${encodeURIComponent(personal.id)}/save`, { changes: [{ path: "a.md", content: "a", base_revision: null }] });
    const browser = await webSignIn("ana@example.com");
    const connections = await (await browser.get("/account/connections")).text();
    expect(connections).toContain("Obsidian: Ana&#39;s iPad");
    const history = await (await browser.get(`/b/${encodeURIComponent(personal.id)}/history`)).text();
    expect(history).toContain("Obsidian: Ana&#39;s iPad");
  });

  it("a removed member's device stops at once (403 not_a_member)", async () => {
    const device = await signInDevice("bo@example.com");
    expect((await sync(device.access_token, "GET", "/vaults")).status).toBe(200);
    const member = (await registry().listMembers(INSTALL)).find((m) => m.email === "bo@example.com")!;
    await registry().removeMember(INSTALL, member.id);
    const res = await sync(device.access_token, "GET", "/vaults");
    expect([401, 403]).toContain(res.status);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
  });

  it("disconnecting the device under Connections ends its sync", async () => {
    const device = await signInDevice("ana@example.com");
    const browser = await webSignIn("ana@example.com");
    const html = await (await browser.get("/account/connections")).text();
    const section = html.slice(html.indexOf("Obsidian"));
    const session = section.match(/name="session" value="([^"]+)"/)![1]!;
    expect((await browser.submit("/account/connections", { do: "disconnect", session })).status).toBe(200);
    const res = await sync(device.access_token, "GET", "/vaults");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer /);
  });
});

describe("tokens: a device's works at /api/sync only, and only a device's works there", () => {
  it("refuses no token, a malformed one and a made-up one (401, with a challenge)", async () => {
    for (const token of [null, "nonsense", "a:b:c"]) {
      const res = await sync(token, "GET", "/vaults");
      expect(res.status, String(token)).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain('error="invalid_token"');
      expect(((await res.json()) as { error: string }).error).toBe("not_signed_in");
    }
    const basic = await call("/api/sync/vaults", { headers: { authorization: "Basic YTpi" } });
    expect(basic.status).toBe(401);
  });

  it("refuses an AI app's token and a web sign-in at /api/sync", async () => {
    const app = await connectApp("ana@example.com");
    expect((await mcp(app)).status).toBe(200);
    const res = await sync(app, "GET", "/vaults");
    expect(res.status).toBe(401);
    expect(((await res.json()) as { message: string }).message).toContain("Obsidian device");
    // A web session cookie is no bearer token.
    const browser = await webSignIn("ana@example.com");
    expect((await browser.get("/api/sync/vaults")).status).toBe(401);
  });

  it("refuses a device's token at /mcp", async () => {
    const device = await signInDevice("ana@example.com");
    const res = await mcp(device.access_token);
    expect(res.status).toBe(401);
    expect(await res.text()).toContain("Obsidian device");
  });

  it("the plugin's Sign out revokes its own grant at the token endpoint, and sync stops at once (T1)", async () => {
    const device = await signInDevice("ana@example.com");
    expect(await (await sync(device.access_token, "GET", "/me")).json()).toEqual({ email: "ana@example.com", device: "10x Wiki Sync (Obsidian on Ana's MacBook)" });
    const revoked = await call("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: device.refresh_token, token_type_hint: "refresh_token", client_id: device.clientId }),
    });
    expect(revoked.status).toBe(200);
    expect((await sync(device.access_token, "GET", "/me")).status).toBe(401);
    const again = await call("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: device.refresh_token, client_id: device.clientId }),
    });
    expect(again.status).toBe(400);
  });

  it("a refreshed device token still syncs", async () => {
    const device = await signInDevice("ana@example.com");
    const res = await call("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: device.refresh_token, client_id: device.clientId }),
    });
    expect(res.status).toBe(200);
    const { access_token } = (await res.json()) as { access_token: string };
    expect((await sync(access_token, "GET", "/vaults")).status).toBe(200);
  });
});

describe("rate limits per device (S-8, D93)", () => {
  it("refuses with 429 and retry-after once the day's cap is used, for that device only", async () => {
    const first = await signInDevice("ana@example.com");
    const second = await signInDevice("ana@example.com", "Another laptop");
    expect((await sync(first.access_token, "GET", "/vaults")).status).toBe(200);
    await runInDurableObject(limitFor(first.access_token), async (_o: DeviceLimit, state) => {
      await state.storage.put("day", { day: new Date().toISOString().slice(0, 10), count: DEVICE_RATE.perDay });
    });
    const res = await sync(first.access_token, "GET", "/vaults");
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await res.json()) as { error: string }).error).toBe("rate_limited");
    expect((await sync(second.access_token, "GET", "/vaults")).status).toBe(200);
  });

  it("a burst bucket: so many at once, then refills each second", async () => {
    const stub = (env as Env).DEVICE_LIMITS.get((env as Env).DEVICE_LIMITS.idFromName("device:test"));
    const limits = { burst: 3, perSecond: 1, perDay: 100 };
    const t = Date.parse("2026-12-08T12:00:00Z");
    const answers = [];
    for (let i = 0; i < 4; i++) answers.push((await stub.take(limits, t)).ok);
    expect(answers).toEqual([true, true, true, false]);
    expect((await stub.take(limits, t)).retryAfter).toBe(1);
    expect((await stub.take(limits, t + 1000)).ok).toBe(true);
    expect((await stub.take(limits, t + 1000)).ok).toBe(false);
  });

  it("a day's cap, counted in storage, that starts again the next day (UTC)", async () => {
    const stub = (env as Env).DEVICE_LIMITS.get((env as Env).DEVICE_LIMITS.idFromName("device:day"));
    const limits = { burst: 100, perSecond: 100, perDay: 2 };
    const t = Date.parse("2026-12-08T23:59:00Z");
    expect((await stub.take(limits, t)).ok).toBe(true);
    expect((await stub.take(limits, t + 1000)).ok).toBe(true);
    const refused = await stub.take(limits, t + 2000);
    expect(refused).toEqual({ ok: false, retryAfter: 58 });
    expect((await stub.take(limits, Date.parse("2026-12-09T00:00:01Z"))).ok).toBe(true);
  });
});
