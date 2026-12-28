/**
 * S8: /setup, first-run sign-in setup, through the whole Worker against a
 * fake Cloudflare API. Only a token that can see this very Worker may set
 * it up; once set up, only on purpose (Repair). The form is refused from
 * another site, without the page's cookie, or with the wrong value. The
 * token is never put back into a page or a log. What it creates matches
 * INSTALL-NOTES A2 to A5.
 */
import { env, createExecutionContext } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { API_BASE, FakeCloudflare } from "@10x-wiki/adapter-cloudflare-api";
import type { Identity, Principal } from "@10x-wiki/interfaces";
import type { Env } from "./env";
import { createWorker, NotConfigured } from "./worker";

const e = env as Env;
const ORIGIN = "https://10x-wiki.acme.workers.dev";
const SETUP = ["access:edit", "access_acct:edit", "workers_scripts:edit", "account_settings:read", "billing:read"];
const TOKEN = "s".repeat(40);
const OTHER = "o".repeat(40);

function world(o: { org?: boolean; paid?: boolean } = {}) {
  const cf = new FakeCloudflare();
  cf.addAccount("acct1", {
    subdomain: "acme",
    org: o.org === false ? null : { name: "acme", auth_domain: "acme.cloudflareaccess.com" },
    subscriptions: [{ rate_plan: o.paid === false ? { id: "free", public_name: "Free" } : { id: "workers_paid", public_name: "Workers Paid" } }],
  });
  const script = cf.addScript("acct1", "10x-wiki");
  cf.addAccount("acct2", { subdomain: "someone-else", org: { name: "x", auth_domain: "x.cloudflareaccess.com" } });
  cf.addToken(TOKEN, ["acct1"], SETUP);
  cf.addToken(OTHER, ["acct2"], SETUP);
  return { cf, script, acct: cf.accounts.get("acct1")! };
}

const identity = (env: Env): Identity => {
  if (!env.ACCESS_ISSUER) throw new NotConfigured("Missing Worker secrets.");
  return {
    provider: "fake",
    signInUrl: () => "https://idp.test/authorize",
    completeSignIn: async () => ({ type: "person", id: "x", email: "x" }) as Principal,
    principal: () => null,
    revoke: async () => 0,
    storageCredential: async () => null,
  };
};

function site(cf: FakeCloudflare, configured = false) {
  const worker = createWorker({ version: "0.1.0", tree: "abc123", identity, fetch: ((url: string, init?: RequestInit) => (String(url).startsWith(API_BASE) ? cf.fetch(String(url), init) : Promise.resolve(new Response("no", { status: 599 })))) as typeof fetch });
  const vars = configured ? { ...e, ACCESS_ISSUER: "https://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/old", ACCESS_CLIENT_ID: "old", ACCESS_CLIENT_SECRET: "old-secret" } : { ...e };
  return (path: string, init: RequestInit = {}) =>
    worker.fetch!(new Request(new URL(path, ORIGIN), { redirect: "manual", ...init }) as Request<unknown, IncomingRequestCfProperties>, vars as Env, createExecutionContext());
}

/** Opens /setup and returns what its form needs: the cookie and the hidden value. */
async function open(call: ReturnType<typeof site>, path = "/setup") {
  const res = await call(path);
  const cookie = res.headers.get("set-cookie") ?? "";
  const html = await res.text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";
  return { res, html, cookie, csrf, jar: cookie.split(";")[0]! };
}

const post = (call: ReturnType<typeof site>, jar: string | null, fields: Record<string, string>, headers: Record<string, string> = { origin: ORIGIN }) =>
  call("/setup", { method: "POST", body: new URLSearchParams(fields).toString(), headers: { "content-type": "application/x-www-form-urlencoded", ...(jar ? { cookie: jar } : {}), ...headers } });

