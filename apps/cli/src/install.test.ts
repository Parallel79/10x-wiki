/**
 * `npx 10x-wiki install` against a fake Cloudflare: a brand-new account end
 * to end, re-runs that skip what's done, resuming after a stop, the human
 * steps, and the rule that no secret is ever written anywhere.
 */
import { statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tokenGrants } from "@10x-wiki/adapter-cloudflare-api";
import { main } from "./main";
import { loadState, statePath } from "./state";
import { acct, TOKEN, world, type World } from "./world.testkit";

const FIRST = { token: TOKEN, cost: "yes", email: "Owner@Acme.com" };
const AGAIN = { token: TOKEN };

/** The client secret Cloudflare made for the app (the fake's), to search for. */
const clientSecrets = (w: World) => acct(w).apps.map((a) => a.saas_app?.client_secret ?? "").filter(Boolean);

function grantAfterPolls(n: number) {
  return (poll: number, w: World) => {
    if (poll === n) w.cf.addKvKey("acct1", acct(w).kv[0]!.id, "grant:9f8e:abc");
  };
}

const json = (w: World) => w.out.map((l) => JSON.parse(l) as Record<string, unknown>);

describe("install on a brand-new account", () => {
  it("does every step, waits for each human step, and ends connected", async () => {
    const w = world({
      org: false,
      paid: false,
      subdomain: null,
      replies: [FIRST],
      onPoll: (n, w) => {
        if (n === 2) acct(w).org = { name: "acme", auth_domain: "acme.cloudflareaccess.com" }; // the person turned on Zero Trust
        if (n === 4) acct(w).subscriptions = [{ rate_plan: { id: "workers_paid", public_name: "Workers Paid" } }]; // and upgraded
        if (n === 7) w.cf.addKvKey("acct1", acct(w).kv[0]!.id, "grant:9f8e:abc"); // and connected Claude
      },
    });
    const code = await main(["install", "--json"], w.deps);
    expect(code).toBe(0);

    const events = json(w);
    const humans = events.filter((e) => e["type"] === "human").map((e) => e["id"]);
    expect(humans).toEqual(["token", "zero_trust", "workers_paid", "connect"]);
    expect(events.find((e) => e["type"] === "human" && e["id"] === "workers_paid")!["say"]).toEqual(expect.arrayContaining([expect.stringContaining("US$5 a month")]));
    expect(JSON.stringify(events)).toContain("never enter payment details");

    // What Cloudflare now holds.
    const a = acct(w);
    expect(a.subdomain).toBe("wiki-k3f9q2"); // random, never from the account's name or an email
    const script = a.scripts.get("10x-wiki")!;
    expect(script.workersDev).toBe(true);
    expect([...script.secrets.keys()].sort()).toEqual(["ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET", "ACCESS_ISSUER", "INSTALL_ADMINS"]);
    expect(script.secrets.get("INSTALL_ADMINS")).toBe("owner@acme.com");
    expect(a.apps).toHaveLength(1);
    expect(a.apps[0]!.saas_app?.redirect_uris).toEqual(["https://10x-wiki.wiki-k3f9q2.workers.dev/callback"]);
    expect(a.idps.map((i) => i.type)).toEqual(["onetimepin"]);
    expect(a.kv.map((k) => k.title)).toEqual(["10x-wiki-oauth-kv"]);
    const bindings = script.settings.bindings.map((b) => b["name"]);
    expect(bindings).toEqual(expect.arrayContaining(["OAUTH_KV", "MEMBERS", "ARTIFACTS"]));
    expect(bindings).not.toContain("INSTALLER_URL"); // no installer address until D62 is decided

    // The summary.
    const summary = events.find((e) => e["type"] === "summary")!;
    expect(summary["workerUrl"]).toBe("https://10x-wiki.wiki-k3f9q2.workers.dev");
    expect(summary["connectorUrl"]).toBe("https://10x-wiki.wiki-k3f9q2.workers.dev/mcp");
    expect(summary["humanSteps"]).toBe(4);
    expect(summary["uninstall"]).toContain("npx 10x-wiki uninstall --name 10x-wiki");
    expect(JSON.stringify(summary["monthlyCost"])).toContain("US$5 a month");
    expect(JSON.stringify(summary["created"])).toContain("KV namespace");

    // The state: what was made, no secrets, private to the person.
    const state = loadState(w.home, "10x-wiki")!;
    expect(state.created).toMatchObject({ subdomain: "wiki-k3f9q2", worker: true, app: true });
    expect(state.created.otp).toBeTruthy();
    expect(state.created.policy).toBeTruthy();
    expect(state.connectedAt).toBeTruthy();
    expect(state.waiting).toBeNull();
    expect(state.humanSteps.map((h) => h.id)).toEqual(["token", "zero_trust", "workers_paid", "connect"]);
    expect(statSync(statePath(w.home, "10x-wiki")).mode & 0o777).toBe(0o600);

    // No secret anywhere the CLI wrote.
    const all = w.everything();
    expect(all).not.toContain(TOKEN);
    for (const s of clientSecrets(w)) expect(all).not.toContain(s);
  });

  it("in a terminal: the token is read hidden, and the same steps run", async () => {
    const w = world({ typed: [TOKEN, "yes", "owner@acme.com"], onPoll: grantAfterPolls(1) });
    const code = await main(["install"], w.deps);
    expect(code).toBe(0);
    expect(w.pages).toEqual([]); // no page needed
    expect(w.prompted[0]).toContain("Paste the Cloudflare token");
    expect(w.out.join("\n")).toContain('10x Wiki "10x-wiki" is installed.');
    expect(w.everything()).not.toContain(TOKEN);
  });

  it("a token already in CLOUDFLARE_API_TOKEN is used; the page asks only for the rest", async () => {
    const w = world({ env: { CLOUDFLARE_API_TOKEN: TOKEN }, replies: [{ cost: "yes" }], onPoll: grantAfterPolls(1) });
    const code = await main(["install", "--admin-email", "owner@acme.com"], w.deps);
    expect(w.err).toEqual([]);
    expect(code).toBe(0);
    expect(w.pages[0]!.fields.map((f) => f.name)).toEqual(["cost"]);
  });

  it("a wrong token is refused on the page in plain words, and the person tries again", async () => {
    const w = world({ replies: [{ ...FIRST, token: "not-a-real-token-but-long-enough-1234" }, FIRST], onPoll: grantAfterPolls(1) });
    expect(await main(["install"], w.deps)).toBe(0);
    expect(w.everything()).toContain("Cloudflare didn't accept the token");
    expect(w.everything()).not.toContain("not-a-real-token-but-long-enough-1234");
  });

  it("asks which account when the token sees several", async () => {
    const w = world({ extraAccounts: 1, replies: [FIRST, { account: "acct1" }], onPoll: grantAfterPolls(1) });
    expect(await main(["install"], w.deps)).toBe(0);
    expect(w.pages[1]!.fields[0]).toMatchObject({ kind: "choice", options: [{ value: "acct1", label: "Acme" }, { value: "acct2", label: "Other 2" }] });
    expect(acct(w).scripts.has("10x-wiki")).toBe(true);
  });

  it("a token without Billing read: the person confirms Workers Paid instead", async () => {
    const w = world({ perms: tokenGrants("install").filter((p) => !p.startsWith("billing")), replies: [FIRST, { paid: "yes" }], onPoll: grantAfterPolls(1) });
    expect(await main(["install"], w.deps)).toBe(0);
    expect(w.pages[1]!.title).toBe("Confirm Workers Paid");
  });
});

