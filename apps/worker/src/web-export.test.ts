/**
 * S7 forms through the whole Worker: Download everything, the clone link
 * and Restore are install-admin pages; every POST is refused unless it
 * comes from our own pages with the session's form token (spec 7.1); the
 * restore upload is capped before it is read; nothing they carry reaches
 * the logs.
 */
import { env, createExecutionContext, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions } from "@10x-wiki/adapter-member-registry";
import { createCore, type Core } from "@10x-wiki/core";
import { openZip } from "@10x-wiki/surface-web";
import type { Identity, Principal } from "@10x-wiki/interfaces";
import type { Env } from "./env";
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
  async post(path: string, body: BodyInit, headers: Record<string, string> = {}) {
    return this.store(await call(path, { method: "POST", body, headers: this.header(headers) }));
  }
  form(path: string, form: Record<string, string>, headers: Record<string, string> = { origin: ORIGIN }) {
    return this.post(path, new URLSearchParams(form).toString(), { "content-type": "application/x-www-form-urlencoded", ...headers });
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
const cy: Principal = { type: "person", id: "cy@example.com", email: "cy@example.com" }; // install member, admin of the bundle
const tokenIn = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)![1]!;
const SECRET = "SECRET-PAGE-TEXT-91c2";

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
  await core.invite(ana, { email: cy.email, installRole: "member" });
  const name = `Leadership ${Math.random().toString(36).slice(2, 7)}`;
  const { bundle } = await core.createBundle(ana, { name, description: "Decisions.", audience: "Leaders", firstAdmin: cy.email });
  const page = `---\ntype: note\ntitle: "Pricing"\ndescription: "What we charge."\nsources:\n  - raw/board.md\norigin: sync\ngenerated: { by: "/sync", at: "2026-12-04" }\n---\n\n${SECRET}\n`;
  await core.save(cy, { bundle: bundle.id, summary: "sync: Board", sourceId: "doc:b1", changes: [{ path: "raw/board.md", content: "Notes.", baseRevision: null }, { path: "memory/pricing.md", content: page, baseRevision: null }] }, { trigger: "ai" });
  return { core, b: bundle.id, name };
}

