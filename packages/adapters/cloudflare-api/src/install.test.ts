import { describe, expect, it } from "vitest";
import { assetHash, base64, CloudflareApi, CloudflareError } from "./api";
import { FakeCloudflare } from "./fake";
import { createSignIn, deploy, hasWorkersPaid, inspectSignIn, installFresh, locate, parseWorkersHost, prerequisites, storeSecrets, updateInstall, type Release } from "./install";
import { tokenTemplateLink } from "./templates";

const SETUP = ["access:edit", "access_acct:edit", "workers_scripts:edit", "account_settings:read", "billing:read"];
const INSTALL = [...SETUP, "workers_kv_storage:edit"];
const ORIGIN = "https://10x-wiki.acme.workers.dev";
const TOKEN = "t".repeat(40);

function world(o: { org?: boolean; paid?: boolean; perms?: string[]; script?: boolean } = {}) {
  const cf = new FakeCloudflare();
  cf.addAccount("other1", { subdomain: "someone-else" });
  cf.addAccount("acct1", {
    subdomain: "acme",
    org: o.org === false ? null : { name: "acme", auth_domain: "acme.cloudflareaccess.com" },
    subscriptions: o.paid === false ? [{ rate_plan: { id: "free", public_name: "Free" }, state: "Paid" }] : [{ rate_plan: { id: "workers_paid", public_name: "Workers Paid" }, state: "Paid" }],
  });
  if (o.script !== false) cf.addScript("acct1", "10x-wiki");
  cf.addToken(TOKEN, ["other1", "acct1"], o.perms ?? INSTALL);
  return { cf, api: new CloudflareApi(TOKEN, { fetch: cf.fetch }) };
}

