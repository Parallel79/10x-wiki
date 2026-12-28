/**
 * S6 forms through the whole Worker: every form that changes something is
 * refused unless it comes from our own pages (Origin, or Sec-Fetch-Site:
 * same-origin) and carries the session's form token; nothing it carries
 * reaches the logs. (The editor's script is a static asset, which this
 * runtime doesn't serve; scripts/test/build-assets.test.ts checks the
 * build, and its content type is checked under wrangler dev.)
 */
import { env, createExecutionContext, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions } from "@10x-wiki/adapter-member-registry";
import { createCore, type Core } from "@10x-wiki/core";
import type { Identity, Principal } from "@10x-wiki/interfaces";
import type { Env } from "./env";
import { formToken, MAX_FORM_BYTES, sameToken } from "./web";
import { createWorker } from "./worker";

const e = env as Env;
const ORIGIN = "https://wiki.test";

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
const call = (path: string, init: RequestInit = {}) =>
  worker.fetch!(new Request(new URL(path, ORIGIN), { redirect: "manual", ...init }) as Request<unknown, IncomingRequestCfProperties>, e, createExecutionContext());

class Browser {
  jar = new Map<string, string>();
  async get(path: string) {
    return this.store(await call(path, { headers: this.header() }));
  }
  async post(path: string, body: string, headers: Record<string, string> = {}) {
    return this.store(await call(path, { method: "POST", body, headers: this.header({ "content-type": "application/x-www-form-urlencoded", ...headers }) }));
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
  const browser = new Browser();
  const start = await browser.get("/sign-in/start");
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const back = await browser.get(`/callback?code=email:${encodeURIComponent(email)}&state=${encodeURIComponent(state)}`);
  const done = new URL(back.headers.get("location")!);
  await browser.get(done.pathname + done.search);
  expect(browser.jar.get("__Host-wiki")).toBeTruthy();
  return browser;
}

const ana: Principal = { type: "person", id: "ana@example.com", email: "ana@example.com" }; // install admin (INSTALL_ADMINS in vitest config)
const tokenIn = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)![1]!;

async function seed() {
  const core: Core = createCore({
    version: "t",
    identity: fakeIdentity(async () => 0),
    permissions: registryPermissions(e.MEMBERS, e.INSTALL_ADMINS),
    storage: new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES }),
    search: durableSearch(e.SEARCH),
    coordination: durableCoordination(e.LOCKS),
    audit: registryAudit(e.MEMBERS),
  });
  await core.admit(ana);
  const { bundle } = await core.createBundle(ana, { name: `Leadership ${Math.random().toString(36).slice(2, 7)}`, description: "Decisions.", audience: "Leaders", firstAdmin: ana.email });
  const page = '---\ntype: note\ntitle: "Pricing"\ndescription: "What we charge."\nsources:\n  - raw/board.md\norigin: sync\ngenerated: { by: "/sync", at: "2026-12-04" }\n---\n\nWe charge per seat.\n';
  const saved = await core.save(
    ana,
    { bundle: bundle.id, summary: "sync: Board", sourceId: "doc:b1", changes: [{ path: "raw/board.md", content: "Notes.", baseRevision: null }, { path: "memory/pricing.md", content: page, baseRevision: null }] },
    { trigger: "ai" },
  );
  return { core, b: bundle.id, revision: saved.revisions["memory/pricing.md"]!, change: saved.changeId };
}

const b = (id: string, rest = "") => `/b/${encodeURIComponent(id)}${rest}`;