/** A multipart body the way a browser sends the restore form. */
function multipart(fields: Record<string, string>, zip: Uint8Array | null, boundary = "----wikiTestBoundary7MA4YWxk") {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [k, v] of Object.entries(fields)) parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  if (zip) {
    parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="zip"; filename="backup.zip"\r\nContent-Type: application/zip\r\n\r\n`), zip, enc.encode("\r\n"));
  }
  parts.push(enc.encode(`--${boundary}--\r\n`));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return { body: out, type: `multipart/form-data; boundary=${boundary}` };
}

async function downloadBytes(browser: Browser, token: string) {
  const res = await browser.form("/admin/download", { do: "download", csrf: token });
  expect(res.status).toBe(200);
  return { res, bytes: new Uint8Array(await res.arrayBuffer()) };
}

describe("S7 web: download, clone link, restore", () => {
  beforeEach(async () => {
    await reset();
  });

  it("an install admin downloads everything as a zip; the page then shows the last download; the home page reminds before that", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    const home = await (await browser.get("/")).text();
    expect(home).toContain("Nobody has downloaded a copy of everything yet"); // never downloaded: the reminder
    const pageBefore = await (await browser.get("/admin/download")).text();
    expect(pageBefore).toContain("It includes personal memory banks.");
    expect(pageBefore).toContain("Each download is recorded in the audit log");
    expect(pageBefore).toContain("Nobody has downloaded a copy yet.");
    const token = tokenIn(pageBefore);

    const { res, bytes } = await downloadBytes(browser, token);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="10x-wiki-\d{4}-\d{2}-\d{2}\.zip"$/);
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    const zip = openZip(bytes, { entries: 1000 });
    const m = JSON.parse(await zip.text("manifest.json"));
    expect(m.bundles.map((b: { name: string }) => b.name)).toContain(s.name);
    const folder = m.bundles.find((b: { name: string }) => b.name === s.name).folder;
    expect(await zip.text(`${folder}/memory/pricing.md`)).toContain(SECRET);

    const pageAfter = await (await browser.get("/admin/download")).text();
    expect(pageAfter).toMatch(/Last download.*ana@example\.com/s);
    expect(await (await browser.get("/")).text()).not.toContain("Nobody has downloaded");
    const audit = await (await browser.get("/admin/audit?show=downloads")).text();
    expect(audit).toContain("downloaded everything, personal memory banks included");
  });

  it("other people can't open the pages or use the forms", async () => {
    const s = await seed();
    const browser = await signIn(cy.email);
    const token = tokenIn(await (await browser.get(`/b/${encodeURIComponent(s.b)}/members`)).text());
    for (const path of ["/admin/download", "/admin/restore"]) expect((await browser.get(path)).status).toBe(403);
    expect((await browser.form("/admin/download", { do: "download", csrf: token })).status).toBe(403);
    expect((await browser.form("/admin/download", { do: "clone", bundle: s.b, csrf: token })).status).toBe(403);
    const up = multipart({ csrf: token }, new Uint8Array([0x50, 0x4b, 5, 6]));
    expect((await browser.post("/admin/restore", up.body, { origin: ORIGIN, "content-type": up.type })).status).toBe(403);
    expect((await s.core.auditLog(ana, { actions: ["downloaded", "clone_link", "restored"] })).entries).toEqual([]);
    expect(await (await browser.get("/")).text()).not.toContain("Nobody has downloaded");
  });

  it("every S7 form refuses a missing or wrong token, another site, and no origin; nothing is recorded", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    const token = tokenIn(await (await browser.get("/admin/download")).text());
    const other = tokenIn(await (await (await signIn("bo@example.com")).get("/admin/download")).text());
    const forms: Record<string, string>[] = [{ do: "download" }, { do: "clone", bundle: s.b }];
    const headersFor: [string, string | null, Record<string, string>][] = [
      ["no token", null, { origin: ORIGIN }],
      ["a wrong token", "x".repeat(43), { origin: ORIGIN }],
      ["another session's token", other, { origin: ORIGIN }],
      ["another site's Origin", token, { origin: "https://evil.test" }],
      ["a cross-site fetch without Origin", token, { "sec-fetch-site": "cross-site" }],
      ["no Origin and no Sec-Fetch-Site", token, {}],
    ];
    for (const f of forms) {
      for (const [what, csrf, headers] of headersFor) {
        const res = await browser.form("/admin/download", csrf ? { ...f, csrf } : f, headers);
        expect([f.do, what, res.status]).toEqual([f.do, what, 403]);
        expect(await res.text()).toContain("This form can&#39;t be sent");
      }
    }
    // Restore: the same, as multipart; and a url-encoded body isn't accepted there.
    const zip = (await downloadBytes(browser, token)).bytes;
    for (const [what, csrf, headers] of headersFor) {
      const up = multipart(csrf ? { csrf } : {}, zip);
      const res = await browser.post("/admin/restore", up.body, { ...headers, "content-type": up.type });
      expect(["restore", what, res.status]).toEqual(["restore", what, 403]);
    }
    const urlencoded = await browser.form("/admin/restore", { csrf: token, zip: "x" });
    expect(urlencoded.status).toBe(403);
    expect((await s.core.auditLog(ana, { actions: ["clone_link", "restored"] })).entries).toEqual([]);
    expect((await s.core.auditLog(ana, { actions: ["downloaded"] })).entries).toHaveLength(1); // only the real one above
  });

  it("a restore upload over 32 MB is refused before it is read, in plain words", async () => {
    await seed();
    const browser = await signIn(ana.email);
    const token = tokenIn(await (await browser.get("/admin/restore")).text());
    const up = multipart({ csrf: token }, new Uint8Array(16));
    const res = await browser.post("/admin/restore", up.body, { origin: ORIGIN, "content-type": up.type, "content-length": String(32 * 1024 * 1024 + 1) });
    expect(res.status).toBe(413);
    expect(await res.text()).toContain("That zip is larger than 32 MB");
  });

  it("a skill pack upload over 32 MB is refused the same way, in the import's words (SK7)", async () => {
    await seed();
    const browser = await signIn(ana.email);
    const token = tokenIn(await (await browser.get("/admin/restore")).text());
    const up = multipart({ csrf: token }, new Uint8Array(16));
    const res = await browser.post("/skills/import", up.body, { origin: ORIGIN, "content-type": up.type, "content-length": String(32 * 1024 * 1024 + 1) });
    expect(res.status).toBe(413);
    const text = await res.text();
    expect(text).toContain("Nothing was imported.");
    expect(text).toContain('href="/skills/import"');
  });

  it("the clone link is shown once, with its expiry; the token isn't kept in the page's address or the audit log", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    const token = tokenIn(await (await browser.get("/admin/download")).text());
    const res = await browser.form("/admin/download", { do: "clone", bundle: s.b, csrf: token });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    expect(res.headers.get("location")).toBeNull();
    const html = await res.text();
    const command = /id="clone-command" type="text" readonly value="([^"]+)"/.exec(html)![1]!;
    expect(command).toMatch(/^git -c http\.extraHeader=&#34;Authorization: Bearer [^&]+&#34; clone \S+ leadership-[a-z0-9]{5}$/);
    expect(html).toMatch(/Read-only: it can(&#39;|')t change the memory bank\./);
    expect(html).toContain("(10 minutes)");
    expect(html).toContain("shown only this once");
    const secret = /Bearer ([^&]+)&#34;/.exec(command)![1]!;
    const audit = await s.core.auditLog(ana, { actions: ["clone_link"] });
    expect(audit.entries).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(secret);
    expect(await (await browser.get("/admin/audit")).text()).not.toContain(secret);
  });

  it("restores a bundle from the download as a new bundle, and refuses a hostile zip in plain words", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    await browser.get("/"); // ana's personal bundle is made on her first visit
    const token = tokenIn(await (await browser.get("/admin/download")).text());
    const zip = (await downloadBytes(browser, token)).bytes;
    // The zip holds every bundle (and ana's personal one), so the page asks which.
    const first = multipart({ csrf: token }, zip);
    const ask = await browser.post("/admin/restore", first.body, { origin: ORIGIN, "content-type": first.type });
    expect(ask.status).toBe(200);
    const askHtml = await ask.text();
    expect(askHtml).toContain("Which one?");
    const folder = new RegExp(`value="(bundles/[^"]+)"(?: checked)?><span><strong>${s.name}</strong>`).exec(askHtml)![1]!;
    const second = multipart({ csrf: token, bundle: folder }, zip);
    const done = await browser.post("/admin/restore", second.body, { origin: ORIGIN, "content-type": second.type });
    expect(done.status).toBe(200);
    const doneHtml = await done.text();
    expect(doneHtml).toMatch(/Restored .*\(restored \d{1,2} [A-Z][a-z]{2} \d{4}\)/);
    expect(doneHtml).toContain("1 page and 1 source");
    expect(doneHtml).toContain("<li>cy@example.com (Admin)</li>");
    const restored = (await s.core.allBundles(ana)).find((b) => b.bundle.name.startsWith(`${s.name} (restored`))!;
    expect((await s.core.read(cy, restored.bundle.id, "memory/pricing.md")).content).toContain(SECRET);

    // Hostile: a choice outside the list, a zip with a path outside the bundle, and not a zip at all.
    const bad1 = multipart({ csrf: token, bundle: "../../etc" }, zip);
    const r1 = await browser.post("/admin/restore", bad1.body, { origin: ORIGIN, "content-type": bad1.type });
    expect(r1.status).toBe(400);
    expect(await r1.text()).toContain("Choose a memory bank from the list.");
    const bad2 = multipart({ csrf: token }, new TextEncoder().encode("not a zip"));
    const r2 = await browser.post("/admin/restore", bad2.body, { origin: ORIGIN, "content-type": bad2.type });
    expect(r2.status).toBe(400);
    expect(await r2.text()).toContain("Nothing was restored.");
    const bad3 = multipart({ csrf: token }, null);
    const r3 = await browser.post("/admin/restore", bad3.body, { origin: ORIGIN, "content-type": bad3.type });
    expect(r3.status).toBe(400);
  });
});

