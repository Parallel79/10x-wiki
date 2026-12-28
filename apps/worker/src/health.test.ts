/**
 * S8: the doctor (Admin → Health). Core's checks on both adapter sets; each
 * of the host's checks failing on purpose, with its plain-words fix; the
 * deeper sign-in check against a fake Cloudflare, one drift at a time; the
 * version feed; and the page itself through the whole Worker: install
 * admins only, cross-site protection on the token form, the token never in
 * a page or a log, the update notice and the version in the footer.
 */
import { env, createExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { API_BASE, FakeCloudflare } from "@10x-wiki/adapter-cloudflare-api";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions } from "@10x-wiki/adapter-member-registry";
import { compareVersions, createCore, type Core, type HealthReport, type HostCheck, type Principal } from "@10x-wiki/core";
import { INSTALL, type Audit, type Identity, type Permissions, type Storage, type StorageContext } from "@10x-wiki/interfaces";
import type { Env } from "./env";
import { accessChecks, FEED_KEY, hostChecks, latestVersion, secrets } from "./ops";
import { createWorker } from "./worker";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin
const dan = person("dan"); // install member

const identity: Identity = {
  provider: "test",
  signInUrl: () => "",
  completeSignIn: async () => sam,
  principal: () => null,
  revoke: async () => 0,
  storageCredential: async () => null,
};

/** Bundles made by this test only (the Artifacts namespace is shared). */
function scoped(inner: Storage): Storage {
  const mine = new Set<string>();
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === "listBundles") return async (ctx: StorageContext) => (await target.listBundles(ctx)).filter((b) => mine.has(b.id));
      if (prop === "createBundle")
        return async (ctx: StorageContext, b: Parameters<Storage["createBundle"]>[1]) => {
          const made = await target.createBundle(ctx, b);
          mine.add(made.id);
          return made;
        };
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

type Made = { storage: Storage; permissions: Permissions; audit: Audit };
const adapters: [string, () => Made][] = [
  ["memory", () => ({ storage: new MemoryStorage(), permissions: new MemoryPermissions(), audit: new MemoryAudit() })],
  [
    "artifacts + durable objects + member registry",
    () => ({ storage: scoped(new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES })), permissions: registryPermissions(e.MEMBERS, ""), audit: registryAudit(e.MEMBERS) }),
  ],
];

let clock = Date.parse("2026-12-05T09:00:00Z");
const now = () => new Date(clock);
const DAY = 24 * 3600 * 1000;

async function install(made: Made, version = "0.2.0") {
  const core: Core = createCore({ version, identity, ...made, search: new MemorySearch(), coordination: new MemoryCoordination(), now });
  const ctx = { principal: sam, credential: null };
  await made.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  await made.permissions.setRole(ctx, INSTALL, dan.email, "member");
  return core;
}

const input = (o: { host?: HostCheck[]; latest?: string | null; link?: string | null; fromGit?: boolean } = {}) => ({
  host: o.host ?? [],
  latestVersion: async () => (o.latest === undefined ? "0.2.0" : o.latest),
  updateLink: o.link === undefined ? "https://installer.test/update" : o.link,
  ...(o.fromGit ? { fromGit: true } : {}),
});
const item = (r: HealthReport, id: string) => r.items.find((i) => i.id === id)!;

