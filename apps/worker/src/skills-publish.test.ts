/**
 * Publishing in the skills bank, stage SK2 (docs/SKILLS-BANK.md 7), through core
 * on both adapter sets, as skills.test.ts.
 *
 * SKT9 and SKT10 who may publish, SKT11 stale approval, SKT12 exact bytes, SKT13
 * and SKT14 versions, roll back and retire. What is out of use, and acting only
 * on what the admin saw, are in skills-out-of-use.test.ts.
 */
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { CATALOG, RESOLVER, WEB_ONLY, type Principal } from "@10x-wiki/core";
import { adapters, ai, ana, approve, asSeen, bo, files, install, ivy, LONG, publishVia, reached, refusal, reviewed, sam, skillMd, web } from "./testing/skills";

for (const [name, make] of adapters) {
  describe(`skills bank: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    }, LONG);

    it("SKT9: a contributor can't approve, roll back or retire; an admin can, in the web", async () => {
      const s = await install(make);
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline") }, ai);
      const seen = await reviewed(s.core, "pipeline", ana);
      expect((await refusal(s.core.approveSkill(ana, { name: "pipeline", reviewed: seen }, web))).code).toBe("read_only");
      const v1 = await approve(s.core, "pipeline");
      expect(v1).toMatchObject({ name: "pipeline", version: 1, selfApproved: false });
      expect((await refusal(s.core.rollbackSkill(ana, await asSeen(s.core, "pipeline"), web))).code).toBe("read_only");
      expect((await refusal(s.core.retireSkill(ana, await asSeen(s.core, "pipeline"), web))).code).toBe("read_only");
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { body: "# Two\n" }) }, ai);
      expect((await refusal(s.core.sendBackSkill(ana, { name: "pipeline", comment: "no" }, web))).code).toBe("read_only");
      await s.core.sendBackSkill(sam, { name: "pipeline", comment: "Say which page to read." }, web);
      const sent = await s.core.readDraft(ana, "pipeline");
      expect(sent.review).toContain("Say which page to read.");
      expect((await s.core.listSkills(ana)).drafts?.[0]?.sentBack).toBe(true);
      // The review comment stays when the author saves again, and goes when the draft is published.
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { body: "# Three\n" }), draftRevision: sent.draftRevision }, ai);
      expect((await s.core.readDraft(ana, "pipeline")).review).toContain("Say which page");
      expect((await approve(s.core, "pipeline")).version).toBe(2);
      expect(await s.storage.list(s.ctx, s.bank, "drafts/skills/pipeline/")).toEqual([]);
      await s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web);
      expect((await s.core.rollbackSkill(sam, await asSeen(s.core, "pipeline"), web)).published).toBe(true);
    }, LONG);

    it("SKT10: approve, send back, roll back and retire refuse an AI app, a device, an agent and any trigger but web", async () => {
      const s = await install(make);
      await publishVia(s.core, "pipeline");
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { body: "# Next\n" }) }, ai);
      const seen = await reviewed(s.core, "pipeline");
      const connected = reached(sam, { read: "all", write: "all" });
      const calls: [string, Principal, { trigger: "web" | "ai" | "obsidian" | "scheduled"; onBehalfOf?: Principal }][] = [
        ["connection with reach", connected, web],
        ["trigger ai", sam, ai],
        ["trigger obsidian", sam, { trigger: "obsidian" }],
        ["trigger scheduled", sam, { trigger: "scheduled" }],
        ["an agent for the admin", sam, { trigger: "web", onBehalfOf: sam }],
      ];
      for (const [label, who, acting] of calls) {
        for (const call of [
          () => s.core.approveSkill(who, { name: "pipeline", reviewed: seen }, acting),
          () => s.core.sendBackSkill(who, { name: "pipeline", comment: "x" }, acting),
          () => s.core.rollbackSkill(who, { name: "pipeline", change: "any" }, acting),
          () => s.core.retireSkill(who, { name: "pipeline", change: "any" }, acting),
        ]) {
          const r = await refusal(call());
          expect({ label, code: r.code, message: r.message }).toEqual({ label, code: "read_only", message: WEB_ONLY });
        }
      }
      expect((await s.core.listSkills(bo)).skills.map((k) => k.version)).toEqual([1]);
    }, LONG);

    it("SKT11: a draft changed after the admin opened it is refused as stale at approve", async () => {
      const s = await install(make);
      const first = await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline") }, ai);
      const seen = await reviewed(s.core, "pipeline");
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { body: "# Changed after review\n" }), draftRevision: first.draftRevision }, ai);
      const r = await refusal(s.core.approveSkill(sam, { name: "pipeline", reviewed: seen }, web));
      expect(r.code).toBe("stale");
      expect(r.message).toBe("The draft changed since you opened it. Review it again.");
      // A file added since is stale too.
      const now = await s.core.readDraft(sam, "pipeline");
      const before = Object.fromEntries(now.files.map((f) => [f.path, f.revision]));
      await s.core.saveDraft(ana, { name: "pipeline", files: [...files("pipeline", { body: "# Changed after review\n" }), { path: "tests.md", content: "## Ask\n" }], draftRevision: now.draftRevision }, ai);
      expect((await refusal(s.core.approveSkill(sam, { name: "pipeline", reviewed: before }, web))).code).toBe("stale");
      expect((await s.core.listSkills(bo)).skills).toEqual([]);
    }, LONG);

    it("SKT12: what is published is the approved draft, byte for byte", async () => {
      const s = await install(make);
      const odd = skillMd("pipeline", { body: "# Pipeline\r\n\r\nTrailing spaces   \r\nUnicode ✓ café — “quotes”\n\n\n" });
      await s.core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: odd }, { path: "references/terms.md", content: "Terms\n" }] }, ai);
      const draft = await s.core.readDraft(sam, "pipeline");
      expect(draft.files.find((f) => f.path === "SKILL.md")?.content).toBe(odd);
      await approve(s.core, "pipeline");
      expect((await s.core.readSkill(bo, "pipeline")).content).toBe(odd);
      expect(await s.file("skills/pipeline/SKILL.md")).toBe(odd);
      expect((await s.core.readSkill(bo, "pipeline", "references/terms.md")).content).toBe("Terms\n");
      // A draft is never served, and says the same as an unknown name (SKT23's rule, in core).
      await s.core.saveDraft(ana, { name: "only-a-draft", files: files("only-a-draft") }, ai);
      const draftOnly = await refusal(s.core.readSkill(bo, "only-a-draft"));
      const unknown = await refusal(s.core.readSkill(bo, "never-was"));
      expect([draftOnly.code, unknown.code]).toEqual(["not_found", "not_found"]);
      expect(draftOnly.message.replace("only-a-draft", "X")).toBe(unknown.message.replace("never-was", "X"));
    }, LONG);

    it("SKT13: v1, v2; rollback serves v1's bytes as v3; rolling back the rollback serves v2's as v4; all in the history and audit log", async () => {
      const s = await install(make);
      await publishVia(s.core, "pipeline", "# One\n");
      const v1 = (await s.core.readSkill(bo, "pipeline")).content;
      await publishVia(s.core, "pipeline", "# Two\n");
      const v2 = (await s.core.readSkill(bo, "pipeline")).content;
      // An open draft isn't touched by a rollback.
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { body: "# Draft three\n" }) }, ai);
      const back = await s.core.rollbackSkill(sam, await asSeen(s.core, "pipeline"), web);
      expect(back).toMatchObject({ version: 3, published: true, note: "v3: rollback to v1's content" });
      expect((await s.core.readSkill(bo, "pipeline")).content).toBe(v1);
      expect((await s.core.readSkill(bo, "pipeline")).skill.version).toBe(3);
      expect((await s.core.readDraft(ana, "pipeline")).files[0]!.content).toContain("# Draft three");
      const again = await s.core.rollbackSkill(sam, await asSeen(s.core, "pipeline"), web);
      expect(again).toMatchObject({ version: 4, note: "v4: rollback to v2's content" });
      expect((await s.core.readSkill(bo, "pipeline")).content).toBe(v2);
      expect((await s.core.skillHistory(bo, "pipeline")).map((v) => v.note)).toEqual(["v4: rollback to v2's content", "v3: rollback to v1's content", "v2: published", "v1: published"]);
      expect(await s.file(CATALOG)).toContain("v4: rollback to v2's content");
      const audit = (await s.core.auditLog(ivy)).entries.filter((e) => e.action.startsWith("skill_")).map((e) => [e.action, e.detail]);
      expect(audit).toEqual([
        ["skill_rolled_back", "pipeline v4: rollback to v2's content"],
        ["skill_rolled_back", "pipeline v3: rollback to v1's content"],
        ["skill_published", "pipeline v2"],
        ["skill_published", "pipeline v1"],
      ]);
      const kinds = (await s.storage.listChanges(s.ctx, s.bank)).changes.map((c) => c.meta.kind).filter((k) => k === "publish" || k === "rollback");
      expect(kinds).toEqual(["publish", "publish", "rollback", "rollback"]);
      // Who drafted, and an admin who drafts and approves their own is marked.
      expect((await s.core.listSkills(bo)).skills[0]!.version).toBe(4);
      await s.core.saveDraft(sam, { name: "own-skill", files: files("own-skill") }, web);
      expect((await approve(s.core, "own-skill")).selfApproved).toBe(true);
      expect(await s.file(CATALOG)).toContain("drafted and approved by the same person");
      expect(await s.file(CATALOG)).toMatch(/\| own-skill \| .* \| sam@example.com \|/);
    }, LONG);

    it("SKT14: a retired skill leaves every list and get_skill; rollback reinstates it", async () => {
      const s = await install(make);
      await publishVia(s.core, "pipeline");
      await publishVia(s.core, "board-pack");
      await s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web);
      expect((await s.core.listSkills(bo)).skills.map((k) => k.name)).toEqual(["board-pack"]);
      expect(await s.file(CATALOG)).not.toContain('"name":"pipeline"');
      expect(await s.file(CATALOG)).not.toContain("| pipeline |");
      expect(await s.file(RESOLVER)).not.toContain("**pipeline**");
      expect(JSON.stringify(await s.core.brief(bo))).not.toMatch(/"pipeline"/);
      expect((await refusal(s.core.readSkill(bo, "pipeline"))).code).toBe("not_found");
      expect((await refusal(s.core.retireSkill(sam, await asSeen(s.core, "pipeline"), web))).code).toBe("not_found");
      expect((await s.core.auditLog(ivy)).entries[0]).toMatchObject({ action: "skill_retired", detail: "pipeline (was v1)" });
      const back = await s.core.rollbackSkill(sam, await asSeen(s.core, "pipeline"), web);
      expect(back).toMatchObject({ version: 2, published: true, note: "v2: reinstated with v1's content" });
      expect((await s.core.listSkills(bo)).skills.map((k) => [k.name, k.version])).toEqual([["board-pack", 1], ["pipeline", 2]]);
      // Rolling back a first publish leaves nothing published.
      await publishVia(s.core, "short-lived");
      expect(await s.core.rollbackSkill(sam, await asSeen(s.core, "short-lived"), web)).toMatchObject({ version: 2, published: false });
      expect((await s.core.listSkills(bo)).skills.map((k) => k.name)).toEqual(["board-pack", "pipeline"]);
      expect((await refusal(s.core.rollbackSkill(sam, await asSeen(s.core, "never-was"), web))).code).toBe("not_found");
    }, LONG);
  });
}
