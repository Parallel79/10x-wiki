/**
 * The skills library and Activity (PAR-102), on both adapter sets, as
 * web-skills.test.ts.
 *
 * - The library (PAR-102): every member reads it: agents with their skills,
 *   then the rest; search and filters. Use counts and Needs attention are
 *   the bank's admins'. No page counts as a use.
 * - Activity: the health check for the bank's admins, and the history. The old
 *   addresses refuse, then redirect.
 */
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { Refused, type Core, type Principal } from "@10x-wiki/core";
import { adapters, ana, bo, library as libraryOf, LONG, main, parts, sam, web } from "./testing/web-skills";

for (const [name, make] of adapters) {
  describe(`web skills: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });
    const library = () => libraryOf(make);

    it("the library (PAR-102): each agent with its skills in its order, shared skills under each, the rest on their own; every link opens; no file is named", async () => {
      const s = await library();
      const page = main((await web(s.core, bo, "/skills")).html);
      expect(parts(page)).toEqual({ cards: { "account-lead": ["customer-brief", "(secret-plan)"], "sales-desk": ["quote", "customer-brief"] }, rest: ["minutes"] });
      expect(Object.keys(parts(page).cards)).toEqual(["account-lead", "sales-desk"]);
      expect(page).toContain("2 agents and 3 skills published.");
      expect(page.match(/<details open><summary>/g)).toHaveLength(2);
      expect(page).toContain("2 skills · reads Sales</span>");
      expect(page).toContain("One page on a &#60;b&#62;customer&#60;/b&#62;.");
      for (const [, href] of page.matchAll(/href="(\/skills\/s\/[^"]+)"/g)) expect((await web(s.core, bo, href!)).status, href).toBe(200);
      expect(page).not.toMatch(/SKILL\.md|AGENT\.md|tests\.md|references|price-list/);
    }, LONG);

    it("the library shows each role only what's theirs: no draft, count, New or Needs attention for a viewer; no count for a contributor", async () => {
      const s = await library();
      await s.core.readSkill(bo, "quote", undefined, { count: true });
      const viewer = await web(s.core, bo, "/skills?show=attention");
      expect(parts(main(viewer.html))).toEqual(parts(main((await web(s.core, bo, "/skills")).html))); // not theirs: All
      expect(main(viewer.html)).toContain("secret-plan</span><span class=\"skill-what\">not published</span>");
      for (const no of ["Needs attention", "Hush", "/skills/review", "/skills/activity", "History", "/skills/new", "/skills/import", "skill-uses", "30 days"]) expect(viewer.html, no).not.toContain(no);
      const contributor = main((await web(s.core, ana, "/skills?show=attention")).html);
      for (const no of ["Needs attention", "skill-uses", "30 days"]) expect(contributor, no).not.toContain(no);
      for (const yes of ['href="/skills/new"', 'href="/skills/new?kind=agent"', 'href="/skills/import"', '<details class="menu"><summary']) expect(contributor, yes).toContain(yes);
      const admin = main((await web(s.core, sam, "/skills")).html);
      expect(admin).toMatch(/quote<\/a>.*?<span class="skill-uses">1 use<\/span>/s);
      expect(admin).toContain("2 skills · reads Sales · 0 uses</span>"); // its own fetches, not its skills'
      expect(admin).toContain(">Needs attention</a>");
    }, LONG);

    it("the library's search and filters, alone and together; nothing found says so; what's typed is escaped", async () => {
      const s = await library();
      const at = async (q: string, who = bo) => main((await web(s.core, who, `/skills${q}`)).html);
      expect(parts(await at("?q=PRICE%20someone"))).toEqual({ cards: { "sales-desk": ["quote"] }, rest: [] });
      expect(parts(await at("?q=selling"))).toEqual({ cards: { "sales-desk": ["quote", "customer-brief"] }, rest: [] });
      expect(parts(await at("?q=resume"))).toEqual({ cards: {}, rest: ["minutes"] });
      expect(parts(await at("?show=agents"))).toEqual({ cards: { "account-lead": ["customer-brief", "(secret-plan)"], "sales-desk": ["quote", "customer-brief"] }, rest: [] });
      const flat = await at("?show=skills");
      expect(parts(flat)).toEqual({ cards: {}, rest: ["customer-brief", "minutes", "quote"] });
      expect(flat).toContain("Used by account-lead, sales-desk");
      const both = await at("?show=skills&q=customer");
      expect(parts(both)).toEqual({ cards: {}, rest: ["customer-brief"] });
      expect(both).toContain('<input type="hidden" name="show" value="skills">');
      expect(both).toContain('href="/skills?q=customer&#38;show=agents"');
      expect(both).toContain('href="/skills?q=customer">All</a>');
      const none = await at(`?q=${encodeURIComponent('"><script>x</script>')}`);
      expect(none).not.toContain("<script>");
      expect(none).toContain('<a href="/skills">Show all skills and agents</a>');
      // Needs attention: the published items Health lists, not the draft.
      const attention = await at("?show=attention", sam);
      expect(parts(attention)).toEqual({ cards: {}, rest: ["account-lead", "sales-desk"] });
      expect(attention).toContain("Uses a skill that isn&#39;t published");
      expect(attention).toContain("Reads a memory bank that&#39;s gone");
      expect(await at("?show=attention&q=quote", sam)).toContain("Nothing under Needs attention matches");
      // The same reason twice shows once; an overlap names both skills.
      const found = { findings: [{ code: "skills", skill: "sales-desk", message: "a" }, { code: "skills", skill: "sales-desk", message: "b" }, { code: "overlap", skill: "quote", message: "quote and customer-brief are for nearly the same requests." }], countsKept: true };
      const twice = main((await web({ ...s.core, skillsHealth: async () => found } as Core, sam, "/skills?show=attention")).html);
      expect(twice.split("Uses a skill that isn&#39;t published")).toHaveLength(2);
      expect(twice).toContain("quote and customer-brief are for nearly the same requests.");
      expect(twice).toContain('<a href="/skills/activity">Activity</a>');
    }, LONG);

    it("an agent that can't be read says so, and the rest of the library still shows; no page here counts as a use", async () => {
      const s = await library();
      const broken: Core = { ...s.core, agentUses: async (p, names) => new Map(await s.core.agentUses(p, names)).set("sales-desk", null) };
      const r = await web(broken, sam, "/skills");
      expect(r.status).toBe(200);
      expect(main(r.html)).toContain("Its skills couldn't be read just now.");
      expect(main(r.html)).toContain("Some of these may belong to an agent above");
      expect(parts(main(r.html)).rest).toEqual(["minutes", "quote"]);
      const none: Core = { ...s.core, agentUses: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      expect(main((await web(none, bo, "/skills")).html).match(/Its skills couldn't be read just now/g)).toHaveLength(2);
      // A health check that fails leaves the page working.
      const unwell: Core = { ...s.core, skillsHealth: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      expect(main((await web(unwell, sam, "/skills?show=attention")).html)).toContain("The health check couldn't run.");
      for (const path of ["/skills", "/skills?show=skills", "/skills?show=agents", "/skills?show=attention", "/skills?q=quote", "/skills/s/quote", "/skills/s/quote?file=tests.md", "/skills/s/quote?view=versions", "/skills/s/sales-desk", "/skills/review", "/skills/activity"]) await web(s.core, sam, path);
      expect((await s.core.skillUsage(sam)).skills.filter((u) => u.last90 > 0)).toEqual([]);
    }, LONG);

    it("Activity and the old addresses (PAR-102, A4): each role sees what's theirs; the old ones refuse, then redirect", async () => {
      const s = await library();
      const admin = main((await web(s.core, sam, "/skills/activity")).html);
      expect(admin.indexOf(">Needs attention</h2>")).toBeGreaterThan(0);
      expect(admin.indexOf(">Needs attention</h2>")).toBeLessThan(admin.indexOf(">History</h2>"));
      expect(admin).toContain('<a href="/skills/s/account-lead"><strong>account-lead</strong><span>Uses a skill that isn&#39;t published');
      const contributor = main((await web(s.core, ana, "/skills/activity")).html);
      expect(contributor).toContain(">History</h2>");
      expect(contributor).toMatch(/draft<\/span> [^<]+ <small>/); // a space between the change and who made it
      for (const no of ["Needs attention", "isn&#39;t published", "/members"]) expect(contributor, no).not.toContain(no);
      const tabs = async (who: Principal) => [...main((await web(s.core, who, "/skills")).html).matchAll(/<nav class="tabs".*?<\/nav>/gs)].flatMap((m) => [...m[0].matchAll(/<a [^>]*>([A-Za-z]+)/g)].map((a) => a[1]));
      expect(await tabs(sam)).toEqual(["Library", "Review", "Activity", "Members"]);
      expect(await tabs(ana)).toEqual(["Library", "Review", "Activity"]);
      expect(await tabs(bo)).toEqual(["Library"]);
      const answers = async (who: Principal) => Promise.all(["/skills/review", "/skills/activity", "/skills/drafts", "/skills/history", "/skills/health"].map(async (path) => {
        const r = await web(s.core, who, path);
        return r.location ?? r.status;
      }));
      expect(await answers(sam)).toEqual([200, 200, "/skills/review", "/skills/activity#history", "/skills/activity"]);
      expect(await answers(ana)).toEqual([200, 200, "/skills/review", "/skills/activity#history", 403]);
      expect(await answers(bo)).toEqual([403, 403, 403, 403, 403]);
      // A health check that fails says so, and the history still shows.
      const unwell: Core = { ...s.core, skillsHealth: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      const down = await web(unwell, sam, "/skills/activity");
      expect(down.status).toBe(200);
      expect(main(down.html)).toContain("The health check couldn't run.");
      expect(main(down.html)).toContain('<ul class="changes history"><li>');
    }, LONG);
  });
}