for (const [name, make] of adapters) {
  describe(`core's checks (${name})`, () => {
    it("only an install admin may run them", async () => {
      const core = await install(make());
      await expect(core.health(dan, input())).rejects.toMatchObject({ name: "Refused" });
      await expect(core.updateNotice(dan, "9.9.9", null)).rejects.toMatchObject({ name: "Refused" });
    });

    it("a healthy install: the member list, a storage test save, the version; no download yet is a warning with its fix", async () => {
      const core = await install(make());
      const r = await core.health(sam, input());
      expect(item(r, "registry")).toMatchObject({ status: "ok" });
      expect(item(r, "registry").detail).toMatch(/2 members, 1 install admin/);
      expect(item(r, "storage")).toMatchObject({ status: "ok", detail: "Storage saved a test file and gave it back." });
      expect(item(r, "version")).toMatchObject({ status: "ok", detail: "This is version 0.2.0, the newest." });
      expect(item(r, "download")).toMatchObject({ status: "warn", fix: "Download everything now, and keep the zip somewhere safe.", fixLink: { href: "/admin/download" } });
      expect(r.overall).toBe("warn");
      // The test save never shows up as a bundle.
      expect((await core.allBundles(sam)).map((b) => b.bundle.name)).not.toContain("doctor");
    });

    it("lists files saved before the name checks, which nobody can open (D-L)", async () => {
      const made = make();
      const core = await install(made);
      expect(item(await core.health(sam, input()), "names")).toMatchObject({ status: "ok", detail: "Every page and source has a name people can read." });
      const { bundle } = await core.createBundle(sam, { name: "Board", description: "Board only.", audience: "Board", firstAdmin: sam.email });
      const meta = { actor: sam.id, onBehalfOf: null, trigger: "ai" as const, time: "2026-12-01T00:00:00.000Z", sourceId: null, summary: "save: before the checks", kind: "save" as const };
      await made.storage.applyChange({ principal: sam, credential: null }, bundle.id, { edits: [{ path: "memory/pric\u200Bing.md", content: "x", baseRevision: null }], meta });
      const names = item(await core.health(sam, input()), "names");
      expect(names.status).toBe("warn");
      expect(names.detail).toContain("Board: memory/pric⟨U+200B⟩ing.md");
      expect(names.fixLink).toEqual({ label: "Open the first", href: `/b/${encodeURIComponent(bundle.id)}/memory/pric%E2%80%8Bing.md` });
    });

    it("the last download: recent is fine, a week old is a warning", async () => {
      const core = await install(make());
      await core.downloadEverything(sam);
      expect(item(await core.health(sam, input()), "download")).toMatchObject({ status: "ok", detail: "The last download was today, by sam@example.com." });
      clock += 8 * DAY;
      expect(item(await core.health(sam, input()), "download")).toMatchObject({ status: "warn", detail: "The last download was 8 days ago, by sam@example.com.", fix: "Download everything now. Once a week is a good habit." });
    });
  });
}