describe("re-running", () => {
  it("an install where Google was turned on: nothing changes; and fixing something else keeps Google (PAR-93)", async () => {
    const w = world({ replies: [FIRST, AGAIN, AGAIN, AGAIN], onPoll: grantAfterPolls(1) });
    expect(await main(["install"], w.deps)).toBe(0);
    expect(w.out.join("\n")).toContain("Cloudflare emails you a code (or choose Google, if you turned it on)");
    const secret = "google-client-secret-value";
    const a = acct(w);
    const otp = a.idps[0]!.id;
    a.idps.push({ id: "goog", name: "Google", type: "google", config: { client_secret: secret } } as never);
    Object.assign(a.apps[0]!, { allowed_idps: [otp, "goog"], auto_redirect_to_identity: false });
    const before = w.writes().length;
    expect(await main(["install"], w.deps)).toBe(0);
    expect(w.writes().length).toBe(before);

    a.apps[0]!.saas_app!.redirect_uris = ["https://old.example/callback"];
    w.out.length = 0;
    expect(await main(["install"], w.deps)).toBe(0);
    expect(a.apps).toHaveLength(1);
    expect(a.apps[0]).toMatchObject({ allowed_idps: [otp, "goog"], auto_redirect_to_identity: false });
    expect(w.out.join("\n")).toContain("People sign in with the emailed code (One-time PIN) or Google");
    expect(w.out.join("\n")).not.toContain("sign-in-with-google");
    expect(w.everything()).not.toContain(secret);

    // The app was deleted in Cloudflare: nothing to read Google from, so say how to turn it on again.
    a.apps.length = 0;
    w.out.length = 0;
    expect(await main(["install"], w.deps)).toBe(0);
    expect(w.out.join("\n")).toContain("it has to be turned on again. How: https://10x-wiki.acme.workers.dev/docs/install/sign-in-with-google");
  });

  it("skips everything already done and changes nothing in Cloudflare", async () => {
    const w = world({ replies: [FIRST, AGAIN], onPoll: grantAfterPolls(1) });
    expect(await main(["install"], w.deps)).toBe(0);
    const before = w.writes().length;
    w.out.length = 0;
    expect(await main(["install", "--json"], w.deps)).toBe(0);
    expect(w.writes().length).toBe(before); // GETs only
    const steps = json(w).filter((e) => e["type"] === "step" && e["status"] === "skipped").map((e) => e["id"]);
    expect(steps).toEqual(["zero_trust", "workers_paid", "subdomain", "worker", "sign_in", "first_admin", "connect"]);
    expect(w.pages[1]!.fields.map((f) => f.name)).toEqual(["token"]); // the cost and the email aren't asked twice
    expect(loadState(w.home, "10x-wiki")!.humanSteps.filter((h) => h.id === "token")).toHaveLength(1);
  });

  it("repairs sign-in if the Access app was deleted, and keeps the first admin", async () => {
    const w = world({ replies: [FIRST, AGAIN], onPoll: grantAfterPolls(1) });
    await main(["install"], w.deps);
    const a = acct(w);
    a.apps.length = 0;
    a.scripts.get("10x-wiki")!.secrets.set("INSTALL_ADMINS", "owner@acme.com");
    expect(await main(["install"], w.deps)).toBe(0);
    expect(a.apps).toHaveLength(1);
    expect(loadState(w.home, "10x-wiki")!.clientId).toBe(a.apps[0]!.saas_app?.client_id);
  });

  it("--no-wait stops at a human step with exit 20, and a re-run picks up there", async () => {
    const w = world({ org: false, replies: [FIRST, AGAIN] });
    expect(await main(["install", "--no-wait", "--json"], w.deps)).toBe(20);
    const state = loadState(w.home, "10x-wiki")!;
    expect(state.waiting?.id).toBe("zero_trust");
    expect(json(w).at(-1)).toMatchObject({ type: "error", code: "waiting_for_person", step: "zero_trust" });
    expect(acct(w).scripts.size).toBe(0); // nothing deployed before the account is ready

    acct(w).org = { name: "acme", auth_domain: "acme.cloudflareaccess.com" };
    w.out.length = 0;
    expect(await main(["install", "--no-wait", "--json"], w.deps)).toBe(0);
    const events = json(w);
    expect(events.find((e) => e["id"] === "zero_trust")).toMatchObject({ status: "skipped" });
    expect(events.at(-1)).toMatchObject({ type: "human", id: "connect", waiting: false });
    expect(loadState(w.home, "10x-wiki")!.waiting).toBeNull();
  });

  it("an older 10x Wiki of the same name is updated in place, keeping its secrets and KV", async () => {
    const w = world({ replies: [FIRST, AGAIN], onPoll: grantAfterPolls(1) });
    await main(["install"], w.deps);
    const kv = acct(w).kv[0]!.id;
    w.deps = { ...w.deps, release: { ...w.deps.release, version: "0.3.0" } };
    expect(await main(["install"], w.deps)).toBe(0);
    expect(acct(w).kv.map((k) => k.id)).toEqual([kv]);
    expect(acct(w).scripts.get("10x-wiki")!.secrets.has("ACCESS_CLIENT_SECRET")).toBe(true);
    expect(loadState(w.home, "10x-wiki")!.deployedVersion).toBe("0.3.0");
  });
});

