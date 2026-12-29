/**
 * Publishing in the skills bank, stage SK2 (docs/SKILLS-BANK.md 7), through core
 * on both adapter sets, as skills.test.ts.
 *
 * SKT9 and SKT10 who may publish, SKT11 stale approval, SKT12 exact bytes, SKT13
 * and SKT14 versions, roll back and retire, SKT30 to SKT33 what is out of use and
 * bringing it back, SKT34 and SKT35 acting only on what the admin saw.
 */
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { CATALOG, RESOLVER, WEB_ONLY, type Principal } from "@10x-wiki/core";
import { adapters, agentFiles, ai, ana, approve, asSeen, bo, files, install, ivy, LONG, publishVia, reached, refusal, reviewed, sam, skillMd, web, zed } from "./testing/skills";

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