describe("core's checks failing", () => {
  it("storage that can't save: broken, in plain words, with what to do", async () => {
    const made = adapters[0]![1]();
    made.storage.selfTest = async () => {
      throw new Error("Storage isn't answering");
    };
    const r = await (await install(made)).health(sam, input());
    expect(item(r, "storage")).toMatchObject({ status: "fail", detail: "Storage couldn't make a test save (Storage isn't answering). Saving pages will fail too." });
    expect(item(r, "storage").fix).toMatch(/cloudflarestatus\.com/);
    expect(r.overall).toBe("fail");
  });

  it("a member list that doesn't answer, or has no admin", async () => {
    const made = adapters[0]![1]();
    const core = await install(made);
    const real = made.permissions.listMembers.bind(made.permissions);
    made.permissions.listMembers = async () => {
      throw new Error("down");
    };
    expect(item(await core.health(sam, input()), "registry")).toMatchObject({ status: "fail", detail: "The member list (a Durable Object) didn't answer." });
    made.permissions.listMembers = async (ctx, scope) => (await real(ctx, scope)).map((m) => ({ ...m, role: "member" as const }));
    expect(item(await core.health(sam, input()), "registry")).toMatchObject({ status: "fail", detail: "The member list has no install admin." });
  });

  it("the version: a newer one with the update route; no installer; the feed not answering", async () => {
    const core = await install(adapters[0]![1](), "0.1.0");
    expect(item(await core.health(sam, input({ latest: "0.2.0" })), "version")).toMatchObject({
      status: "warn",
      detail: "This is version 0.1.0. Version 0.2.0 is out.",
      fixLink: { label: "Update to 0.2.0", href: "https://installer.test/update" },
    });
    expect(item(await core.health(sam, input({ latest: null, link: null })), "version")).toMatchObject({ status: "skipped", detail: "This is version 0.1.0. It wasn't deployed by the installer, so it can't look up newer versions." });
    expect(item(await core.health(sam, input({ latest: null })), "version")).toMatchObject({ status: "skipped", detail: "This is version 0.1.0. The newest version couldn't be looked up just now." });
    // Built by Cloudflare from a fork on GitHub (Q3): the update is Sync fork.
    expect(item(await core.health(sam, input({ latest: null, link: null, fromGit: true })), "version")).toMatchObject({
      status: "skipped",
      detail: "This is version 0.1.0. Cloudflare builds it from your copy of the 10x Wiki repository on GitHub.",
      fix: "To update: open your copy on GitHub and press Sync fork. Cloudflare builds and deploys it by itself, and it keeps every \u0001one\u0001, member and setting.", // the page fills in the install's word (D75)
      fixLink: null,
    });
    expect(await core.updateNotice(sam, "0.2.0", "https://installer.test/update")).toEqual({ current: "0.1.0", latest: "0.2.0", link: "https://installer.test/update" });
    expect(await core.updateNotice(sam, "0.1.0", null)).toBeNull();
    expect(await core.updateNotice(sam, null, null)).toBeNull();
  });

  it("a check that throws is a failure on the page, never an error page", async () => {
    const core = await install(adapters[0]![1]());
    const r = await core.health(sam, input({ host: [{ id: "x", title: "X", run: () => Promise.reject(new Error("boom")) }] }));
    expect(item(r, "x")).toMatchObject({ status: "fail", detail: "This check couldn't run." });
  });

  it("compares dotted versions", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBe(1);
    expect(compareVersions("0.1.0", "0.1")).toBe(0);
    expect(compareVersions("1.0.0", "1.0.1")).toBe(-1);
    expect(compareVersions("junk", "0.0.0")).toBe(0);
  });
});

// ── The host's checks ──────────────────────────────────────────────────────