describe("forms that change something: origin and form token (spec 7.1)", () => {
  beforeEach(async () => {
    await reset();
  });

  it("every POST route refuses a missing or wrong token, another site, no origin at all, and a non-form body; nothing changes", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    const token = tokenIn(await (await browser.get("/admin/people")).text());
    const other = tokenIn(await (await (await signIn("bo@example.com")).get("/admin/people")).text()); // a real token, of another session
    const routes: [string, Record<string, string>][] = [
      [b(s.b, "/edit/memory/pricing.md"), { base: s.revision, title: "Hacked", description: "x", summary: "", body_json: JSON.stringify("hacked") }],
      [b(s.b, "/new"), { title: "Hacked", description: "x", kind: "note", file: "", body_json: JSON.stringify("hacked") }],
      [b(s.b, "/delete/memory/pricing.md"), { base: s.revision }],
      [b(s.b, `/undo/${encodeURIComponent(s.change)}`), {}],
      [b(s.b, "/remove/raw/board.md"), {}],
      [b(s.b, "/members"), { do: "add", email: "bo@example.com", role: "admin" }],
      ["/admin/people", { do: "invite", email: "mallory@example.com", install_role: "admin" }],
      ["/admin/bundles/new", { name: "Hacked", description: "x", audience: "x", first_admin: ana.email }],
    ];
    const before = {
      page: (await s.core.read(ana, s.b, "memory/pricing.md")).revision,
      changes: (await s.core.changes(ana, { bundles: [s.b] })).changes.length,
      audit: (await s.core.auditLog(ana)).entries.length,
      bundles: (await s.core.allBundles(ana)).length,
    };
    const attacks: [string, (form: Record<string, string>) => [string, Record<string, string>]][] = [
      ["no token", (f) => [new URLSearchParams(f).toString(), { origin: ORIGIN }]],
      ["a wrong token", (f) => [new URLSearchParams({ ...f, csrf: "x".repeat(43) }).toString(), { origin: ORIGIN }]],
      ["another session's token", (f) => [new URLSearchParams({ ...f, csrf: other }).toString(), { origin: ORIGIN }]],
      ["another site's Origin", (f) => [new URLSearchParams({ ...f, csrf: token }).toString(), { origin: "https://evil.test" }]],
      ["a cross-site fetch without Origin", (f) => [new URLSearchParams({ ...f, csrf: token }).toString(), { "sec-fetch-site": "cross-site" }]],
      ["no Origin and no Sec-Fetch-Site", (f) => [new URLSearchParams({ ...f, csrf: token }).toString(), {}]],
      ["Origin: null from another site (a sandboxed frame)", (f) => [new URLSearchParams({ ...f, csrf: token }).toString(), { origin: "null", "sec-fetch-site": "cross-site" }]],
      ["Origin: null and no Sec-Fetch-Site", (f) => [new URLSearchParams({ ...f, csrf: token }).toString(), { origin: "null" }]],
      ["a body that isn't a form", (f) => [JSON.stringify({ ...f, csrf: token }), { origin: ORIGIN, "content-type": "application/json" }]],
    ];
    for (const [path, form] of routes) {
      for (const [what, attack] of attacks) {
        const [body, headers] = attack(form);
        const res = await browser.post(path, body, headers);
        expect([path, what, res.status]).toEqual([path, what, 403]);
        expect(await res.text()).toContain("This form can&#39;t be sent");
      }
    }
    expect({
      page: (await s.core.read(ana, s.b, "memory/pricing.md")).revision,
      changes: (await s.core.changes(ana, { bundles: [s.b] })).changes.length,
      audit: (await s.core.auditLog(ana)).entries.length,
      bundles: (await s.core.allBundles(ana)).length,
    }).toEqual(before);

    // The same form from our own page goes through: with Origin, with only Sec-Fetch-Site: same-origin, or with Origin: null and Sec-Fetch-Site: same-origin.
    const ok = await browser.post(routes[0]![0], new URLSearchParams({ ...routes[0]![1], title: "Pricing", csrf: token }).toString(), { origin: ORIGIN });
    expect(ok.status).toBe(303);
    const rev = (await s.core.read(ana, s.b, "memory/pricing.md")).revision;
    const ok2 = await browser.post(routes[0]![0], new URLSearchParams({ ...routes[0]![1], base: rev, title: "Pricing", body_json: JSON.stringify("\nSecond.\n"), csrf: token }).toString(), { "sec-fetch-site": "same-origin" });
    expect(ok2.status).toBe(303);
    expect((await s.core.read(ana, s.b, "memory/pricing.md")).content).toMatch(/\n---\n\nSecond\.\n$/);
    // What Chrome sends from our own page under Referrer-Policy: no-referrer (found taking the S6 screenshots).
    const rev2 = (await s.core.read(ana, s.b, "memory/pricing.md")).revision;
    const ok3 = await browser.post(routes[0]![0], new URLSearchParams({ ...routes[0]![1], base: rev2, title: "Pricing", body_json: JSON.stringify("\nThird.\n"), csrf: token }).toString(), { origin: "null", "sec-fetch-site": "same-origin" });
    expect(ok3.status).toBe(303);
  });

  it("refuses a form bigger than the limit before reading it", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    const res = await browser.post(b(s.b, "/edit/memory/pricing.md"), "csrf=x", { origin: ORIGIN, "content-length": String(MAX_FORM_BYTES + 1) });
    expect(res.status).toBe(413);
  });

  it("a GET-only page refuses a POST without reading it", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    const res = await browser.post(b(s.b, "/history"), "x=1", { origin: ORIGIN });
    expect(res.status).toBe(405);
  });

  it("each sign-in gets its own form token; sessions from before S6 (no token) must sign in again", async () => {
    const one = tokenIn(await (await (await signIn(ana.email)).get("/admin/people")).text());
    const two = tokenIn(await (await (await signIn(ana.email)).get("/admin/people")).text());
    expect(one).not.toBe(two);
    expect(one.length).toBeGreaterThanOrEqual(43);
    expect(formToken({ type: "person", id: "a", email: "a", via: "web" })).toBeNull();
    expect(formToken({ via: "web", csrf: "short" })).toBeNull();
    expect(formToken({ via: "web", csrf: one })).toBe(one);
    expect(sameToken(one, one)).toBe(true);
    expect(sameToken(one, two)).toBe(false);
    expect(sameToken(one, one.slice(0, -1))).toBe(false);
  });
});