describe("S7: nothing in logs (spec 7.1)", () => {
  const lines: string[] = [];
  beforeEach(async () => {
    await reset();
    lines.length = 0;
    for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
  });
  afterEach(() => vi.restoreAllMocks());

  it("download, clone link, restore and a refused upload log codes only", async () => {
    const s = await seed();
    const browser = await signIn(ana.email);
    const session = browser.jar.get("__Host-wiki")!;
    const token = tokenIn(await (await browser.get("/admin/download")).text());
    const zip = (await downloadBytes(browser, token)).bytes;
    const clone = await (await browser.form("/admin/download", { do: "clone", bundle: s.b, csrf: token })).text();
    const secret = /Bearer ([^&]+)&#34;/.exec(clone)![1]!;
    expect(secret.length).toBeGreaterThan(10);
    const up = multipart({ csrf: token }, zip);
    await browser.post("/admin/restore", up.body, { origin: ORIGIN, "content-type": up.type });
    await browser.post("/admin/restore", up.body, { origin: "https://evil.test", "content-type": up.type });
    expect(lines.some((l) => l.includes("web_form_refused"))).toBe(true);
    for (const line of lines) {
      for (const leak of [SECRET, secret, token, session, ana.email, cy.email, s.b, s.name]) expect(line).not.toContain(leak);
    }
  });
});