describe("refusals", () => {
  it("never takes a token on the command line", async () => {
    const w = world();
    expect(await main(["install", "--token", TOKEN], w.deps)).toBe(2);
    expect(w.everything()).not.toContain(TOKEN);
    expect(w.cf.calls).toEqual([]);
  });

  it("won't touch a Worker of the same name that isn't 10x Wiki", async () => {
    const w = world({ replies: [FIRST] });
    w.cf.addScript("acct1", "10x-wiki", [{ name: "X", type: "plain_text" }]);
    expect(await main(["install"], w.deps)).toBe(1);
    expect(w.err.join("\n")).toContain("isn't 10x Wiki. Nothing was changed.");
    expect(w.writes()).toEqual([]);
  });

  it("the person saying no to the cost stops it, with nothing made", async () => {
    const w = world({ typed: [TOKEN, "no"] });
    expect(await main(["install"], w.deps)).toBe(3);
    expect(w.writes()).toEqual([]);
  });

  it("a bad --name or --subdomain is refused before anything is asked", async () => {
    const w = world();
    expect(await main(["install", "--name", "-bad-"], w.deps)).toBe(2);
    expect(await main(["install", "--subdomain", "Not OK"], w.deps)).toBe(1);
    expect(await main(["install", "--admin-email", "not-an-email"], w.deps)).toBe(1);
    expect(w.pages).toEqual([]);
  });

  it("stops waiting after 30 minutes with exit 20; the state says what's pending", async () => {
    const w = world({ paid: false, replies: [FIRST] });
    expect(await main(["install"], w.deps)).toBe(20);
    expect(loadState(w.home, "10x-wiki")!.waiting?.id).toBe("workers_paid");
    expect(w.polls).toBe(360);
  });
});
