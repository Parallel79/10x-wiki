/**
 * A skill's page (PAR-102), on both adapter sets, as web-skills.test.ts: its
 * files, facts, versions and menu, and who sees which.
 */
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { Refused, type Core, type Principal } from "@10x-wiki/core";
import { adapters, ai, ana, bo, crumbsOf, decode, factsOf, filesOf, library as libraryOf, LONG, main, newSkill, ORIGIN, press, revisions, sam, TESTS, web } from "./testing/web-skills";

for (const [name, make] of adapters) {
  describe(`web skills: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });
    const library = () => libraryOf(make);

    it("a skill's page (R12 to R16): breadcrumbs, every published file a link, the facts; from each skill in the library", async () => {
      const s = await library();
      const at = async (path: string, who: Principal = bo) => main((await web(s.core, who, path)).html);
      // One agent names it: it's under that agent. Two do, or none: under Skills.
      const quote = await at("/skills/s/quote");
      expect(crumbsOf(quote)).toMatch(/Skills .*sales-desk .*quote/);
      expect(crumbsOf(await at("/skills/s/customer-brief"))).not.toMatch(/sales-desk|account-lead/);
      expect(crumbsOf(await at("/skills/s/minutes"))).toMatch(/^Skills \W*minutes$/);
      expect(factsOf(quote)).toEqual({ "Part of": "sales-desk", "Use when": "Someone wants a price.", "Not for": "Anything else.", Owner: "ana@example.com" });
      expect(factsOf(await at("/skills/s/customer-brief"))["Part of"]).toBe("account-lead, sales-desk");
      expect(factsOf(await at("/skills/s/minutes"))).not.toHaveProperty("Part of");
      // An agent has Skills in its place; a name that isn't published has no link and no hint of its draft.
      const lead = await at("/skills/s/account-lead");
      expect(factsOf(lead)).toMatchObject({ Skills: "customer-brief, secret-plan (not published)" });
      expect(lead).not.toContain("/skills/s/secret-plan");
      expect(factsOf(await at("/skills/s/sales-desk")).Reads).toBe("Sales");
      // Every file of every published item opens, marked as the one shown; its text is escaped.
      expect(filesOf(quote)).toEqual({ links: ["/skills/s/quote", "/skills/s/quote?file=tests.md", "/skills/s/quote?file=references%2Fprice-list.md"], shown: "SKILL.md" });
      for (const name of ["quote", "sales-desk"]) {
        for (const href of filesOf(await at(`/skills/s/${name}`)).links) {
          const r = await web(s.core, bo, href);
          expect(r.status, href).toBe(200);
          const file = new URL(href, ORIGIN).searchParams.get("file");
          if (file) expect(main(r.html), href).toContain(`<h2 id="file-h">${file}</h2>`);
          expect(filesOf(main(r.html)).links, href).toContain(href);
        }
      }
      const prices = await at("/skills/s/quote?file=references%2Fprice-list.md");
      expect(filesOf(prices).shown).toBe("price-list.md");
      expect(prices).toContain("# Prices");
      expect(prices).not.toContain("exactly as approved");
      expect(factsOf(prices)).toEqual(factsOf(quote)); // the facts stay beside every file
    }, LONG);

    it("a file that isn't published answers the same, whoever asks and whatever a draft holds (R15)", async () => {
      const s = await library();
      const open = await s.core.readSkill(ana, "quote");
      await s.core.saveDraft(ana, { name: "quote", files: [{ path: "SKILL.md", content: open.content }, { path: "tests.md", content: TESTS }, { path: "references/new-rates.md", content: "# Next year\n" }] }, ai);
      const answers = new Set<string>();
      for (const file of ["references/new-rates.md", "references/nothing.md", "REVIEW.md", "../../drafts/quote/SKILL.md", "AGENT.md", "run.sh", "<b>x</b>", "", "%00"]) {
        // The draft's own file, for those who may read the draft too: this page is what's published.
        for (const who of file === "references/new-rates.md" ? [bo, ana, sam] : [bo]) {
          const r = await web(s.core, who, `/skills/s/quote?file=${encodeURIComponent(file)}`);
          expect(r.status, file).toBe(404);
          answers.add(main(r.html));
        }
      }
      expect(answers.size).toBe(1);
      expect(decode([...answers][0]!)).toContain("There's no file by that name");
      expect((await web(s.core, bo, "/skills/s/secret-plan?file=tests.md")).status).toBe(404);
      expect(main((await web(s.core, bo, "/skills/s/secret-plan?view=versions")).html)).toBe(main((await web(s.core, bo, "/skills/s/secret-plan")).html));
    }, LONG);

    it("the Versions tab, the ⋯ menu and the counts: who sees what (R13, R16, R17)", async () => {
      const s = await library();
      await s.core.readSkill(bo, "quote", undefined, { count: true });
      const at = async (path: string, who: Principal) => main((await web(s.core, who, path)).html);
      const viewer = await at("/skills/s/quote", bo);
      for (const no of ["Edit", "Roll back", "Retire", 'class="menu', "<dt>Used", "30 days"]) expect(viewer, no).not.toContain(no);
      const contributor = await at("/skills/s/quote", ana);
      expect(contributor).toContain('<a class="btn" href="/skills/s/quote/edit">Edit</a>');
      for (const no of ["Roll back", "Retire", "<dt>Used", "30 days"]) expect(contributor, no).not.toContain(no);
      const admin = await at("/skills/s/quote", sam);
      expect(factsOf(admin).Used).toBe("1 in 30 days · 1 in 90");
      expect(admin).toContain('<a href="/skills/s/quote?confirm=rollback">Roll back</a><a href="/skills/s/quote?confirm=retire">Retire</a>');
      // An open draft: its writers go to it, and nobody else hears of it.
      const open = await s.core.readSkill(ana, "quote");
      await s.core.saveDraft(ana, { name: "quote", files: [{ path: "SKILL.md", content: `${open.content}2. More.\n` }, { path: "tests.md", content: TESTS }] }, ai);
      expect(await at("/skills/s/quote", ana)).toContain('<a class="btn" href="/skills/s/quote/draft">Open its draft</a>');
      expect(await at("/skills/s/quote", bo)).toBe(viewer);
      // Retired and brought back: three lines, two versions.
      await s.core.discardDraft(sam, { name: "quote", draftRevision: (await s.core.listSkills(sam)).drafts!.find((d) => d.name === "quote")!.draftRevision }, { trigger: "web" });
      await s.core.retireSkill(sam, { name: "quote", change: (await s.core.skillHistory(sam, "quote"))[0]!.change }, { trigger: "web" });
      await s.core.rollbackSkill(sam, { name: "quote", change: (await s.core.skillHistory(sam, "quote"))[0]!.change }, { trigger: "web" });
      expect(await at("/skills/s/quote?confirm=rollback", sam)).toContain("This undoes v2. Nothing was published before it"); // it was retired
      const versions = await at("/skills/s/quote?view=versions", bo);
      expect(versions).toContain('<a href="/skills/s/quote?view=versions" aria-current="page">Versions <span class="count">2</span></a>');
      expect([...versions.matchAll(/<li><span>([^<]+)<\/span>/g)].map((m) => decode(m[1]!))).toEqual(["v2: reinstated with v1's content", "retired (was v1, with v1's content)", "v1: published"]);
      expect(versions).not.toContain('class="file-list"');
    }, LONG);

    it("when an agent can't be read, a skill's page still opens and says one may be missing; rolling back an only publish says so in the library", async () => {
      const s = await library();
      const broken: Core = { ...s.core, agentUses: async (p, names) => new Map(await s.core.agentUses(p, names)).set("account-lead", null) };
      const page = main((await web(broken, bo, "/skills/s/quote")).html);
      expect(crumbsOf(page)).not.toContain("sales-desk"); // not sure it's the only one
      expect(factsOf(page)["Part of"]).toBe("sales-deskAn agent couldn't be read just now, so one may be missing here.");
      // The agent itself: its own file was read, so its page keeps its skills.
      expect(factsOf(main((await web(broken, bo, "/skills/s/account-lead")).html)).Skills).toBe("customer-brief, secret-plan (not published)");
      // A form that's refused redraws the page, with why.
      const busy: Core = { ...s.core, retireSkill: async () => { throw new Refused("locked", "Someone else is saving. Try again in a moment."); } };
      const refused = await press(busy, sam, "minutes", "retire");
      expect(refused.status).toBe(400);
      expect(main(refused.html)).toContain("Someone else is saving. Try again in a moment.");
      expect(filesOf(main(refused.html)).shown).toBe("SKILL.md");
      expect(main((await web(s.core, sam, "/skills/s/minutes?confirm=rollback")).html)).toContain("Nothing was published before it, so nothing will be");
      const back = await press(s.core, sam, "minutes", "rollback");
      expect([back.status, back.location]).toEqual([303, "/skills?done=rolledback-none"]);
      expect(main((await web(s.core, sam, back.location!)).html)).toContain("Rolled back. Nothing is published under that name now.");
      // A retired name can be written again: its versions go on from there.
      const again = await web(s.core, ana, "/skills/new", newSkill("minutes"));
      expect(again.location).toBe("/skills/s/minutes/draft?done=saved");
      const review = (await web(s.core, sam, "/skills/s/minutes/draft")).html;
      expect(main(review)).toContain("Nothing is published under that name now."); // not "as v1": it becomes v3
      const ok = await web(s.core, sam, "/skills/s/minutes/draft", [["do", "approve"], ...revisions(review), ["warnings_read", "yes"]]);
      expect(ok.location).toBe("/skills/s/minutes?done=published&v=3");
    }, LONG);
  });
}
