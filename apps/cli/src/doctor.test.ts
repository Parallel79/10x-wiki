/**
 * `npx 10x-wiki doctor`: what it says before an install, while an install
 * waits for a person, once it's green, and when something breaks. With
 * --json it's one object whose `next` tells an agent what to do.
 */
import { describe, expect, it } from "vitest";
import type { DoctorReport } from "./doctor";
import { main } from "./main";
import { acct, CHECK_TOKEN, TOKEN, world, type World } from "./world.testkit";

const FIRST = { token: TOKEN, cost: "yes", email: "owner@acme.com" };

async function report(w: World, args: string[] = []): Promise<{ code: number; r: DoctorReport }> {
  w.out.length = 0;
  const code = await main(["doctor", "--json", ...args], w.deps);
  return { code, r: JSON.parse(w.out.at(-1)!) as DoctorReport };
}

const installed = async (o: Parameters<typeof world>[0] = {}) => {
  const w = world({ replies: [FIRST], onPoll: (n, w) => n === 1 && w.cf.addKvKey("acct1", acct(w).kv[0]!.id, "grant:a:b"), ...o });
  expect(await main(["install"], w.deps)).toBe(0);
  return w;
};

describe("doctor", () => {
  it("before any install: not green, and the next step is the agent's: run install", async () => {
    const w = world();
    const { code, r } = await report(w);
    expect(code).toBe(1);
    expect(r.green).toBe(false);
    expect(r.install).toBeNull();
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([
      ["node", "ok"],
      ["network", "ok"],
      ["install", "fail"],
      ["connection", "skip"],
    ]);
    expect(r.next).toEqual({ id: "install", who: "agent", say: ["Run: npx 10x-wiki install --name 10x-wiki"] });
  });

  it("an old Node is the person's to fix", async () => {
    const w = world();
    w.deps = { ...w.deps, nodeVersion: "v18.19.0" };
    const { r } = await report(w);
    expect(r.checks[0]).toMatchObject({ id: "node", status: "fail", who: "person" });
    expect(r.next?.id).toBe("node");
  });

  it("while install waits for a person, next is that step, in the words to pass on", async () => {
    const w = world({ org: false, replies: [FIRST] });
    expect(await main(["install", "--no-wait"], w.deps)).toBe(20);
    const { r } = await report(w);
    expect(r.green).toBe(false);
    expect(r.next?.who).toBe("person");
    expect(r.next?.id).toBe("waiting");
    expect(r.next?.say.join(" ")).toContain("Zero Trust");
  });

  it("a wait whose process has stopped: next is the agent's, re-running install (the old page is gone)", async () => {
    const w = world({ paid: false, replies: [FIRST] });
    expect(await main(["install"], w.deps)).toBe(20); // waited 30 minutes, then stopped
    const state = (await import("./state")).loadState(w.home, "10x-wiki")!;
    state.waiting = { ...state.waiting!, pid: 4242 };
    (await import("./state")).saveState(w.home, state, []);
    let { r } = await report(w);
    expect(r.next).toMatchObject({ id: "waiting", who: "person" }); // the process is still there
    w.stopped = true;
    ({ r } = await report(w));
    expect(r.next).toMatchObject({ id: "waiting", who: "agent", say: ["Run: npx 10x-wiki install --name 10x-wiki", "It redoes only what's missing or broken."] });
  });

  it("after install: green, with the URLs, and nothing for anyone to do", async () => {
    const w = await installed();
    const calls = w.cf.calls.length;
    const { code, r } = await report(w);
    expect(code).toBe(0);
    expect(r.green).toBe(true);
    expect(r.install).toEqual({ name: "10x-wiki", url: "https://10x-wiki.acme.workers.dev", connectorUrl: "https://10x-wiki.acme.workers.dev/mcp", accountId: "acct1" });
    expect(r.checks.filter((c) => c.status !== "ok")).toEqual([]);
    expect(r.next).toBeNull();
    expect(w.cf.calls.slice(calls)).toEqual(["GET /"]); // no token: only the reachability check touches Cloudflare's API
  });

  it("green but not yet connected: next is connecting Claude, for the person", async () => {
    const w = world({ replies: [FIRST] });
    expect(await main(["install", "--no-wait"], w.deps)).toBe(0);
    const { r } = await report(w);
    expect(r.green).toBe(true);
    expect(r.next).toMatchObject({ id: "connection", who: "person" });
    expect(r.next!.say.join(" ")).toContain("https://10x-wiki.acme.workers.dev/mcp");
  });

  it("sign-in deleted in Cloudflare: provider fails, and next is re-running install", async () => {
    const w = await installed();
    acct(w).apps.length = 0;
    const { r } = await report(w);
    expect(r.green).toBe(false);
    expect(r.checks.find((c) => c.id === "provider")).toMatchObject({ status: "fail", who: "agent" });
    expect(r.next?.say[0]).toBe("Run: npx 10x-wiki install --name 10x-wiki");
  });

  it("secrets removed: sign-in settings fail", async () => {
    const w = await installed();
    acct(w).scripts.get("10x-wiki")!.secrets.delete("ACCESS_CLIENT_SECRET");
    const { r } = await report(w);
    expect(r.checks.find((c) => c.id === "sign_in")).toMatchObject({ status: "fail" });
  });

  it("the Worker deleted: the Worker check fails", async () => {
    const w = await installed();
    acct(w).scripts.delete("10x-wiki");
    const { r } = await report(w);
    expect(r.checks.find((c) => c.id === "worker")).toMatchObject({ status: "fail" });
  });

  it("--url checks an install made elsewhere, from outside only", async () => {
    const w = await installed();
    const other = world();
    other.cf.accounts.clear();
    for (const [k, v] of w.cf.accounts) other.cf.accounts.set(k, v);
    const { r } = await report(other, ["--url", "10x-wiki.acme.workers.dev"]);
    expect(r.install?.url).toBe("https://10x-wiki.acme.workers.dev");
    expect(r.checks.find((c) => c.id === "worker")?.status).toBe("ok");
    expect(r.checks.find((c) => c.id === "provider")?.status).toBe("skip");
  });

  it("--deep: a read-only token looks at the account and names drift in the sign-in app", async () => {
    const w = await installed({ replies: [FIRST, { token: CHECK_TOKEN }, { token: CHECK_TOKEN }] });
    const writes = w.writes().length;
    let { r } = await report(w, ["--deep"]);
    expect(r.green).toBe(true);
    expect(r.checks.map((c) => c.id)).toEqual(expect.arrayContaining(["zero_trust", "workers_paid", "worker_cf", "secrets", "access_app"]));
    // The check token has no KV permission, so the connection is read from the state.
    expect(r.checks.find((c) => c.id === "connection")?.status).toBe("ok");

    const app = acct(w).apps[0]!;
    (app as { allow_pkce_without_client_secret?: boolean }).saas_app!.allow_pkce_without_client_secret = true;
    ({ r } = await report(w, ["--deep"]));
    expect(r.checks.find((c) => c.id === "access_app")).toMatchObject({ status: "fail" });
    expect(r.checks.find((c) => c.id === "access_app")!.detail).toContain("Allow PKCE without client secret");
    expect(w.everything()).not.toContain(CHECK_TOKEN);
    expect(w.writes().length).toBe(writes); // the doctor changes nothing
  });

  it("--deep: the emailed code with Google is right; Google alone isn't (PAR-93)", async () => {
    const w = await installed({ replies: [FIRST, { token: CHECK_TOKEN }, { token: CHECK_TOKEN }] });
    const secret = "google-client-secret-value";
    const a = acct(w);
    const otp = a.idps[0]!.id;
    a.idps.push({ id: "goog", name: "Google", type: "google", config: { client_secret: secret } } as never);
    Object.assign(a.apps[0]!, { allowed_idps: [otp, "goog"], auto_redirect_to_identity: false });
    let { r } = await report(w, ["--deep"]);
    expect(r.checks.find((c) => c.id === "access_app")).toMatchObject({ status: "ok" });
    Object.assign(a.apps[0]!, { allowed_idps: ["goog"] });
    ({ r } = await report(w, ["--deep"]));
    expect(r.checks.find((c) => c.id === "access_app")).toMatchObject({ status: "fail", detail: expect.stringMatching(/guests can't sign in/) });
    expect(w.everything()).not.toContain(secret);
  });

  it("plain text for a person", async () => {
    const w = await installed();
    w.out.length = 0;
    expect(await main(["doctor"], w.deps)).toBe(0);
    expect(w.out.join("\n")).toContain("✓ Worker: https://10x-wiki.acme.workers.dev answers.");
    expect(w.out.join("\n")).toContain("All green.");
  });
});