describe("no content or tokens in logs (spec 7.1)", () => {
  const lines: string[] = [];
  beforeEach(async () => {
    await reset();
    lines.length = 0;
    for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
  });
  afterEach(() => vi.restoreAllMocks());

  it("saving, inviting, a refused form and a stale save log codes only", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    const session = browser.jar.get("__Host-wiki")!;
    const token = tokenIn(await (await browser.get("/admin/people")).text());
    const secret = "SECRET-PAGE-TEXT-7f3a";
    const post = (path: string, form: Record<string, string>, headers: Record<string, string> = { origin: ORIGIN }) => browser.post(path, new URLSearchParams({ csrf: token, ...form }).toString(), headers);
    expect((await post(b(s.b, "/edit/memory/pricing.md"), { base: s.revision, title: "Pricing", description: "What we charge.", summary: secret, body_json: JSON.stringify(`\n${secret}\n`) })).status).toBe(303);
    expect((await post(b(s.b, "/edit/memory/pricing.md"), { base: s.revision, title: "Pricing", description: "x", summary: "", body_json: JSON.stringify(secret) })).status).toBe(409);
    const invited = await post("/admin/people", { do: "invite", email: "secret.person@example.com", install_role: "member" });
    expect(invited.status).toBe(200);
    expect(await invited.text()).toContain("They sign in with that email.</p>"); // no promise of a code (PAR-93)
    expect((await post(b(s.b, "/edit/memory/pricing.md"), { body_json: JSON.stringify(secret) }, { origin: "https://evil.test" })).status).toBe(403);
    expect(lines.some((l) => l.includes("web_form_refused"))).toBe(true);
    for (const line of lines) {
      for (const leak of [secret, "secret.person", token, session, ana.email, "memory/pricing.md", s.b]) expect(line).not.toContain(leak);
    }
  });
});
