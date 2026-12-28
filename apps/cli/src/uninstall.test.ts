/**
 * `npx 10x-wiki uninstall`: it warns about the backup, needs a person to
 * type the name, deletes only what install made, deletes nothing when a
 * permission is missing, and finishes a removal that stopped half way.
 */
import { describe, expect, it } from "vitest";
import { main } from "./main";
import { loadState } from "./state";
import { acct, NO_ARTIFACTS_TOKEN, REMOVE_TOKEN, TOKEN, world } from "./world.testkit";

const FIRST = { token: TOKEN, cost: "yes", email: "owner@acme.com" };
const REMOVE = { token: REMOVE_TOKEN, backup: "yes", confirm: "10x-wiki" };

async function installed(replies: Record<string, string>[]) {
  const w = world({ subdomain: null, replies: [FIRST, ...replies] });
  expect(await main(["install", "--no-wait"], w.deps)).toBe(0);
  w.cf.addArtifactRepo("acct1", "10x-wiki", "b-1a2b3c4d");
  w.cf.addArtifactRepo("acct1", "10x-wiki", "doctor");
  w.out.length = 0;
  return w;
}

describe("uninstall", () => {
  it("warns to download a backup, then removes everything install made", async () => {
    const w = await installed([REMOVE]);
    const a = acct(w);
    expect(await main(["uninstall"], w.deps)).toBe(0);
    const said = w.out.join("\n");
    expect(said).toContain("Download a copy of everything first: open https://10x-wiki.wiki-k3f9q2.workers.dev/admin/download");
    expect(w.pages.at(-1)!.fields.map((f) => f.name)).toEqual(["token", "backup", "confirm"]);
    expect(a.scripts.size).toBe(0);
    expect(a.kv).toEqual([]);
    expect(a.apps).toEqual([]);
    expect(a.artifacts.size).toBe(0);
    expect(a.policies).toEqual([]);
    expect(a.idps).toEqual([]);
    expect(loadState(w.home, "10x-wiki")).toBeNull();
    expect(said).toContain("Left as it was: your Cloudflare account, Zero Trust");
    expect(a.subdomain).toBe("wiki-k3f9q2"); // account-level, left alone
    expect(w.everything()).not.toContain(REMOVE_TOKEN);
  });

  it("without Artifacts on the token: names the box to tick, and deletes nothing", async () => {
    const w = await installed([{ ...REMOVE, token: NO_ARTIFACTS_TOKEN }]);
    const before = w.writes().length;
    expect(await main(["uninstall"], w.deps)).toBe(1);
    expect(w.err.join("\n")).toContain('tick "Artifacts → Edit" by hand');
    expect(w.writes().length).toBe(before);
    expect(acct(w).scripts.size).toBe(1);
  });

  it("the typed name must match, in a terminal too; nothing is deleted otherwise", async () => {
    const w = world({ replies: [FIRST] });
    await main(["install", "--no-wait"], w.deps);
    const before = w.writes().length;
    w.deps = { ...w.deps, prompter: { hidden: async () => REMOVE_TOKEN, line: async (q) => (q.includes("Type yes") ? "yes" : "10x-wik") } };
    expect(await main(["uninstall"], w.deps)).toBe(3);
    expect(w.writes().length).toBe(before);
  });

  it("keeps the policy and One-time PIN that another Access app still uses", async () => {
    const w = await installed([REMOVE]);
    const a = acct(w);
    const policy = a.policies[0]!;
    a.apps.push({ id: "other", name: "Payroll", type: "saas", allowed_idps: [a.idps[0]!.id], policies: [{ id: policy.id }] });
    expect(await main(["uninstall"], w.deps)).toBe(0);
    expect(a.apps.map((x) => x.id)).toEqual(["other"]);
    expect(a.policies).toEqual([policy]);
    expect(a.idps).toHaveLength(1);
  });

  it("leaves a Google login method in place (PAR-93)", async () => {
    const w = await installed([REMOVE]);
    const a = acct(w);
    a.idps.push({ id: "goog", name: "Google", type: "google" });
    a.apps[0]!.allowed_idps = [a.idps[0]!.id, "goog"];
    expect(await main(["uninstall"], w.deps)).toBe(0);
    expect(a.apps).toEqual([]);
    expect(a.idps.map((i) => i.id)).toEqual(["goog"]);
  });

  it("an install whose state file is lost is found by name, and removed", async () => {
    const w = await installed([REMOVE]);
    const { rmSync } = await import("node:fs");
    rmSync(`${w.home}/.10x-wiki`, { recursive: true });
    expect(await main(["uninstall"], w.deps)).toBe(0);
    expect(acct(w).scripts.size).toBe(0);
    expect(acct(w).apps).toEqual([]);
    expect(acct(w).kv).toEqual([]);
  });

  it("running it again after a half-finished removal finishes it", async () => {
    const w = await installed([REMOVE, REMOVE]);
    w.cf.failNext(/^DELETE \/accounts\/acct1\/workers\/scripts\/10x-wiki$/, 503);
    expect(await main(["uninstall"], w.deps)).toBe(1);
    expect(acct(w).apps).toEqual([]); // the app went before the failure
    expect(acct(w).scripts.size).toBe(1);
    expect(await main(["uninstall"], w.deps)).toBe(0);
    expect(acct(w).scripts.size).toBe(0);
    expect(acct(w).kv).toEqual([]);
  });

  it("won't delete a Worker of that name that isn't 10x Wiki", async () => {
    const w = world({ replies: [REMOVE] });
    w.cf.addScript("acct1", "10x-wiki", [{ name: "X", type: "plain_text" }]);
    expect(await main(["uninstall"], w.deps)).toBe(1);
    expect(acct(w).scripts.size).toBe(1);
  });
});
