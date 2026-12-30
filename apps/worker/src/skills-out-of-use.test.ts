/**
 * Out of use in the skills bank (docs/SKILLS-BANK.md 7), through core on both
 * adapter sets, as skills-publish.test.ts.
 *
 * SKT30 to SKT33 what is out of use and bringing it back, SKT34 and SKT35 rolling
 * back and retiring only what the admin saw.
 */
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { CATALOG, WEB_ONLY, type Principal } from "@10x-wiki/core";
import { adapters, agentFiles, ai, ana, approve, asSeen, bo, files, install, ivy, LONG, publishVia, reached, refusal, sam, skillMd, web, zed } from "./testing/skills";

for (const [name, make] of adapters) {
  describe(`skills bank: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    }, LONG);

    it("SKT30: what is out of use is listed for the bank's admins, latest first; bringing one back publishes its files as the next version", async () => {
      const s = await install(make);
      expect(await s.core.outOfUseSkills(sam)).toEqual([]);
      const refs = { path: "references/terms.md", content: "Terms \r\n✓\n" };
      await s.core.saveDraft(ana, { name: "pipeline", files: [...files("pipeline"), refs] }, ai);
      await approve(s.core, "pipeline");
      const was = (await s.core.readSkill(bo, "pipeline")).content;
      await s.core.saveDraft(ana, { name: "deal-desk", files: agentFiles("deal-desk") }, ai);
      await approve(s.core, "deal-desk");
      await publishVia(s.core, "short-lived");
      await s.core.saveDraft(ana, { name: "only-a-draft", files: files("only-a-draft") }, ai);
      await s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web);
      await s.core.retireSkill(sam, await asSeen(s.core, "deal-desk"), web);
      await s.core.rollbackSkill(sam, await asSeen(s.core, "short-lived"), web);
      const out = await s.core.outOfUseSkills(sam);
      expect(out.map((o) => [o.name, o.kind, o.how, o.by, o.content, o.next])).toEqual([
        ["short-lived", "skill", "rollback", sam.id, 1, 3],
        ["deal-desk", "agent", "retire", sam.id, 1, 2],
        ["pipeline", "skill", "retire", sam.id, 1, 2],
      ]);
      expect(out.every((o) => o.at === "2026-12-14T10:00:00.000Z")).toBe(true);
      // An open draft under the name is left as it is.
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { body: "# Another go\n" }) }, ai);
      const draft = await s.core.readDraft(ana, "pipeline");
      const change = (n: string) => out.find((o) => o.name === n)!.change;
      expect(await s.core.bringBackSkill(sam, { name: "pipeline", change: change("pipeline") }, web)).toMatchObject({ version: 2, published: true, note: "v2: reinstated with v1's content" });
      expect((await s.core.readSkill(bo, "pipeline")).content).toBe(was);
      expect((await s.core.readSkill(bo, "pipeline", refs.path)).content).toBe(refs.content);
      expect(await s.core.readDraft(ana, "pipeline")).toMatchObject({ draftRevision: draft.draftRevision, files: draft.files });
      expect((await s.core.auditLog(ivy)).entries[0]).toMatchObject({ action: "skill_rolled_back", detail: "pipeline v2: reinstated with v1's content" });
      expect(await s.core.bringBackSkill(sam, { name: "deal-desk", change: change("deal-desk") }, web)).toMatchObject({ version: 2, published: true });
      expect(await s.core.bringBackSkill(sam, { name: "short-lived", change: change("short-lived") }, web)).toMatchObject({ version: 3, published: true });
      expect((await s.core.listSkills(bo)).skills.map((k) => [k.name, k.kind, k.version])).toEqual([["deal-desk", "agent", 2], ["pipeline", "skill", 2], ["short-lived", "skill", 3]]);
      expect(await s.file(CATALOG)).toContain("v2: reinstated with v1's content");
      expect(await s.core.outOfUseSkills(sam)).toEqual([]);
      // A name used again for the other kind: the list says what it was last.
      await s.core.retireSkill(sam, await asSeen(s.core, "short-lived"), web);
      await s.core.saveDraft(ana, { name: "short-lived", files: agentFiles("short-lived") }, ai);
      await approve(s.core, "short-lived");
      await s.core.retireSkill(sam, await asSeen(s.core, "short-lived"), web);
      const [agent] = await s.core.outOfUseSkills(sam);
      expect(agent).toMatchObject({ name: "short-lived", kind: "agent", content: 4, next: 5 });
      await s.core.bringBackSkill(sam, { name: "short-lived", change: agent!.change }, web);
      expect((await s.core.listSkills(bo)).skills.find((k) => k.name === "short-lived")).toMatchObject({ kind: "agent", version: 5 });
    }, LONG);

    it("SKT31: bringing back acts only on what the admin saw: twice, at once, or from an old page, it never takes the skill away", async () => {
      const s = await install(make);
      const seen = async () => (await s.core.outOfUseSkills(sam)).find((o) => o.name === "pipeline")!.change;
      const versions = async () => (await s.core.skillHistory(bo, "pipeline")).map((v) => v.note);
      await publishVia(s.core, "pipeline", "# One\n");
      await s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web);
      const first = await seen();
      const both = await Promise.allSettled([1, 2].map(() => s.core.bringBackSkill(sam, { name: "pipeline", change: first }, web)));
      expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      const again = await refusal(s.core.bringBackSkill(sam, { name: "pipeline", change: first }, web));
      expect([again.code, again.message]).toEqual(["stale", "pipeline is published already, as v2. Nothing was changed."]);
      expect(both.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "stale", message: again.message } });
      expect(await versions()).toEqual(["v2: reinstated with v1's content", "retired (was v1, with v1's content)", "v1: published"]);
      // Retired again since: the old page's button doesn't count for the new retire.
      await s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web);
      const old = await refusal(s.core.bringBackSkill(sam, { name: "pipeline", change: first }, web));
      expect([old.code, old.message]).toEqual(["stale", "pipeline changed since you opened this page. Look again before you bring it back."]);
      // Written again and published by someone else since.
      const second = await seen();
      await publishVia(s.core, "pipeline", "# Written again\n");
      expect((await refusal(s.core.bringBackSkill(sam, { name: "pipeline", change: second }, web))).message).toBe("pipeline is published already, as v3. Nothing was changed.");
      expect((await s.core.readSkill(bo, "pipeline")).content).toContain("# Written again");
      // The latest change's own id doesn't help while it's published.
      const latest = (await s.core.skillHistory(sam, "pipeline"))[0]!.change;
      expect((await refusal(s.core.bringBackSkill(sam, { name: "pipeline", change: latest }, web))).code).toBe("stale");
      expect((await refusal(s.core.bringBackSkill(sam, { name: "never-was", change: latest }, web))).code).toBe("not_found");
      // Brought back, that rolled back, and brought back again.
      const text = (await s.core.readSkill(bo, "pipeline")).content;
      await s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web);
      expect(await s.core.bringBackSkill(sam, { name: "pipeline", change: await seen() }, web)).toMatchObject({ version: 4 });
      expect(await s.core.rollbackSkill(sam, await asSeen(s.core, "pipeline"), web)).toMatchObject({ version: 5, published: false });
      expect(await s.core.bringBackSkill(sam, { name: "pipeline", change: await seen() }, web)).toMatchObject({ version: 6, published: true, note: "v6: reinstated with v3's content" });
      expect((await s.core.readSkill(bo, "pipeline")).content).toBe(text);
    }, LONG);

    it("SKT32: only the bank's admins, themselves, in the web app; the refusal is the same for a name that never was", async () => {
      const s = await install(make);
      await publishVia(s.core, "pipeline");
      await s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web);
      const { change } = (await s.core.outOfUseSkills(sam))[0]!;
      const connected = reached(sam, { read: "all", write: "all" });
      const calls: [Principal, { trigger: "web" | "ai" | "obsidian" | "scheduled"; onBehalfOf?: Principal }][] = [[connected, web], [sam, ai], [sam, { trigger: "obsidian" }], [sam, { trigger: "scheduled" }], [sam, { trigger: "web", onBehalfOf: sam }]];
      for (const [who, acting] of calls) expect(await refusal(s.core.bringBackSkill(who, { name: "pipeline", change }, acting))).toMatchObject({ code: "read_only", message: WEB_ONLY });
      for (const who of [ana, bo, ivy, zed]) {
        const real = await refusal(s.core.bringBackSkill(who, { name: "pipeline", change }, web));
        const unknown = await refusal(s.core.bringBackSkill(who, { name: "never-was", change }, web));
        expect([real.code, real.message]).toEqual([unknown.code, unknown.message]);
        expect(real.code).not.toBe("not_found");
        expect((await refusal(s.core.outOfUseSkills(who))).code).toBe(real.code);
      }
      expect((await refusal(s.core.readSkill(bo, "pipeline"))).code).toBe("not_found");
    }, LONG);

    // On memory only: the simulator takes about a second a change, and the history is read the same way.
    it.runIf(name === "memory")("SKT33: a skill retired hundreds of changes ago is still listed, and comes back", async () => {
      const s = await install(make);
      await publishVia(s.core, "pipeline");
      await s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web);
      for (let i = 0; i < 230; i++) await s.publish("busy", skillMd("busy", { body: `# ${i}\n` }));
      expect(JSON.stringify((await s.core.skillsBankChanges(sam, 100)).changes)).not.toContain("retire: pipeline");
      const [out] = await s.core.outOfUseSkills(sam);
      expect(out).toMatchObject({ name: "pipeline", content: 1, next: 2 });
      expect(await s.core.bringBackSkill(sam, { name: "pipeline", change: out!.change }, web)).toMatchObject({ version: 2, published: true });
    }, LONG);

    it("SKT34: a roll back acts only on what the admin saw: twice, at once, from an old page or with no id, it changes nothing", async () => {
      const s = await install(make);
      const notes = async (n = "pipeline") => (await s.core.skillHistory(bo, n)).map((v) => v.note);
      const body = async () => (await s.core.readSkill(bo, "pipeline")).content;
      const changed = (v: number) => ["stale", `pipeline changed since you opened this page, and is now v${v}. Nothing was rolled back. Look again before you roll it back.`];
      const refused = async (input: { name: string; change: string }) => {
        const r = await refusal(s.core.rollbackSkill(sam, input, web));
        return [r.code, r.message];
      };
      await publishVia(s.core, "pipeline", "# Good\n");
      await publishVia(s.core, "pipeline", "# Bad\n");
      const open = await asSeen(s.core, "pipeline");
      const both = await Promise.allSettled([1, 2].map(() => s.core.rollbackSkill(sam, open, web)));
      expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(await body()).toContain("# Good");
      const before = { notes: await notes(), audit: (await s.core.auditLog(ivy)).entries.length, changes: (await s.core.skillsBankChanges(sam)).changes.length };
      expect(before.notes).toEqual(["v3: rollback to v1's content", "v2: published", "v1: published"]);
      for (const change of [open.change, "", "made-up"]) expect(await refused({ name: "pipeline", change })).toEqual(changed(3));
      // A refusal leaves nothing behind.
      expect({ notes: await notes(), audit: (await s.core.auditLog(ivy)).entries.length, changes: (await s.core.skillsBankChanges(sam)).changes.length }).toEqual(before);
      // From a fresh page a second roll back undoes the first; a draft saved meanwhile isn't a change to the skill.
      const fresh = await asSeen(s.core, "pipeline");
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { body: "# Draft\n" }) }, ai);
      expect(await s.core.rollbackSkill(sam, fresh, web)).toMatchObject({ version: 4, note: "v4: rollback to v2's content" });
      // Someone else publishes while the page is open.
      const old = await asSeen(s.core, "pipeline");
      await publishVia(s.core, "pipeline", "# Theirs\n");
      expect(await refused(old)).toEqual(changed(5));
      expect(await body()).toContain("# Theirs");
      // Nobody else learns anything from the id.
      const now = await asSeen(s.core, "pipeline");
      const words = async (who: Principal, input: { name: string; change: string }) => refusal(s.core.rollbackSkill(who, input, web)).then((r) => `${r.code}: ${r.message}`);
      for (const who of [ana, bo]) expect([await words(who, now), await words(who, old), await words(who, { name: "never-was", change: "x" })]).toEqual(Array(3).fill("read_only: Only the skills bank's admins can do that."));
      // An only version: the second press doesn't publish it again.
      await publishVia(s.core, "short-lived");
      const only = await asSeen(s.core, "short-lived");
      expect(await s.core.rollbackSkill(sam, only, web)).toMatchObject({ version: 2, published: false });
      expect(await refused(only)).toEqual(["stale", "short-lived isn't published any more. Nothing was changed."]);
      expect((await s.core.outOfUseSkills(sam)).map((o) => o.name)).toEqual(["short-lived"]);
    }, LONG);

    it("SKT35: retiring acts only on what the admin saw, in the same way", async () => {
      const s = await install(make);
      const refused = async (input: { name: string; change: string }) => {
        const r = await refusal(s.core.retireSkill(sam, input, web));
        return [r.code, r.message];
      };
      const changed = ["stale", "pipeline changed since you opened this page, and is now v2. Nothing was retired. Look again before you retire it."];
      await publishVia(s.core, "pipeline", "# One\n");
      const old = await asSeen(s.core, "pipeline");
      await publishVia(s.core, "pipeline", "# Theirs\n");
      const audit = (await s.core.auditLog(ivy)).entries.length;
      for (const change of [old.change, "", "made-up"]) expect(await refused({ name: "pipeline", change })).toEqual(changed);
      expect((await s.core.readSkill(bo, "pipeline")).content).toContain("# Theirs");
      expect((await s.core.auditLog(ivy)).entries.length).toBe(audit);
      const words = async (who: Principal, input: { name: string; change: string }) => refusal(s.core.retireSkill(who, input, web)).then((r) => `${r.code}: ${r.message}`);
      const open = await asSeen(s.core, "pipeline");
      for (const who of [ana, bo]) expect([await words(who, open), await words(who, old), await words(who, { name: "never-was", change: "x" })]).toEqual(Array(3).fill("read_only: Only the skills bank's admins can do that."));
      // A draft saved meanwhile isn't a change to the skill; two at once retire it once.
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { body: "# Draft\n" }) }, ai);
      const both = await Promise.allSettled([1, 2].map(() => s.core.retireSkill(sam, open, web)));
      expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(await refused(open)).toEqual(["stale", "pipeline isn't published any more. Nothing was changed."]);
      expect((await s.core.skillHistory(bo, "pipeline")).map((v) => v.note)).toEqual(["retired (was v2, with v2's content)", "v2: published", "v1: published"]);
      expect((await refusal(s.core.retireSkill(sam, { name: "never-was", change: "x" }, web))).code).toBe("not_found");
    }, LONG);
  });
}