describe("first-run setup page", () => {
  it("before setup: the guided steps, the token link, and a strict cookie for the form", async () => {
    const { cf } = world();
    const { res, html, cookie } = await open(site(cf));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    expect(res.headers.get("content-security-policy")).toContain("form-action 'self'");
    expect(cookie).toMatch(/^__Host-setup=[\w-]{20,};/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(html).toContain("Set up sign-in");
    expect(html).toContain("Have the Workers Paid plan");
    expect(html).toContain("Turn on Cloudflare Zero Trust (free)");
    expect(html).toContain("permissionGroupKeys=");
    expect(html).toContain('type="password" name="token"');
    expect(html).toContain('name="email"');
    expect(cf.calls).toEqual([]); // nothing asked of Cloudflare until a token is pasted
    expect(res.headers.get("x-10x-wiki-setup")).toBe("needed"); // for `npx 10x-wiki doctor` (D79)
  });

  it("the sign-in page of an install that isn't set up points to it", async () => {
    const { cf } = world();
    const res = await site(cf)("/sign-in/start");
    expect(res.status).toBe(503);
    expect(await res.text()).toContain('href="/setup"');
  });

  it("sets up sign-in as A2 to A5 describe, makes the installer the first admin, and never shows or logs the token", async () => {
    const logs = vi.spyOn(console, "warn");
    const { cf, script, acct } = world();
    const call = site(cf);
    const { jar, csrf } = await open(call);
    const res = await post(call, jar, { csrf, token: TOKEN, email: "Owner@Acme.com " });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain("Sign-in is set up");
    expect(html).toContain("One-time PIN login is on.");
    expect(html).toContain("The 10x Wiki sign-in app is made.");
    expect(html).toContain("owner@acme.com will be the first admin.");
    expect(html).toContain("Delete the token");
    expect(html).not.toContain(TOKEN);
    expect(JSON.stringify(logs.mock.calls)).not.toContain(TOKEN);
    const app = acct.apps.find((a) => a.type === "saas")!;
    expect(app).toMatchObject({ name: "10x Wiki (10x-wiki.acme.workers.dev)", allowed_idps: [acct.idps.find((i) => i.type === "onetimepin")!.id], auto_redirect_to_identity: true, app_launcher_visible: false });
    expect(app.saas_app).toMatchObject({ auth_type: "oidc", redirect_uris: [`${ORIGIN}/callback`], scopes: ["openid", "email"], grant_types: ["authorization_code_with_pkce"], allow_pkce_without_client_secret: false });
    expect([...script.secrets.keys()].sort()).toEqual(["ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET", "ACCESS_ISSUER", "INSTALL_ADMINS"]);
    expect(script.secrets.get("INSTALL_ADMINS")).toBe("owner@acme.com");
    expect(script.secrets.get("ACCESS_ISSUER")).toBe(`https://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/${app.saas_app!.client_id}`);
    logs.mockRestore();
  });

  it("cross-site protection: another site, a missing cookie, a wrong value; Cloudflare is never asked", async () => {
    const { cf } = world();
    const call = site(cf);
    const { jar, csrf } = await open(call);
    const fields = { csrf, token: TOKEN, email: "owner@acme.com" };
    expect((await post(call, jar, fields, { origin: "https://evil.test" })).status).toBe(403);
    expect((await post(call, jar, fields, { origin: "null", "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post(call, jar, fields, {})).status).toBe(403); // no Origin, no Sec-Fetch-Site
    expect((await post(call, null, fields)).status).toBe(403);
    expect((await post(call, jar, { ...fields, csrf: "x".repeat(32) })).status).toBe(403);
    expect((await post(call, jar, { ...fields, csrf: "" })).status).toBe(403);
    const wrongType = await call("/setup", { method: "POST", body: JSON.stringify(fields), headers: { "content-type": "application/json", cookie: jar, origin: ORIGIN } });
    expect(wrongType.status).toBe(403);
    expect(cf.calls).toEqual([]);
    // Our own page, under Referrer-Policy: no-referrer, sends Origin: null with Sec-Fetch-Site: same-origin.
    expect((await post(call, jar, fields, { origin: "null", "sec-fetch-site": "same-origin" })).status).toBe(200);
  });

  it("a token from another Cloudflare account can't set it up, and nothing is made", async () => {
    const { cf, acct } = world();
    const call = site(cf);
    const { jar, csrf } = await open(call);
    const res = await post(call, jar, { csrf, token: OTHER, email: "owner@acme.com" });
    expect(res.status).toBe(403);
    expect(await res.text()).toMatch(/That token can(&#39;|')t see this 10x Wiki in Cloudflare/);
    expect(acct.apps).toEqual([]);
  });

  it("no Zero Trust yet: the Zero Trust step is marked, and nothing is made", async () => {
    const { cf, acct } = world({ org: false });
    const call = site(cf);
    const { jar, csrf } = await open(call);
    const res = await post(call, jar, { csrf, token: TOKEN, email: "owner@acme.com" });
    expect(res.status).toBe(409);
    const html = await res.text();
    expect(html).toMatch(/Zero Trust isn(&#39;|')t turned on/);
    expect(html).toContain('class="setup-step attention" id="zero-trust"');
    expect(html).toContain('value="owner@acme.com"'); // the email is kept; the token isn't
    expect(html).not.toContain(TOKEN);
    expect(acct.apps).toEqual([]);
  });

  it("the Workers Free plan: explained, with the upgrade link; carrying on is the person's choice", async () => {
    const { cf, acct } = world({ paid: false });
    const call = site(cf);
    let { jar, csrf } = await open(call);
    const res = await post(call, jar, { csrf, token: TOKEN, email: "owner@acme.com" });
    expect(res.status).toBe(409);
    const html = await res.text();
    expect(html).toContain('class="setup-step attention" id="workers-paid"');
    expect(html).toContain("workers/plans");
    expect(html).toContain('name="paid" value="1"');
    expect(acct.apps).toEqual([]);
    ({ jar, csrf } = await open(call));
    expect((await post(call, jar, { csrf, token: TOKEN, email: "owner@acme.com", paid: "1" })).status).toBe(200);
  });

  it("plain words for a bad email or a token that isn't one", async () => {
    const { cf } = world();
    const call = site(cf);
    const { jar, csrf } = await open(call);
    const badEmail = await post(call, jar, { csrf, token: TOKEN, email: "not an email" });
    expect(badEmail.status).toBe(400);
    expect(await badEmail.text()).toContain("Type the email address");
    const junk = await post(call, jar, { csrf, token: "paste here", email: "owner@acme.com" });
    expect(junk.status).toBe(400);
    expect(await junk.text()).toMatch(/doesn(&#39;|')t look like a Cloudflare API token/);
  });
});

describe("once sign-in is set up", () => {
  it("says so, and only Repair sets it up again", async () => {
    const { cf, script, acct } = world();
    const call = site(cf, true);
    const shown = await call("/setup");
    expect(shown.headers.get("x-10x-wiki-setup")).toBe("done");
    const already = await shown.text();
    expect(already).toContain('href="/setup?repair=1"');
    expect(already).toContain("or with Google, if you turned it on in Cloudflare");
    expect((await call("/setup?repair=1")).headers.get("x-10x-wiki-setup")).toBe("done");
    // A form from an earlier visit, without Repair, is refused.
    const { jar, csrf, html } = await open(call, "/setup?repair=1");
    expect(html).toContain("Repair sign-in");
    expect(html).toContain("Google stays on if the old sign-in app had it.");
    expect(html).not.toContain('name="email"'); // the first admin is only asked once
    const plain = await post(call, jar, { csrf, token: TOKEN });
    expect(plain.status).toBe(400);
    expect(await plain.text()).toContain("Sign-in is already set up.");
    expect(acct.apps).toEqual([]);
    const repaired = await post(call, jar, { csrf, token: TOKEN, repair: "1" });
    expect(repaired.status).toBe(200);
    expect(script.secrets.has("ACCESS_CLIENT_SECRET")).toBe(true);
    expect(script.secrets.has("INSTALL_ADMINS")).toBe(false); // members and admins stay as they are
  });

  /** An install with a sign-in app that allows these methods. */
  function repairable(allowed: string[] | null) {
    const w = world();
    const secret = "google-client-secret-value";
    w.acct.idps.push({ id: "otp1", name: "One-time PIN", type: "onetimepin" }, { id: "goog", name: "Google", type: "google", config: { client_secret: secret } } as never, { id: "odd", name: "<b>Odd</b>", type: "github" });
    if (allowed) w.acct.apps.push({ id: "old", name: "10x Wiki (10x-wiki.acme.workers.dev)", type: "saas", allowed_idps: allowed, saas_app: { client_id: "old", redirect_uris: [`${ORIGIN}/callback`] } });
    const repair = async () => {
      const logs = vi.spyOn(console, "warn");
      const call = site(w.cf, true);
      const { jar, csrf } = await open(call, "/setup?repair=1");
      const res = await post(call, jar, { csrf, token: TOKEN, repair: "1" });
      const html = await res.text();
      expect(html).not.toContain(secret);
      expect(JSON.stringify(logs.mock.calls)).not.toContain(secret);
      logs.mockRestore();
      return { res, html };
    };
    return { ...w, repair };
  }

  it("Repair keeps Google and names the methods that are on (PAR-93)", async () => {
    const w = repairable(["otp1", "goog"]);
    const { res, html } = await w.repair();
    expect(res.status).toBe(200);
    expect(w.acct.apps).toHaveLength(1);
    expect(w.acct.apps[0]!.allowed_idps).toEqual(["otp1", "goog"]);
    expect(html).toContain("People sign in with the emailed code (One-time PIN) or Google.");
    expect(html).not.toContain("turned on again");
  });

  it("Repair says what it dropped, with the name made safe", async () => {
    const { html } = await repairable(["otp1", "odd"]).repair();
    expect(html).toContain("People sign in with the emailed code (One-time PIN).");
    expect(html).toMatch(/These login methods were taken off, because 10x Wiki doesn&#39;t use them: &#60;b&#62;Odd&#60;\/b&#62;\./);
    expect(html).not.toContain("<b>Odd</b>");
  });

  it("Repair of an app that accepted every method says only the code is on now", async () => {
    const { html } = await repairable([]).repair();
    expect(html).toContain("accepted every login method");
    expect(html).toContain("sign-in-with-google");
  });

  it("Repair with no old app says Google has to be turned on again, with the guide page", async () => {
    const { html } = await repairable(null).repair();
    expect(html).toMatch(/If people used Google to sign in, .*turned on again/);
    expect(html).toContain("sign-in-with-google");
  });

  it("a repair that fails part-way: the next one still keeps Google", async () => {
    const w = repairable(["otp1", "goog"]);
    w.cf.failNext(/^DELETE .*\/access\/apps\//, 500);
    expect((await w.repair()).res.status).not.toBe(200);
    expect(w.script.secrets.size).toBe(0); // the Worker keeps the old app's settings, and that app is still there
    expect(w.acct.apps.map((a) => a.id)).toContain("old");
    expect((await w.repair()).html).toContain("or Google.");
    expect(w.acct.apps).toHaveLength(1);
  });
});
