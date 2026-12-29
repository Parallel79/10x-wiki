/**
 * Review (PAR-102) and retired skills (PAR-106), on both adapter sets, as
 * web-skills.test.ts: every open draft once, in the order to approve them, and
 * what the bank's admins can bring back from Activity.
 */
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { Refused, type Core, type Principal } from "@10x-wiki/core";
import { adapters, ai, ana, authoring, bo, confirmForm, decode, library as libraryOf, LONG, main, outOfUse, press, queue, sam, skillMd, text, web, withBank } from "./testing/web-skills";

for (const [name, make] of adapters) {
  describe(`web skills: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });
    const library = () => libraryOf(make);

    it("Review (PAR-102, A3): every draft once, grouped by agent; approved from the top, no agent comes before a skill it needs", async () => {
      const s = await library();
      const { save, approve } = authoring(s.core);
      await save("quote", { use: "Someone wants a price or a discount." });
      await save("customer-brief", { use: "A call is coming up soon." });
      await save("tidy-up", { use: "A folder is a mess." });
      await save("new-lead", { use: "Leading.", skills: "secret-plan, minutes, quote, ghost" });
      const at = async (who = sam) => main((await web(s.core, who, "/skills/review")).html);
      const first = await at();
      expect(queue(first)).toEqual([
        // secret-plan is account-lead's too, and quote sales-desk's: they go in the first group.
        ["new-lead", ["1 · secret-plan", "2 · quote", "3 · new-lead (Waits for secret-plan; Needs ghost: not published, and no draft)"]],
        ["account-lead", ["4 · customer-brief"]],
        ["On their own", ["5 · tidy-up"]],
      ]);
      expect(first).toContain('<span class="chip role">New agent</span><span class="review-progress">2 of 4 skills published</span>');
      expect(first).toContain("New skill · no errors · by ana");
      expect(first).toContain("Changes a published skill · no errors");
      expect(first).toContain('Review <span class="count">5</span>');
      for (const [, href] of first.matchAll(/<a class="btn ghost" href="([^"]+)"/g)) expect(href).toMatch(/^\/skills\/s\/[a-z-]+\/draft$/);
      expect(queue(await at(ana))).toEqual(queue(first)); // a contributor sees the same list
      expect(await at(ana)).not.toContain("Approve from the top");
      // From the top, looking again after each.
      const order: string[] = [];
      for (let page = first; queue(page).length; page = await at()) {
        const top = (queue(page)[0]![1] as string[])[0]!;
        expect(top).not.toContain("Waits for");
        order.push(top.replace(/^1 · /, "").replace(/ \(.*/, ""));
        await approve(order.at(-1)!);
      }
      expect(order).toEqual(["secret-plan", "quote", "new-lead", "customer-brief", "tidy-up"]);
      expect(await at()).toContain("No open drafts");
    }, LONG);

    it("Review lists every draft past 50, reads agents' drafts first, and copes with drafts and agents it can't read", async () => {
      const s = await withBank(make);
      await authoring(s.core).save("lead", { use: "Leading.", skills: "skill-59" });
      const real = await s.core.listSkills(sam);
      const drafts = [...Array.from({ length: 60 }, (_, i) => ({ name: `skill-${String(i).padStart(2, "0")}`, kind: "skill" as const, draftRevision: "r", published: false, sentBack: i === 3 })), ...real.drafts!];
      const read: string[] = [];
      const many: Core = { ...s.core, listSkills: async () => ({ ...real, drafts }), readDraft: async (p, n) => { read.push(n); return s.core.readDraft(p, n); } };
      const page = main((await web(many, sam, "/skills/review")).html);
      const rows = queue(page);
      expect(rows[0]).toEqual(["lead", ["1 · skill-59", "2 · lead (Waits for skill-59)"]]);
      expect(rows[1]![1]).toHaveLength(59);
      expect(read).toHaveLength(50);
      expect(read.slice(0, 2)).toEqual(["lead", "skill-59"]);
      expect(page).toContain("11 drafts are listed without their checks.");
      expect(decode(page)).toContain("New skill · its checks couldn't be read"); // skill-00 has no file here
      expect(page).toContain("<span>New skill</span>"); // past the 50
      expect(page).toContain("New skill · sent back");
      const unread: Core = { ...many, readDraft: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      const worse = main((await web(unread, sam, "/skills/review")).html);
      expect(queue(worse)[0]).toEqual(["lead", ["1 · lead"]]);
      expect(queue(worse)[1]![1]).toHaveLength(60);
      expect(worse).toContain("The skills of lead couldn't be read, so it may come before one it needs.");
      // Only an agent's draft is open, and another agent is published: nothing is wrong.
      const other = { name: "other", kind: "agent" as const, description: "", useWhen: "", dontUseWhen: "", version: 1, owner: "", approvedBy: "", approvedAt: "", note: "" };
      const agentOnly: Core = { ...s.core, listSkills: async () => ({ ...real, skills: [other] }) };
      expect(main((await web(agentOnly, sam, "/skills/review")).html)).not.toContain("couldn't be read");
      // A published agent that can't be read: its drafted skill is on its own, and the page says why.
      const noFacts: Core = { ...many, listSkills: async () => ({ ...real, skills: [other], drafts }), agentUses: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      expect(main((await web(noFacts, sam, "/skills/review")).html)).toContain("The skills of other couldn't be read, so a draft it uses may be under On their own.");
      // A sign-in that ends midway ends the request.
      const ended: Core = { ...many, readDraft: async () => { throw new Refused("not_signed_in", "Sign in again."); } };
      await expect(web(ended, sam, "/skills/review")).rejects.toMatchObject({ code: "not_signed_in" }); // the host sends them to sign in
    }, LONG);

    it("a retired skill (PAR-106): Activity lists it for the bank's admins, and Bring back publishes it again with the web app alone", async () => {
      const s = await library();
      expect(outOfUse(main((await web(s.core, sam, "/skills/activity")).html))).toBeNull(); // nothing to list, not even a draft-only name
      const before = (await s.core.readSkill(bo, "quote")).content;
      const askRetire = main((await web(s.core, sam, "/skills/s/quote?confirm=retire")).html);
      expect(askRetire).toContain("No AI gets it any more, and it leaves the library. Its history keeps it, and an admin can bring it back from Activity.");
      const retired = await press(s.core, sam, "quote", "retire");
      const said = main((await web(s.core, sam, retired.location!)).html);
      expect(said).toContain("Retired.");
      expect(said).toContain('No AI gets it any more. Its history keeps it, and an admin can <a href="/skills/activity#out-of-use">bring it back from Activity</a>.');
      expect(main((await web(s.core, sam, "/skills/s/sales-desk?confirm=rollback")).html)).toContain("it leaves the library. An admin can bring it back from Activity.");
      const undone = await press(s.core, sam, "sales-desk", "rollback");
      const saidToo = main((await web(s.core, sam, undone.location!)).html);
      expect(saidToo).toContain("Rolled back. Nothing is published under that name now.");
      expect(saidToo).toContain('<a href="/skills/activity#out-of-use">bring it back from Activity</a>');
      await s.core.saveDraft(ana, { name: "quote", files: [{ path: "SKILL.md", content: skillMd("quote", "# Another go\n") }] }, ai);

      const activity = main((await web(s.core, sam, "/skills/activity")).html);
      const [desk, quote] = outOfUse(activity)!;
      expect(outOfUse(activity)).toHaveLength(2);
      expect([desk!.name, quote!.name]).toEqual(["sales-desk", "quote"]);
      expect(desk!.words).toContain("Agent · rolled back by sam · ");
      expect(desk!.words).not.toContain("Draft open");
      expect(quote!.words).toMatch(/Draft open.*Skill · retired by sam · /);
      const order = [">Needs attention</h2>", ">Out of use</h2>", ">History</h2>"].map((h) => activity.indexOf(h));
      expect(order[0]).toBeGreaterThan(0);
      expect(order).toEqual([...order].sort((x, y) => x - y));

      const ask = main((await web(s.core, sam, quote!.href)).html);
      expect(ask).toContain("Bring back quote?");
      expect(ask).toContain("This publishes v1's content again, as v2. Every member's AI gets it from their next request. Its open draft stays as it is.");
      expect(main((await web(s.core, sam, desk!.href)).html)).not.toContain("Its open draft");
      const back = await web(s.core, sam, "/skills/activity", confirmForm(ask));
      expect([back.status, back.location]).toEqual([303, "/skills/s/quote?done=broughtback&v=2"]);
      const page = main((await web(s.core, sam, back.location!)).html);
      expect(page).toContain("Brought back. This is v2.");
      expect((await s.core.readSkill(bo, "quote")).content).toBe(before);
      expect((await s.core.readDraft(ana, "quote")).files[0]!.content).toContain("# Another go");
      expect(outOfUse(main((await web(s.core, sam, "/skills/activity")).html))!.map((o) => o.name)).toEqual(["sales-desk"]);

      // The same form again (a double press, Back, an old page) changes nothing and says why.
      const twice = await web(s.core, sam, "/skills/activity", confirmForm(ask));
      expect(twice.status).toBe(400);
      expect(main(twice.html)).toContain("quote is published already, as v2. Nothing was changed.");
      expect(main(twice.html)).toContain(">History</h2>");
      const stale = main((await web(s.core, sam, quote!.href)).html);
      expect(stale).toContain("quote is published already, as v2. Nothing was changed.");
      expect(stale).not.toContain("Bring back quote?");
      const never = main((await web(s.core, sam, "/skills/activity?bringback=never-was")).html);
      expect(never).toContain("There&#39;s nothing to bring back under that name.");
      expect(never).not.toContain('class="panel confirm"');
      expect((await s.core.readSkill(bo, "quote")).skill.version).toBe(2);
      expect((await web(s.core, sam, "/skills/activity", { do: "else" })).status).toBe(400);
    }, LONG);

    it("a retired skill (PAR-106): contributors and viewers see no list and are refused, and its address says what it said before", async () => {
      const s = await library();
      const words = async (who: Principal, n: string) => {
        const r = await web(s.core, who, `/skills/s/${n}`);
        return [r.status, r.location, text(main(r.html)).replaceAll(n, "X")];
      };
      await s.core.retireSkill(sam, { name: "minutes", change: (await s.core.skillHistory(sam, "minutes"))[0]!.change }, { trigger: "web" });
      for (const who of [sam, ana, bo]) {
        expect(await words(who, "minutes")).toEqual(await words(who, "never-was"));
        expect((await words(who, "minutes"))[0]).toBe(404);
      }
      // With an open draft it answers as a name that only has a draft: its writers go there, a viewer hears nothing.
      await s.core.saveDraft(ana, { name: "minutes", files: [{ path: "SKILL.md", content: skillMd("minutes") }] }, ai);
      for (const who of [sam, ana]) expect((await web(s.core, who, "/skills/s/minutes")).location).toBe("/skills/s/minutes/draft");
      expect(await words(bo, "minutes")).toEqual(await words(bo, "never-was"));
      const { change } = (await s.core.outOfUseSkills(sam))[0]!;
      const contributor = main((await web(s.core, ana, "/skills/activity?bringback=minutes")).html);
      for (const no of ["Out of use", "Bring back", "bringback", "nothing to bring back"]) expect(contributor, no).not.toContain(no);
      const form = (name: string) => ({ do: "bringback", name, change });
      for (const who of [ana, bo]) {
        const real = await web(s.core, who, "/skills/activity", form("minutes"));
        const unknown = await web(s.core, who, "/skills/activity", form("never-was"));
        expect([real.status, text(main(real.html))]).toEqual([403, text(main(unknown.html))]);
      }
      expect((await s.core.listSkills(bo)).skills.some((k) => k.name === "minutes")).toBe(false);
    }, LONG);
  });
}