const ISSUER = "https://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/abc123";
const configured = { ...e, ACCESS_ISSUER: ISSUER, ACCESS_CLIENT_ID: "abc123", ACCESS_CLIENT_SECRET: "s3cret" } as Env;
const discovery = (o: Record<string, unknown> = {}) =>
  Response.json({ issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorization`, token_endpoint: `${ISSUER}/token`, jwks_uri: `${ISSUER}/jwks`, code_challenge_methods_supported: ["S256"], ...o });
const run = async (checks: HostCheck[], id: string) => checks.find((c) => c.id === id)!.run();

describe("the host's checks, each failing on purpose", () => {
  it("sign-in settings: missing, half there, not an Access address, not matching", () => {
    expect(secrets({ ...e } as Env)).toMatchObject({ status: "fail", fixLink: { href: "/setup" } });
    expect(secrets({ ...e } as Env).detail).toMatch(/missing all three sign-in settings\. Nobody new can sign in\./);
    expect(secrets({ ...configured, ACCESS_CLIENT_SECRET: "" } as Env)).toMatchObject({ status: "fail", detail: expect.stringMatching(/missing ACCESS_CLIENT_SECRET/), fixLink: { href: "/setup?repair=1" } });
    expect(secrets({ ...configured, ACCESS_ISSUER: "https://evil.example/oidc/abc123" } as Env)).toMatchObject({ status: "fail", detail: expect.stringMatching(/isn't a Cloudflare Access address/) });
    expect(secrets({ ...configured, ACCESS_CLIENT_ID: "other" } as Env)).toMatchObject({ status: "fail", detail: expect.stringMatching(/don't belong together/) });
    const ok = secrets(configured);
    expect(ok).toMatchObject({ status: "ok", detail: "The three sign-in settings are in place, for the Cloudflare team “acme”." });
    expect(JSON.stringify(ok)).not.toContain("s3cret");
  });

  it("the sign-in provider: deleted app, down, wrong app, no PKCE, fine; skipped when settings are wrong", async () => {
    const at = (res: () => Response | Promise<Response>) => hostChecks(configured, { release: "0.1.0", fetch: (async () => res()) as typeof fetch });
    expect(await run(at(() => new Response("no", { status: 404 })), "provider")).toMatchObject({ status: "fail", detail: expect.stringMatching(/doesn't know this 10x Wiki's sign-in app any more/), fixLink: { href: "/setup?repair=1" } });
    expect(await run(at(() => new Response("down", { status: 503 })), "provider")).toMatchObject({ status: "fail", detail: expect.stringMatching(/having trouble/) });
    expect(await run(at(() => Promise.reject(new TypeError("network"))), "provider")).toMatchObject({ status: "fail", detail: expect.stringMatching(/didn't answer/) });
    expect(await run(at(() => discovery({ issuer: "https://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/zzz" })), "provider")).toMatchObject({ status: "fail", detail: expect.stringMatching(/different sign-in app/) });
    expect(await run(at(() => discovery({ code_challenge_methods_supported: ["plain"] })), "provider")).toMatchObject({ status: "fail", detail: expect.stringMatching(/PKCE/) });
    expect(await run(at(() => new Response("<html>", { status: 200 })), "provider")).toMatchObject({ status: "fail" });
    expect(await run(at(() => discovery()), "provider")).toMatchObject({ status: "ok" });
    expect(await run(hostChecks({ ...e } as Env, { release: "0.1.0" }), "provider")).toMatchObject({ status: "skipped" });
  });

  it("KV: fine with the real binding; broken; slow to catch up", async () => {
    expect(await run(hostChecks(configured, { release: "x" }), "kv")).toMatchObject({ status: "ok" });
    const broken = { ...configured, OAUTH_KV: { put: () => Promise.reject(new Error("x")) } } as unknown as Env;
    expect(await run(hostChecks(broken, { release: "x" }), "kv")).toMatchObject({ status: "fail", detail: expect.stringMatching(/People can't sign in/) });
    const lagging = { ...configured, OAUTH_KV: { put: async () => {}, get: async () => null, delete: async () => {} } } as unknown as Env;
    expect(await run(hostChecks(lagging, { release: "x" }), "kv")).toMatchObject({ status: "warn" });
  });

  it("Durable Objects: fine with the real binding; broken", async () => {
    expect(await run(hostChecks(configured, { release: "x" }), "durable-objects")).toMatchObject({ status: "ok" });
    const broken = { ...configured, LOCKS: { idFromName: () => ({}), get: () => ({ acquire: () => Promise.reject(new Error("x")) }) } } as unknown as Env;
    expect(await run(hostChecks(broken, { release: "x" }), "durable-objects")).toMatchObject({ status: "fail", detail: expect.stringMatching(/Saving pages will fail/) });
  });

  it("a check that never answers stops at its time limit", async () => {
    const checks = hostChecks(configured, { release: "x", timeoutMs: 50, fetch: (() => new Promise(() => {})) as typeof fetch });
    expect(await run(checks, "provider")).toMatchObject({ status: "fail", detail: "This check got no answer within 0 seconds." });
  });
});

// ── The deeper sign-in check ────────────────────────────────────────────────

const ORIGIN = "https://10x-wiki.acme.workers.dev";
const CHECK = ["access:read", "access_acct:read", "workers_scripts:read", "account_settings:read", "billing:read"];
const TOKEN = "c".repeat(40);

function cloudflare(o: { paid?: boolean; billing?: boolean } = {}) {
  const cf = new FakeCloudflare();
  cf.addAccount("acct1", {
    subdomain: "acme",
    org: { name: "acme", auth_domain: "acme.cloudflareaccess.com" },
    subscriptions: [{ rate_plan: o.paid === false ? { id: "free", public_name: "Free" } : { id: "workers_paid", public_name: "Workers Paid" } }],
  });
  cf.addScript("acct1", "10x-wiki");
  cf.addAccount("acct2", { subdomain: "someone" });
  const otp = { id: "otp1", name: "One-time PIN", type: "onetimepin" };
  const acct = cf.accounts.get("acct1")!;
  acct.idps.push(otp, { id: "gh", name: "GitHub", type: "github" });
  acct.apps.push({
    id: "app1",
    name: "10x Wiki (10x-wiki.acme.workers.dev)",
    type: "saas",
    allowed_idps: ["otp1"],
    auto_redirect_to_identity: true,
    saas_app: { auth_type: "oidc", client_id: "abc123", redirect_uris: [`${ORIGIN}/callback`], scopes: ["openid", "email"], grant_types: ["authorization_code_with_pkce"], allow_pkce_without_client_secret: false },
  });
  cf.addToken(TOKEN, ["acct1"], o.billing === false ? CHECK.filter((p) => !p.startsWith("billing")) : CHECK);
  cf.addToken("o".repeat(40), ["acct2"], CHECK);
  return { cf, app: acct.apps[0]! };
}

async function deep(cf: FakeCloudflare, token = TOKEN) {
  const checks = accessChecks(configured, ORIGIN, token, { release: "x", fetch: cf.fetch as typeof fetch });
  const out: Record<string, { status: string; detail: string; fixLink?: unknown }> = {};
  for (const c of checks) out[c.id] = (await c.run()) as (typeof out)[string];
  return out;
}

describe("the deeper sign-in check, with a read-only token", () => {
  it("an app set up as A3/A4 says so, item by item, with one look at Cloudflare", async () => {
    const { cf } = cloudflare();
    const r = await deep(cf);
    for (const id of ["access-token", "access-app", "access-redirect", "access-scopes", "access-pkce", "access-secret", "access-methods", "access-instant", "plan"]) expect(r[id]?.status, id).toBe("ok");
    expect(cf.calls.filter((c) => c.startsWith("GET /accounts/acct1/access/apps")).length).toBe(1);
    expect(cf.calls.every((c) => c.startsWith("GET "))).toBe(true); // read only
  });

  it("each drift is named, with Repair sign-in as the fix", async () => {
    const cases: [string, (app: ReturnType<typeof cloudflare>["app"]) => void, RegExp][] = [
      ["access-redirect", (a) => (a.saas_app!.redirect_uris = ["https://elsewhere.test/callback"]), /sign-in fails after the email code/],
      ["access-scopes", (a) => (a.saas_app!.scopes = ["openid", "email", "profile", "groups"]), /should ask for openid and email only/],
      ["access-pkce", (a) => (a.saas_app!.grant_types = ["authorization_code"]), /PKCE is off/],
      ["access-secret", (a) => (a.saas_app!.allow_pkce_without_client_secret = true), /anyone could act as this 10x Wiki/],
      ["access-methods", (a) => (a.allowed_idps = []), /Every login method/],
      ["access-methods", (a) => (a.allowed_idps = ["otp1", "gh"]), /other than the emailed code/],
    ];
    for (const [id, drift, says] of cases) {
      const { cf, app } = cloudflare();
      drift(app);
      const r = await deep(cf);
      expect(r[id], id).toMatchObject({ status: "fail", detail: expect.stringMatching(says), fixLink: { href: "/setup?repair=1" } });
    }
    const { cf, app } = cloudflare();
    app.auto_redirect_to_identity = false;
    expect((await deep(cf))["access-instant"]).toMatchObject({ status: "warn" });
  });

  it("the emailed code with Google is right; Google alone, or Google Workspace, isn't (PAR-93)", async () => {
    const secret = "google-client-secret-value";
    const look = async (allowed: string[]) => {
      const { cf, app } = cloudflare();
      const config = { client_secret: secret };
      cf.accounts.get("acct1")!.idps.push({ id: "goog", name: "Google", type: "google", config } as never, { id: "gapps", name: "Google Workspace", type: "google-apps", config } as never);
      Object.assign(app, { allowed_idps: allowed, auto_redirect_to_identity: false });
      const r = await deep(cf);
      expect(JSON.stringify(r)).not.toContain(secret);
      return r;
    };
    const both = await look(["otp1", "goog"]);
    expect(both["access-methods"]).toMatchObject({ status: "ok", detail: "The emailed code (One-time PIN) and Google are offered." });
    expect(both["access-instant"]).toMatchObject({ status: "ok" });
    expect((await look(["goog"]))["access-methods"]).toMatchObject({ status: "fail", detail: expect.stringMatching(/guests can't sign in/), fixLink: { href: "/setup?repair=1" } });
    expect((await look(["otp1", "gapps"]))["access-methods"]).toMatchObject({ status: "fail", detail: expect.stringMatching(/"Google" instead/) });
  });

  it("a deleted app: that one fails, the rest are skipped", async () => {
    const { cf } = cloudflare();
    cf.accounts.get("acct1")!.apps.length = 0;
    const r = await deep(cf);
    expect(r["access-app"]).toMatchObject({ status: "fail", detail: expect.stringMatching(/may have been deleted/) });
    expect(r["access-redirect"]).toMatchObject({ status: "skipped", detail: "Not checked: the sign-in app wasn't found." });
  });

  it("a bad token, or one from another account: said plainly; nothing else checked; the token never in the words", async () => {
    const { cf } = cloudflare();
    const bad = await deep(cf, "x".repeat(40));
    expect(bad["access-token"]).toMatchObject({ status: "fail" });
    expect(bad["access-redirect"]).toMatchObject({ status: "skipped", detail: "Not checked: the token didn't work." });
    expect(JSON.stringify(bad)).not.toContain("x".repeat(20));
    const other = await deep(cf, "o".repeat(40));
    expect(other["access-token"]).toMatchObject({ status: "fail", detail: expect.stringMatching(/can't see this 10x Wiki/) });
    const junk = await deep(cf, "not a token");
    expect(junk["access-token"]).toMatchObject({ status: "fail", detail: expect.stringMatching(/doesn't look like a Cloudflare API token/) });
  });

  it("the Workers plan: Free is broken with the upgrade link; no billing permission is skipped", async () => {
    expect((await deep(cloudflare({ paid: false }).cf)).plan).toMatchObject({ status: "fail", fixLink: { label: "Workers plans" } });
    expect((await deep(cloudflare({ billing: false }).cf)).plan).toMatchObject({ status: "skipped" });
  });
});

// ── The version feed ────────────────────────────────────────────────────────

describe("the newest release, from the installer's feed", () => {
  afterEach(() => e.OAUTH_KV.delete(FEED_KEY));

  it("none without an installer address; read once and kept for six hours; a feed that's down is retried after ten minutes", async () => {
    expect(await latestVersion({ ...e } as Env, { release: "x" })).toBeNull();
    const withInstaller = { ...e, INSTALLER_URL: "https://installer.test" } as Env;
    let answers: (() => Response)[] = [() => Response.json({ version: "0.3.0" })];
    let asked = 0;
    const f = (async (url: string) => {
      asked++;
      expect(url).toBe("https://installer.test/version.json");
      return answers.shift()!();
    }) as typeof fetch;
    let t = 1_000_000_000_000;
    const o = { release: "x", fetch: f, now: () => t };
    expect(await latestVersion(withInstaller, o)).toBe("0.3.0");
    expect(await latestVersion(withInstaller, o)).toBe("0.3.0");
    expect(asked).toBe(1);
    t += 7 * 3600 * 1000;
    answers = [() => new Response("down", { status: 502 })];
    expect(await latestVersion(withInstaller, o)).toBe("0.3.0"); // keeps what it had
    expect(await latestVersion(withInstaller, o)).toBe("0.3.0");
    expect(asked).toBe(2);
    t += 11 * 60 * 1000;
    answers = [() => Response.json({ version: "<script>" })];
    expect(await latestVersion(withInstaller, o)).toBe("0.3.0"); // nonsense isn't a version
    expect(asked).toBe(3);
  });

  it("only an https installer counts", async () => {
    expect(await latestVersion({ ...e, INSTALLER_URL: "javascript:alert(1)" } as Env, { release: "x" })).toBeNull();
    expect(await latestVersion({ ...e, INSTALLER_URL: "http://installer.test" } as Env, { release: "x" })).toBeNull();
  });
});

// ── The page, through the whole Worker ────────────────────────────────────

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

describe("Admin → Health in the web app", () => {
  const { cf } = cloudflare();
  const outgoing = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(API_BASE)) return cf.fetch(url, init);
    if (url === `${ISSUER}/.well-known/openid-configuration`) return discovery();
    if (url === "https://installer.test/version.json") return Response.json({ version: "0.2.0" });
    return new Response("unexpected", { status: 599 });
  }) as typeof fetch;
  const worker = createWorker({ version: "0.1.0", tree: "abc123", identity: (_env, endSessions) => fakeIdentity(endSessions), fetch: outgoing });
  const site = { ...configured, INSTALLER_URL: "https://installer.test" } as Env;
  // Which install the browser talks to; the Git-build test swaps it.
  let host = { worker, site };
  const call = (path: string, init: RequestInit = {}) =>
    host.worker.fetch!(new Request(new URL(path, ORIGIN), { redirect: "manual", ...init }) as Request<unknown, IncomingRequestCfProperties>, host.site, createExecutionContext());

  class Browser {
    jar = new Map<string, string>();
    async get(path: string) {
      return this.store(await call(path, { headers: this.header() }));
    }
    form(path: string, form: Record<string, string>, headers: Record<string, string> = { origin: ORIGIN }) {
      return call(path, { method: "POST", body: new URLSearchParams(form).toString(), headers: this.header({ "content-type": "application/x-www-form-urlencoded", ...headers }) }).then((r) => this.store(r));
    }
    header(extra: Record<string, string> = {}) {
      const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
      return cookie ? { ...extra, cookie } : extra;
    }
    store(res: Response) {
      for (const line of res.headers.getSetCookie()) {
        const [pair, ...attrs] = line.split(";");
        const name = pair!.slice(0, pair!.indexOf("=")).trim();
        const value = pair!.slice(pair!.indexOf("=") + 1);
        if (attrs.some((a) => /max-age=0/i.test(a.trim())) || value === "") this.jar.delete(name);
        else this.jar.set(name, value);
      }
      return res;
    }
  }
  async function signIn(email: string) {
    const b = new Browser();
    const start = await b.get("/sign-in/start");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const back = await b.get(`/callback?code=email:${encodeURIComponent(email)}&state=${encodeURIComponent(state)}`);
    const done = new URL(back.headers.get("location")!);
    await b.get(done.pathname + done.search);
    return b;
  }
  const csrfIn = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)![1]!;

  it("an install admin sees every check in plain words, the version, and the update", async () => {
    const ana = await signIn("ana@example.com"); // INSTALL_ADMINS in the vitest config
    const res = await ana.get("/admin/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    const html = await res.text();
    for (const title of ["Sign-in settings", "Sign-in provider (Cloudflare Access)", "Sign-in session storage (KV)", "Save ordering (Durable Objects)", "Member list", "Storage test save", "Last download", "Version"]) expect(html).toContain(title);
    expect(html).toContain('aria-current="page">Health');
    expect(html).toContain("This is version 0.1.0. Version 0.2.0 is out.");
    expect(html).toContain(`href="https://installer.test/update?site=${encodeURIComponent(ORIGIN)}"`);
    expect(html).toContain('<span class="version">10x Wiki 0.1.0</span>');
    expect(html).toContain("Version 0.2.0 of 10x Wiki is out"); // the notice above admin pages
    expect(html).toContain("Check the sign-in settings in Cloudflare");
    expect(html).not.toContain("s3cret");
  });

  it("an install Cloudflare builds from a fork on GitHub is told to update with Sync fork (Q3)", async () => {
    const git = createWorker({ version: "0.1.0", tree: "abc123", fromGit: true, identity: (_env, endSessions) => fakeIdentity(endSessions), fetch: outgoing });
    host = { worker: git, site: { ...configured } as Env }; // no INSTALLER_URL: not made by the installer
    try {
      const ana = await signIn("ana@example.com");
      const html = await (await ana.get("/admin/health")).text();
      expect(html).toContain("This is version 0.1.0. Cloudflare builds it from your copy of the 10x Wiki repository on GitHub.");
      expect(html).toContain("To update: open your copy on GitHub and press Sync fork.");
      expect(html).not.toContain("wrangler deploy");
      expect(html).not.toContain("installer.test");
    } finally {
      host = { worker, site };
    }
  });

  it("the update notice is on an admin's home page, not a member's; members see the version in the footer", async () => {
    const ana = await signIn("ana@example.com");
    expect(await (await ana.get("/")).text()).toContain("Version 0.2.0 of 10x Wiki is out");
    const admin = await signIn("bo@example.com");
    const page = await admin.get("/admin/people");
    const csrf = csrfIn(await page.text());
    await admin.form("/admin/people", { csrf, do: "invite", email: "mo@example.com", install_role: "member", bundle: "", bundle_role: "" });
    const mo = await signIn("mo@example.com");
    const home = await (await mo.get("/")).text();
    expect(home).not.toContain("of 10x Wiki is out");
    expect(home).toContain("10x Wiki 0.1.0");
    expect((await mo.get("/admin/health")).status).toBe(403);
  });

  it("the deeper check takes the token once: never shown back, never logged", async () => {
    const logs = vi.spyOn(console, "warn");
    const ana = await signIn("ana@example.com");
    const csrf = csrfIn(await (await ana.get("/admin/health")).text());
    const res = await ana.form("/admin/health", { csrf, do: "deep", token: TOKEN });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toMatch(/The token can see this 10x Wiki(&#39;|')s Cloudflare account\./);
    expect(html).toContain("Only the emailed code (One-time PIN) is offered.");
    expect(html).toMatch(/It wasn(&#39;|')t kept: you can delete it in Cloudflare now\./);
    expect(html).not.toContain(TOKEN);
    expect(JSON.stringify(logs.mock.calls)).not.toContain(TOKEN);
    expect((await ana.form("/admin/health", { csrf, do: "deep", token: "" })).status).toBe(400);
    logs.mockRestore();
  });

  it("cross-site protection: another site, no token, a stale token; and members can't post it", async () => {
    const ana = await signIn("ana@example.com");
    const csrf = csrfIn(await (await ana.get("/admin/health")).text());
    const before = cf.calls.length;
    expect((await ana.form("/admin/health", { csrf, do: "deep", token: TOKEN }, { origin: "https://evil.test" })).status).toBe(403);
    expect((await ana.form("/admin/health", { do: "deep", token: TOKEN })).status).toBe(403);
    expect((await ana.form("/admin/health", { csrf: "x".repeat(43), do: "deep", token: TOKEN })).status).toBe(403);
    expect((await ana.form("/admin/health", { csrf, do: "deep", token: TOKEN }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(cf.calls.length).toBe(before); // Cloudflare was never asked
  });
});
