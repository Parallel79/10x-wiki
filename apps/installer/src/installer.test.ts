/**
 * S8: the installer's pages against a fake Cloudflare API. A fresh install
 * end to end, the guided stops, an update; forms refused from another
 * site or without the page's cookie; the token never in a page or a log.
 */
import { describe, expect, it } from "vitest";
import { API_BASE, FakeCloudflare, type Release } from "@10x-wiki/adapter-cloudflare-api";
import { createInstaller, FORM_COOKIE, siteOf } from "./installer";

const INSTALLER = "https://installer.example";
const TOKEN = "i".repeat(40);
const PERMS = ["access:edit", "access_acct:edit", "workers_scripts:edit", "account_settings:read", "billing:read", "workers_kv_storage:edit"];

const release: Release = {
  version: "0.2.0",
  mainModule: "index.js",
  modules: [{ name: "index.js", content: "export default {}", type: "application/javascript+module" }],
  assets: [{ path: "/assets/app.css", bytes: new TextEncoder().encode("body{}"), contentType: "text/css" }],
  compatibilityDate: "2026-12-04",
  compatibilityFlags: ["nodejs_compat"],
  exports: { MemberRegistry: { type: "durable-object", storage: "sqlite" } },
  durableObjects: [{ name: "MEMBERS", class_name: "MemberRegistry" }],
};

function world(o: { org?: boolean; accounts?: number } = {}) {
  const cf = new FakeCloudflare();
  cf.addAccount("acct1", { subdomain: "acme", name: "Acme", org: o.org === false ? null : { name: "acme", auth_domain: "acme.cloudflareaccess.com" }, subscriptions: [{ rate_plan: { id: "workers_paid", public_name: "Workers Paid" } }] });
  const accounts = ["acct1"];
  if ((o.accounts ?? 1) > 1) {
    cf.addAccount("acct2", { subdomain: "acme-two", name: "Acme Two" });
    accounts.push("acct2");
  }
  cf.addToken(TOKEN, accounts, PERMS);
  const logs: string[] = [];
  const installer = createInstaller({
    release,
    assetVersion: "abc",
    fetch: ((url: string, init?: RequestInit) => (String(url).startsWith(API_BASE) ? cf.fetch(String(url), init) : Promise.resolve(new Response("no", { status: 599 })))) as typeof fetch,
    now: (() => {
      let t = 0;
      return () => (t += 2000);
    })(),
    log: (e) => logs.push(JSON.stringify(e)),
  });
  const call = (path: string, init: RequestInit = {}) => installer.fetch(new Request(new URL(path, INSTALLER), init));
  return { cf, call, logs };
}

async function open(call: ReturnType<typeof world>["call"], path = "/") {
  const res = await call(path);
  const html = await res.text();
  return { res, html, jar: (res.headers.get("set-cookie") ?? "").split(";")[0]!, csrf: /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "" };
}

const post = (call: ReturnType<typeof world>["call"], path: string, jar: string | null, fields: Record<string, string>, headers: Record<string, string> = { origin: INSTALLER }) =>
  call(path, { method: "POST", body: new URLSearchParams(fields).toString(), headers: { "content-type": "application/x-www-form-urlencoded", ...(jar ? { cookie: jar } : {}), ...headers } });