describe("finding the install from its address", () => {
  it("reads <script>.<subdomain>.workers.dev and nothing else", () => {
    expect(parseWorkersHost("10x-wiki.acme.workers.dev")).toEqual({ script: "10x-wiki", subdomain: "acme" });
    expect(parseWorkersHost("wiki.acme.com")).toBeNull();
    expect(parseWorkersHost("a.b.c.workers.dev")).toBeNull();
  });

  it("finds the account that runs this Worker; a token from another account finds nothing", async () => {
    const { cf, api } = world();
    expect(await locate(api, ORIGIN)).toEqual({ accountId: "acct1", script: "10x-wiki", subdomain: "acme", origin: ORIGIN });
    cf.addToken("o".repeat(40), ["other1"], INSTALL);
    expect(await locate(new CloudflareApi("o".repeat(40), { fetch: cf.fetch }), ORIGIN)).toBeNull();
    expect(await locate(api, "https://10x-wiki-nope.acme.workers.dev")).toBeNull();
    await expect(locate(api, "https://wiki.acme.com")).rejects.toThrow(/workers\.dev address/);
  });

  it("a wrong or partly copied token is refused in plain words, and the token is never in the message", async () => {
    const cf = new FakeCloudflare();
    const bad = new CloudflareApi("x".repeat(40), { fetch: cf.fetch });
    const e = await bad.accounts().catch((x: unknown) => x as CloudflareError);
    expect(e).toBeInstanceOf(CloudflareError);
    expect(e.kind).toBe("token");
    expect(e.message).toMatch(/didn't accept the token/);
    expect(e.message).not.toContain("x".repeat(20));
    expect(() => new CloudflareApi("not a token!")).toThrow(/doesn't look like a Cloudflare API token/);
  });
});

describe("before setup: Workers Paid and Zero Trust", () => {
  it("knows Workers Paid by its name; a cancelled plan doesn't count", () => {
    expect(hasWorkersPaid([{ rate_plan: { public_name: "Workers Paid" } }])).toBe(true);
    expect(hasWorkersPaid([{ rate_plan: { id: "workers_paid" } }])).toBe(true);
    expect(hasWorkersPaid([{ rate_plan: { id: "workers_paid" }, state: "Cancelled" }])).toBe(false);
    expect(hasWorkersPaid([{ rate_plan: { id: "pro", public_name: "Pro Plan" } }, { rate_plan: { public_name: "Teams Free Base" } }])).toBe(false);
    expect(hasWorkersPaid([])).toBe(false);
  });

  it("reports the plan and the Zero Trust team; without billing permission the plan is unknown", async () => {
    expect(await prerequisites(world().api, "acct1")).toEqual({ plan: "paid", zeroTrust: { name: "acme", auth_domain: "acme.cloudflareaccess.com" } });
    expect(await prerequisites(world({ paid: false, org: false }).api, "acct1")).toEqual({ plan: "free", zeroTrust: null });
    expect((await prerequisites(world({ perms: INSTALL.filter((p) => p !== "billing:read") }).api, "acct1")).plan).toBe("unknown");
  });
});

describe("setting up sign-in (INSTALL-NOTES A2 to A6, S1 to S4)", () => {
  it("makes the login method, the policy and the app as A3 to A5 say, and stores four secrets", async () => {
    const { cf, api } = world();
    const place = (await locate(api, ORIGIN))!;
    const steps: string[] = [];
    const s = await createSignIn(api, place, (x) => steps.push(x));
    await storeSecrets(api, place, s, "ana@example.com", (x) => steps.push(x));
    const acct = cf.accounts.get("acct1")!;
    expect(acct.idps).toEqual([expect.objectContaining({ type: "onetimepin" })]);
    expect(acct.policies).toEqual([expect.objectContaining({ name: "10x Wiki: anyone proves their email", decision: "allow", include: [{ everyone: {} }] })]);
    const app = acct.apps[0]!;
    expect(app).toMatchObject({
      name: "10x Wiki (10x-wiki.acme.workers.dev)",
      type: "saas",
      allowed_idps: [acct.idps[0]!.id],
      auto_redirect_to_identity: true,
      policies: [{ id: acct.policies[0]!.id, precedence: 1 }],
      saas_app: { auth_type: "oidc", redirect_uris: [`${ORIGIN}/callback`], scopes: ["openid", "email"], grant_types: ["authorization_code_with_pkce"], allow_pkce_without_client_secret: false },
    });
    expect(s.issuer).toBe(`https://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/${s.clientId}`);
    const secrets = acct.scripts.get("10x-wiki")!.secrets;
    expect(Object.fromEntries(secrets)).toEqual({ ACCESS_ISSUER: s.issuer, ACCESS_CLIENT_ID: s.clientId, ACCESS_CLIENT_SECRET: s.clientSecret, INSTALL_ADMINS: "ana@example.com" });
    expect(steps).toHaveLength(4);
    expect(cf.calls.join("\n")).not.toContain(TOKEN);
  });

  it("running it again replaces our app, reuses the login method and policy, and leaves other apps alone", async () => {
    const { cf, api } = world();
    const place = (await locate(api, ORIGIN))!;
    const acct = cf.accounts.get("acct1")!;
    acct.apps.push({ id: "theirs", name: "Payroll", type: "saas", saas_app: { redirect_uris: ["https://payroll.example/cb"] } });
    const first = await createSignIn(api, place);
    const second = await createSignIn(api, place);
    expect(second.clientId).not.toBe(first.clientId);
    expect(acct.apps.map((a) => a.id)).toEqual(["theirs", expect.any(String)]);
    expect(acct.idps).toHaveLength(1);
    expect(acct.policies).toHaveLength(1);
  });

  it("without Zero Trust, nothing is made and the person is sent to the Zero Trust step", async () => {
    const { cf, api } = world({ org: false });
    await expect(createSignIn(api, (await locate(api, ORIGIN))!)).rejects.toThrow(/hasn't turned on Zero Trust yet/);
    expect(cf.accounts.get("acct1")!.apps).toEqual([]);
  });

  it("a token missing a permission is refused in plain words", async () => {
    const { api } = world({ perms: SETUP.filter((p) => p !== "access:edit") });
    const e = await createSignIn(api, (await locate(api, ORIGIN))!).catch((x: unknown) => x as CloudflareError);
    expect(e.kind).toBe("permission");
    expect(e.message).toMatch(/a permission is missing/);
  });
});

describe("the doctor's look at the Access app", () => {
  it("passes a freshly made app, and names each thing that drifted", async () => {
    const { cf, api } = world();
    const place = (await locate(api, ORIGIN))!;
    const s = await createSignIn(api, place);
    expect((await inspectSignIn(api, place, s.clientId)).every((f) => f.ok)).toBe(true);

    const app = cf.app("acct1", s.clientId)!;
    Object.assign(app.saas_app!, { redirect_uris: ["https://old.example/callback"], scopes: ["openid", "email", "profile", "groups"], allow_pkce_without_client_secret: true, grant_types: ["authorization_code"] });
    Object.assign(app, { allowed_idps: [], auto_redirect_to_identity: false });
    const bad = Object.fromEntries((await inspectSignIn(api, place, s.clientId)).map((f) => [f.id, f]));
    expect(Object.values(bad).filter((f) => !f.ok).map((f) => f.id).sort()).toEqual(["methods", "pkce", "redirect", "scopes", "secret"]); // "instant" is judged only when the code is the only method
    expect(bad["redirect"]!.detail).toContain(`isn't ${ORIGIN}/callback`);
    expect(bad["scopes"]!.detail).toMatch(/email, groups, openid, profile/);
    expect(bad["methods"]!.detail).toMatch(/Every login method/);
    expect(bad["secret"]!.fix).toMatch(/Repair sign-in/);

    cf.accounts.get("acct1")!.apps.length = 0;
    expect(await inspectSignIn(api, place, s.clientId)).toEqual([expect.objectContaining({ id: "app", ok: false })]);
  });
});

/** Login methods as Cloudflare might answer: with settings, and even a secret. */
const GOOGLE_SECRET = "google-client-secret-value";
const google = { id: "goog1", name: "Google", type: "google", config: { client_id: "g-client", client_secret: GOOGLE_SECRET } };
const workspace = { id: "gapps1", name: "Google Workspace", type: "google-apps", config: { client_secret: GOOGLE_SECRET } };
const github = { id: "gh1", name: "GitHub", type: "github", config: { client_secret: GOOGLE_SECRET } };

async function signedUp() {
  const { cf, api } = world();
  const place = (await locate(api, ORIGIN))!;
  const s = await createSignIn(api, place);
  const acct = cf.accounts.get("acct1")!;
  acct.idps.push(google, workspace, github);
  const app = cf.app("acct1", s.clientId)!;
  return { cf, api, place, acct, app, clientId: s.clientId, otp: acct.idps[0]!.id };
}

describe("Health: which login methods are right", () => {
  async function look(allowed: (otp: string) => string[], instant: boolean) {
    const w = await signedUp();
    Object.assign(w.app, { allowed_idps: allowed(w.otp), auto_redirect_to_identity: instant });
    const findings = await inspectSignIn(w.api, w.place, w.clientId);
    expect(JSON.stringify(findings)).not.toContain(GOOGLE_SECRET);
    return Object.fromEntries(findings.map((f) => [f.id, f]));
  }

  it("the emailed code alone is right; going straight to it is checked", async () => {
    const on = await look((otp) => [otp], true);
    expect(on["methods"]).toEqual({ id: "methods", ok: true, detail: "Only the emailed code (One-time PIN) is offered.", fix: null });
    expect(on["instant"]!.ok).toBe(true);
    expect((await look((otp) => [otp], false))["instant"]!.ok).toBe(false);
  });

  it("the emailed code and Google are right, and going straight to the code isn't judged", async () => {
    for (const instant of [true, false]) {
      const f = await look((otp) => [otp, google.id], instant);
      expect(f["methods"]).toEqual({ id: "methods", ok: true, detail: "The emailed code (One-time PIN) and Google are offered.", fix: null });
      expect(f["instant"]!.ok).toBe(true);
      expect(f["instant"]!.detail).toBe("Checked only when the emailed code is the only login method."); // it can't promise a Google button
    }
  });

  it("without the emailed code it's a fault, and says what goes wrong", async () => {
    const f = await look(() => [google.id], false);
    expect(f["methods"]!.ok).toBe(false);
    expect(f["methods"]!.detail).toMatch(/emailed code.*isn't offered.*guests can't sign in.*Google setup.*lock everyone out/);
    expect(f["instant"]!.ok).toBe(true);
  });

  it("Google Workspace is another method, and the message says to use Google", async () => {
    const f = await look((otp) => [otp, workspace.id], false);
    expect(f["methods"]!.ok).toBe(false);
    expect(f["methods"]!.detail).toMatch(/other than the emailed code.*Google Workspace.*"Google" instead/);
  });

  it("any other method is named; every method, or one that is gone, is a fault", async () => {
    expect((await look((otp) => [otp, google.id, github.id], false))["methods"]).toMatchObject({ ok: false, detail: expect.stringMatching(/GitHub/) });
    expect((await look(() => [], false))["methods"]).toMatchObject({ ok: false, detail: expect.stringMatching(/Every login method/) });
    expect((await look((otp) => [otp, "gone"], false))["methods"]!.ok).toBe(false);
  });

  it("only the id, name and type of a login method are kept", async () => {
    const { api } = await signedUp();
    const idps = await api.identityProviders("acct1");
    expect(idps.map((i) => Object.keys(i).sort())).toEqual(idps.map(() => ["id", "name", "type"]));
    expect(JSON.stringify(idps)).not.toContain(GOOGLE_SECRET);
  });
});

describe("Repair: which login methods the new app gets", () => {
  const allowedTypes = (w: Awaited<ReturnType<typeof signedUp>>) => w.acct.apps.map((a) => (a.allowed_idps ?? []).map((id) => w.acct.idps.find((i) => i.id === id)?.type));

  it("a first install: the emailed code only, straight to it, and nothing to say about Google", async () => {
    const { cf, api } = world();
    const acct = cf.accounts.get("acct1")!;
    acct.idps.push(google);
    const s = await createSignIn(api, (await locate(api, ORIGIN))!);
    expect(s.methods).toEqual({ google: false, dropped: [], gone: false, acceptedEvery: false, replaced: false });
    expect(acct.apps[0]).toMatchObject({ allowed_idps: [acct.idps.find((i) => i.type === "onetimepin")!.id], auto_redirect_to_identity: true });
  });

  it("keeps Google, adds the code, and lets people choose", async () => {
    const w = await signedUp();
    w.app.allowed_idps = [google.id]; // even if the code was missing
    const s = await createSignIn(w.api, w.place);
    expect(s.methods).toEqual({ google: true, dropped: [], gone: false, acceptedEvery: false, replaced: true });
    expect(w.acct.apps).toHaveLength(1);
    expect(w.acct.apps[0]).toMatchObject({ allowed_idps: [w.otp, google.id], auto_redirect_to_identity: false });
    expect((await inspectSignIn(w.api, w.place, s.clientId)).every((f) => f.ok)).toBe(true);
    expect(JSON.stringify(s)).not.toContain(GOOGLE_SECRET);
  });

  it("drops any other method and names it; says so if one is gone", async () => {
    const w = await signedUp();
    w.app.allowed_idps = [w.otp, workspace.id, github.id, "gone"];
    const s = await createSignIn(w.api, w.place);
    expect(s.methods).toEqual({ google: false, dropped: ["Google Workspace", "GitHub"], gone: true, acceptedEvery: false, replaced: true });
    expect(w.acct.apps[0]).toMatchObject({ allowed_idps: [w.otp], auto_redirect_to_identity: true });
    expect(w.acct.idps.map((i) => i.id)).toEqual([w.otp, google.id, workspace.id, github.id]); // the account's own methods stay
  });

  it("an app that accepted every method gets the code only, and says so", async () => {
    const w = await signedUp();
    w.app.allowed_idps = [];
    const s = await createSignIn(w.api, w.place);
    expect(s.methods).toEqual({ google: false, dropped: [], gone: false, acceptedEvery: true, replaced: true });
    expect(allowedTypes(w)).toEqual([["onetimepin"]]);
  });

  it("two of our apps left over: Google is kept if either had it, and both go", async () => {
    const w = await signedUp();
    w.acct.apps.push({ ...w.app, id: "older", allowed_idps: [w.otp, google.id] });
    const s = await createSignIn(w.api, w.place);
    expect(s.methods.google).toBe(true);
    expect(w.acct.apps).toHaveLength(1);
    expect(allowedTypes(w)).toEqual([["onetimepin", "google"]]);
  });

  it("no old app: says there was none to read", async () => {
    const w = await signedUp();
    w.acct.apps.length = 0;
    expect((await createSignIn(w.api, w.place)).methods).toEqual({ google: false, dropped: [], gone: false, acceptedEvery: false, replaced: false });
  });

  it("making the new app fails: the old one still works, and the next repair keeps Google", async () => {
    const w = await signedUp();
    w.app.allowed_idps = [w.otp, google.id];
    w.cf.failNext(/^POST .*\/access\/apps$/, 500);
    await expect(createSignIn(w.api, w.place)).rejects.toThrow();
    expect(w.acct.apps.map((a) => a.saas_app?.client_id)).toEqual([w.clientId]);
    expect((await createSignIn(w.api, w.place)).methods.google).toBe(true);
    expect(w.acct.apps).toHaveLength(1);
  });

  it("deleting the old app fails: the old one still works, and the next repair keeps Google and leaves one", async () => {
    const w = await signedUp();
    w.app.allowed_idps = [w.otp, google.id];
    w.cf.failNext(/^DELETE .*\/access\/apps\//, 500);
    await expect(createSignIn(w.api, w.place)).rejects.toThrow();
    expect(w.acct.apps.map((a) => a.saas_app?.client_id)).toContain(w.clientId); // the Worker still has this one's secret
    expect(w.acct.apps).toHaveLength(2);
    expect((await createSignIn(w.api, w.place)).methods.google).toBe(true);
    expect(w.acct.apps).toHaveLength(1);
    expect(allowedTypes(w)).toEqual([["onetimepin", "google"]]);
  });
});

const release: Release = {
  version: "0.2.0",
  mainModule: "index.js",
  modules: [{ name: "index.js", content: "export default { fetch() { return new Response('hi'); } };", type: "application/javascript+module" }],
  assets: [
    { path: "/assets/app.css", bytes: new TextEncoder().encode("body{}"), contentType: "text/css" },
    { path: "/favicon.svg", bytes: new TextEncoder().encode("<svg/>"), contentType: "image/svg+xml" },
  ],
  compatibilityDate: "2026-12-04",
  compatibilityFlags: ["nodejs_compat"],
  exports: { MemberRegistry: { type: "durable-object", storage: "sqlite" } },
  durableObjects: [{ name: "MEMBERS", class_name: "MemberRegistry" }],
  observability: { enabled: true, logs: { invocation_logs: false } },
};

describe("the installer's deploy and update", () => {
  it("deploys a new Worker with every binding, its assets and its address", async () => {
    const { cf, api } = world({ script: false });
    const steps: string[] = [];
    await deploy(api, release, { accountId: "acct1", script: "10x-wiki", installerUrl: "https://install.example" }, (x) => steps.push(x));
    const s = cf.accounts.get("acct1")!.scripts.get("10x-wiki")!;
    expect(s.workersDev).toBe(true);
    expect(s.metadata).toMatchObject({
      main_module: "index.js",
      compatibility_date: "2026-12-04",
      compatibility_flags: ["nodejs_compat"],
      exports: { MemberRegistry: { type: "durable-object", storage: "sqlite" } },
      keep_bindings: ["secret_text"],
      bindings: [
        { name: "OAUTH_KV", type: "kv_namespace", namespace_id: cf.accounts.get("acct1")!.kv[0]!.id },
        { name: "MEMBERS", type: "durable_object_namespace", class_name: "MemberRegistry" },
        { name: "ARTIFACTS", type: "artifacts", namespace: "10x-wiki" },
        { name: "INSTALLER_URL", type: "plain_text", text: "https://install.example" },
      ],
    });
    expect(cf.accounts.get("acct1")!.kv).toEqual([{ id: expect.any(String), title: "10x-wiki-oauth-kv" }]);
    expect([...cf.assetStore.values()].sort()).toEqual([base64(new TextEncoder().encode("<svg/>")), base64(new TextEncoder().encode("body{}"))].sort());
    expect(steps.length).toBe(4);
  });

  it("an update keeps the secrets and the KV namespace, and uploads only changed assets", async () => {
    const { cf, api } = world({ script: false });
    const o = { accountId: "acct1", script: "10x-wiki", installerUrl: "https://install.example" };
    await deploy(api, release, o);
    const place = (await locate(api, ORIGIN))!;
    await storeSecrets(api, place, await createSignIn(api, place), "ana@example.com");
    const before = cf.assetStore.size;
    await deploy(api, { ...release, version: "0.3.0" }, o);
    const s = cf.accounts.get("acct1")!.scripts.get("10x-wiki")!;
    expect([...s.secrets.keys()].sort()).toEqual(["ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET", "ACCESS_ISSUER", "INSTALL_ADMINS"]);
    expect(cf.accounts.get("acct1")!.kv).toHaveLength(1);
    expect(cf.assetStore.size).toBe(before);
    expect(cf.calls.filter((c) => c.endsWith("/workers/assets/upload"))).toHaveLength(1);
  });

  it("hashes assets the documented way: SHA-256 of base64 text plus extension, 32 hex characters", async () => {
    const h = await assetHash({ path: "/assets/app.css", bytes: new TextEncoder().encode("body{}"), contentType: "text/css" });
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${btoa("body{}")}css`));
    expect(h).toBe([...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32));
    expect(base64(new Uint8Array([0, 1, 2, 250, 251]))).toBe(btoa(String.fromCharCode(0, 1, 2, 250, 251)));
  });
});

describe("the installer: a fresh install, then an update", () => {
  const input = { script: "10x-wiki", firstAdmin: "owner@acme.com", installerUrl: "https://installer.example" };
  let t = 0;
  const clock = () => (t += 1000);

  it("installs end to end with one token: checks, address, deploy, sign-in, first admin; each step timed", async () => {
    const { cf, api } = world({ script: false });
    cf.tokens.get(TOKEN)!.accounts = ["acct1"];
    const out = await installFresh(api, release, input, clock);
    expect(out.kind).toBe("done");
    if (out.kind !== "done") return;
    expect(out.origin).toBe(ORIGIN);
    expect(out.steps.map((s) => s.step)).toEqual([
      "The account has what 10x Wiki needs",
      "The account's workers.dev address is acme.workers.dev",
      "Storage for sign-in sessions is ready",
      "The app's look (stylesheet, fonts, icons) is uploaded",
      "10x Wiki 0.2.0 is uploaded",
      "It has its workers.dev address",
      "One-time PIN login is on",
      "The sign-in policy is ready",
      "The 10x Wiki sign-in app is made",
      "The settings are stored in the Worker",
    ]);
    expect(out.steps.every((s) => s.ms === 1000)).toBe(true);
    const s = cf.accounts.get("acct1")!.scripts.get("10x-wiki")!;
    expect(s.secrets.get("INSTALL_ADMINS")).toBe("owner@acme.com");
    expect((s.metadata!.bindings as { name: string; text?: string }[]).find((b) => b.name === "INSTALLER_URL")?.text).toBe("https://installer.example");
  });

  it("asks which account when the token sees several; a new account gets a workers.dev address", async () => {
    const { cf, api } = world({ script: false });
    expect(await installFresh(api, release, input, clock)).toEqual({ kind: "choose_account", accounts: [{ id: "other1", name: "Account other1" }, { id: "acct1", name: "Account acct1" }] });
    cf.accounts.get("acct1")!.subdomain = null;
    cf.accounts.get("acct1")!.name = "Acme Corp";
    const out = await installFresh(api, release, { ...input, accountId: "acct1" }, clock);
    expect(out).toMatchObject({ kind: "done", origin: "https://10x-wiki.acme-corp.workers.dev" });
  });

  it("stops before changing anything: no Zero Trust, the Free plan (unless the person says otherwise), a name in use", async () => {
    let w = world({ script: false, org: false });
    expect(await installFresh(w.api, release, { ...input, accountId: "acct1" }, clock)).toEqual({ kind: "need", need: "zero_trust" });
    w = world({ script: false, paid: false });
    expect(await installFresh(w.api, release, { ...input, accountId: "acct1" }, clock)).toEqual({ kind: "need", need: "workers_paid" });
    expect(w.cf.calls.some((c) => !c.startsWith("GET "))).toBe(false);
    expect((await installFresh(w.api, release, { ...input, accountId: "acct1", workersPaidConfirmed: true }, clock)).kind).toBe("done");
    expect(await installFresh(w.api, release, { ...input, accountId: "acct1" , workersPaidConfirmed: true }, clock)).toEqual({ kind: "refused", message: "There's already a 10x Wiki called 10x-wiki in this account. To bring it up to date, use Update instead." });
    w = world();
    expect(await installFresh(w.api, release, { ...input, accountId: "acct1" }, clock)).toMatchObject({ kind: "refused", message: expect.stringMatching(/already has a Worker called 10x-wiki/) });
    expect(await installFresh(w.api, release, { ...input, script: "-bad-" }, clock)).toMatchObject({ kind: "refused" });
  });

  it("updates in place: code and look only; secrets, KV and members' sign-in stay", async () => {
    const { cf, api } = world({ script: false });
    await installFresh(api, release, { ...input, accountId: "acct1" }, clock);
    const s = cf.accounts.get("acct1")!.scripts.get("10x-wiki")!;
    const secrets = new Map(s.secrets);
    const out = await updateInstall(api, { ...release, version: "0.3.0" }, ORIGIN, "https://installer.example", clock);
    expect(out).toMatchObject({ kind: "done", origin: ORIGIN, version: "0.3.0" });
    expect(s.secrets).toEqual(secrets);
    expect(cf.accounts.get("acct1")!.kv).toHaveLength(1);
    expect(cf.accounts.get("acct1")!.apps).toHaveLength(1); // sign-in untouched
    expect(await updateInstall(api, release, "https://other.acme.workers.dev", "https://installer.example", clock)).toMatchObject({ kind: "refused" });
    cf.addScript("acct1", "blog");
    expect(await updateInstall(api, release, "https://blog.acme.workers.dev", "https://installer.example", clock)).toEqual({ kind: "refused", message: "That address isn't a 10x Wiki, so nothing was changed." });
  });
});

describe("token template links", () => {
  it("open Cloudflare's account-token form with the right permissions ticked", () => {
    const u = new URL(tokenTemplateLink("setup"));
    expect(u.origin).toBe("https://dash.cloudflare.com");
    expect(u.searchParams.get("to")).toBe("/:account/api-tokens");
    expect(JSON.parse(u.searchParams.get("permissionGroupKeys")!)).toEqual(SETUP.map((p) => ({ key: p.split(":")[0], type: p.split(":")[1] })));
    expect(JSON.parse(new URL(tokenTemplateLink("check")).searchParams.get("permissionGroupKeys")!).every((g: { type: string }) => g.type === "read")).toBe(true);
    expect(JSON.parse(new URL(tokenTemplateLink("install")).searchParams.get("permissionGroupKeys")!)).toContainEqual({ key: "workers_kv_storage", type: "edit" });
  });
});