describe("the agent guide", () => {
  it("is served as /install.md, exactly as docs/guide/install-with-your-agent.md, and starts with the rules", async () => {
    const { readFileSync } = await import("node:fs");
    const guide = readFileSync(new URL("../../../docs/guide/install-with-your-agent.md", import.meta.url), "utf8");
    const installer = createInstaller({ release, assetVersion: "abc", agentGuide: guide });
    const res = await installer.fetch(new Request(`${INSTALLER}/install.md`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(await res.text()).toBe(guide);
    expect(guide).toContain("Never ask for a secret in the chat.");
    expect(guide).toContain("Never enter payment details");
    expect(guide).toContain("US$5 a month");
    expect(guide).toContain("npx -y 10x-wiki doctor --json");
    // The entry point bundles that very file.
    expect(readFileSync(new URL("./index.ts", import.meta.url), "utf8")).toContain('from "../../../docs/guide/install-with-your-agent.md"');
  });
});

describe("the installer", () => {
  it("says which release it carries", async () => {
    const res = await world().call("/version.json");
    expect(await res.json()).toEqual({ version: "0.2.0" });
  });

  it("the start page: every step, the token link, the strict cookie, the app's strict headers", async () => {
    const { res, html, jar } = await open(world().call);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`^${FORM_COOKIE}=[\\w-]{20,}; Path=/; Secure; HttpOnly; SameSite=Strict`));
    expect(jar).toBeTruthy();
    for (const s of ["Have a Cloudflare account", "Have the Workers Paid plan", "Turn on Cloudflare Zero Trust (free)", "Make a setup token in Cloudflare", "Paste the token and install"]) expect(html).toContain(s);
    expect(html).toContain("workers_kv_storage");
    expect(html).toContain("Version 0.2.0");
  });

  it("installs end to end, every step timed, and never shows or logs the token", async () => {
    const { cf, call, logs } = world();
    const { jar, csrf } = await open(call);
    const res = await post(call, "/install", jar, { csrf, token: TOKEN, email: "owner@acme.com", script: "10x-wiki" });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain("10x Wiki is installed");
    expect(html).toContain('href="https://10x-wiki.acme.workers.dev/sign-in"');
    expect(html).toContain("The 10x Wiki sign-in app is made");
    expect(html).toContain("(2 s)");
    expect(html).not.toContain(TOKEN);
    expect(logs.join("\n")).not.toContain(TOKEN);
    const script = cf.accounts.get("acct1")!.scripts.get("10x-wiki")!;
    expect(script.secrets.get("INSTALL_ADMINS")).toBe("owner@acme.com");
    expect((script.metadata!.bindings as { name: string; text?: string }[]).find((b) => b.name === "INSTALLER_URL")?.text).toBe(INSTALLER);
  });

  it("stops with a guided step: Zero Trust not on; the account to choose", async () => {
    let w = world({ org: false });
    let f = await open(w.call);
    let res = await post(w.call, "/install", f.jar, { csrf: f.csrf, token: TOKEN, email: "owner@acme.com", script: "10x-wiki" });
    expect(res.status).toBe(409);
    expect(await res.text()).toContain('class="setup-step attention" id="zero-trust"');
    w = world({ accounts: 2 });
    f = await open(w.call);
    res = await post(w.call, "/install", f.jar, { csrf: f.csrf, token: TOKEN, email: "owner@acme.com", script: "10x-wiki" });
    expect(res.status).toBe(409);
    const html = await res.text();
    expect(html).toContain('<option value="acct2">Acme Two</option>');
    f = await open(w.call);
    res = await post(w.call, "/install", f.jar, { csrf: f.csrf, token: TOKEN, email: "owner@acme.com", script: "10x-wiki", account: "acct1" });
    expect(res.status).toBe(200);
  });

  it("refuses a form from another site, without the cookie, or with the wrong value; Cloudflare is never asked", async () => {
    const { cf, call } = world();
    const { jar, csrf } = await open(call);
    const fields = { csrf, token: TOKEN, email: "owner@acme.com", script: "10x-wiki" };
    for (const [path, j, f, h] of [
      ["/install", jar, fields, { origin: "https://evil.test" }],
      ["/install", jar, fields, { origin: "null", "sec-fetch-site": "cross-site" }],
      ["/install", jar, fields, {}],
      ["/install", null, fields, undefined],
      ["/install", jar, { ...fields, csrf: "y".repeat(32) }, undefined],
      ["/update", jar, { csrf: "", token: TOKEN, site: "https://10x-wiki.acme.workers.dev" }, undefined],
      ["/update", jar, { csrf, token: TOKEN, site: "https://10x-wiki.acme.workers.dev" }, { origin: "https://evil.test" }],
    ] as const) {
      expect((await post(call, path, j, f as Record<string, string>, h as Record<string, string> | undefined)).status, `${path} ${JSON.stringify(h)}`).toBe(403);
    }
    expect(cf.calls).toEqual([]);
  });

  it("updates an install in one form: code and look only, then points to Health", async () => {
    const { cf, call } = world();
    let f = await open(call);
    await post(call, "/install", f.jar, { csrf: f.csrf, token: TOKEN, email: "owner@acme.com", script: "10x-wiki" });
    const secrets = new Map(cf.accounts.get("acct1")!.scripts.get("10x-wiki")!.secrets);
    f = await open(call, `/update?site=${encodeURIComponent("https://10x-wiki.acme.workers.dev")}`);
    expect(f.html).toContain('value="https://10x-wiki.acme.workers.dev"');
    expect(f.html).toContain("Update to 0.2.0");
    const res = await post(call, "/update", f.jar, { csrf: f.csrf, token: TOKEN, site: "https://10x-wiki.acme.workers.dev" });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("10x Wiki is updated to 0.2.0");
    expect(html).toContain('href="https://10x-wiki.acme.workers.dev/admin/health"');
    expect(cf.accounts.get("acct1")!.scripts.get("10x-wiki")!.secrets).toEqual(secrets);
    f = await open(call, "/update");
    const wrong = await post(call, "/update", f.jar, { csrf: f.csrf, token: TOKEN, site: "https://nope.acme.workers.dev" });
    expect(wrong.status).toBe(403);
  });

  it("only workers.dev addresses are updated", () => {
    expect(siteOf("10x-wiki.acme.workers.dev")).toBe("https://10x-wiki.acme.workers.dev");
    expect(siteOf("https://10x-wiki.acme.workers.dev/admin/health")).toBe("https://10x-wiki.acme.workers.dev");
    expect(siteOf("https://evil.example")).toBeNull();
    expect(siteOf("javascript:alert(1)")).toBeNull();
  });
});
