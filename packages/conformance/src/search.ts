/**
 * Search conformance (spec 2.2). Core passes only bundles the person may
 * read; search must never return anything outside them.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Search, SourceSearch, SourceUpsert } from "@10x-wiki/interfaces";
import { ctx } from "./helpers";

export interface SearchHarness {
  search: Search;
}

const A = "test:a";
const B = "test:b";

export function searchConformance(name: string, makeHarness: () => Promise<SearchHarness>) {
  describe(`Search conformance: ${name}`, () => {
    let s: Search;
    beforeEach(async () => {
      s = (await makeHarness()).search;
      await s.index({
        bundle: A,
        changeId: "c1",
        upserts: [
          { path: "pricing.md", title: "Pricing", content: "We charge per seat. The annual plan has a discount." },
          { path: "people/ana.md", title: "Ana Silva", content: "Ana leads sales in Lisbon." },
          { path: "travel.md", title: "Travel policy", content: "Book economy for flights under six hours." },
        ],
        deletes: [],
      });
      await s.index({
        bundle: B,
        changeId: "c2",
        upserts: [{ path: "secret.md", title: "Board pricing", content: "Pricing for the board only." }],
        deletes: [],
      });
    });

    const paths = async (text: string, bundles = [A]) => (await s.query(ctx, text, bundles)).map((h) => `${h.bundle}/${h.path}`).sort();

    it("finds a page by a word in its content or title, ignoring case", async () => {
      expect(await paths("discount")).toEqual([`${A}/pricing.md`]);
      expect(await paths("ANA SILVA")).toEqual([`${A}/people/ana.md`]);
    });

    it("needs every word to match", async () => {
      expect(await paths("annual discount")).toEqual([`${A}/pricing.md`]);
      expect(await paths("annual lisbon")).toEqual([]);
    });

    it("never returns pages from bundles not named", async () => {
      expect(await paths("pricing")).toEqual([`${A}/pricing.md`]);
      expect(await paths("pricing", [B])).toEqual([`${B}/secret.md`]);
      expect(await paths("pricing", [A, B])).toEqual([`${A}/pricing.md`, `${B}/secret.md`]);
      expect(await paths("pricing", [])).toEqual([]);
    });

    it("returns title and a snippet containing the match", async () => {
      const [hit] = await s.query(ctx, "economy", [A]);
      expect(hit).toMatchObject({ bundle: A, path: "travel.md", title: "Travel policy" });
      expect(hit!.snippet.toLowerCase()).toContain("economy");
    });

    it("reflects updates and deletes", async () => {
      await s.index({ bundle: A, changeId: "c3", upserts: [{ path: "pricing.md", title: "Pricing", content: "Flat fee now." }], deletes: ["travel.md"] });
      expect(await paths("discount")).toEqual([]);
      expect(await paths("flat fee")).toEqual([`${A}/pricing.md`]);
      expect(await paths("economy")).toEqual([]);
    });

    it("rebuilds a bundle from scratch with replace", async () => {
      await s.index({ bundle: A, changeId: null, upserts: [{ path: "only.md", title: "Only", content: "discount" }], deletes: [], replace: true });
      expect(await paths("discount")).toEqual([`${A}/only.md`]);
      expect(await paths("lisbon")).toEqual([]);
      expect(await paths("pricing", [B])).toEqual([`${B}/secret.md`]);
    });

    it("keeps the format of the last rebuild, and only a rebuild changes it (D43)", async () => {
      expect(await s.format(A)).toBeNull();
      await s.index({ bundle: A, changeId: null, upserts: [{ path: "only.md", title: "Only", content: "discount" }], deletes: [], replace: true, format: 7 });
      expect(await s.format(A)).toBe(7);
      expect(await s.format(B)).toBeNull();
      await s.index({ bundle: A, changeId: "c5", upserts: [{ path: "more.md", title: "More", content: "more" }], deletes: [], format: 8 });
      expect(await s.format(A)).toBe(7);
      await s.index({ bundle: A, changeId: null, upserts: [], deletes: [], replace: true });
      expect(await s.format(A)).toBeNull();
    });

    it("respects the limit", async () => {
      const upserts = Array.from({ length: 10 }, (_, i) => ({ path: `n${i}.md`, title: `Note ${i}`, content: "common word" }));
      await s.index({ bundle: A, changeId: "c4", upserts, deletes: [] });
      expect(await s.query(ctx, "common", [A], 3)).toHaveLength(3);
    });

    it("returns nothing for blank text", async () => {
      expect(await s.query(ctx, "   ", [A])).toEqual([]);
    });

    // Notes for health-check (D103). Native search keeps none and returns null.
    const notes = async (bundle = A) => (await s.notes(ctx, bundle))?.map((n) => `${n.path}=${n.note}`) ?? null;

    it("keeps a note per file, pages and raw/ alike, for its bundle only, sorted by path (D103)", async () => {
      if (s.capabilities.native) return expect(await s.notes(ctx, A)).toBeNull();
      expect(await notes()).toEqual([]);
      await s.index({ bundle: A, changeId: "c6", upserts: [], deletes: [], notes: [{ path: "raw/z.md", note: "r1" }, { path: "pricing.md", note: "p1" }] });
      await s.index({ bundle: B, changeId: "c7", upserts: [], deletes: [], notes: [{ path: "secret.md", note: "s1" }] });
      expect(await notes()).toEqual(["pricing.md=p1", "raw/z.md=r1"]);
      expect(await notes(B)).toEqual(["secret.md=s1"]);
      // A note never makes a file searchable.
      await s.index({ bundle: A, changeId: "c8", upserts: [], deletes: [], notes: [{ path: "raw/y.md", note: "zebra" }] });
      expect(await paths("zebra")).toEqual([]);
    });

    it("replaces a note, drops it with a delete, and leaves notes alone in an update without any", async () => {
      if (s.capabilities.native) return;
      await s.index({ bundle: A, changeId: "c6", upserts: [], deletes: [], notes: [{ path: "pricing.md", note: "p1" }, { path: "raw/z.md", note: "r1" }] });
      await s.index({ bundle: A, changeId: "c7", upserts: [], deletes: [], notes: [{ path: "pricing.md", note: "p2" }] });
      expect(await notes()).toEqual(["pricing.md=p2", "raw/z.md=r1"]);
      await s.index({ bundle: A, changeId: "c8", upserts: [{ path: "pricing.md", title: "Pricing", content: "x" }], deletes: [] });
      expect(await notes()).toEqual(["pricing.md=p2", "raw/z.md=r1"]);
      await s.index({ bundle: A, changeId: "c9", upserts: [], deletes: ["raw/z.md", "travel.md"] });
      expect(await notes()).toEqual(["pricing.md=p2"]);
      expect(await paths("economy")).toEqual([]);
    });

    it("a rebuild with replace drops every note not in it", async () => {
      if (s.capabilities.native) return;
      await s.index({ bundle: A, changeId: "c6", upserts: [], deletes: [], notes: [{ path: "pricing.md", note: "p1" }, { path: "raw/z.md", note: "r1" }] });
      await s.index({ bundle: B, changeId: "c7", upserts: [], deletes: [], notes: [{ path: "secret.md", note: "s1" }] });
      await s.index({ bundle: A, changeId: null, upserts: [{ path: "only.md", title: "Only", content: "x" }], deletes: [], notes: [{ path: "only.md", note: "o1" }], replace: true });
      expect(await notes()).toEqual(["only.md=o1"]);
      expect(await notes(B)).toEqual(["secret.md=s1"]);
    });
  });

  // Source passages (RAW-SEARCH.md 6.2, 6.3; D126). Native search keeps none.
  describe(`Source search conformance: ${name}`, () => {
    let s: Search;
    let src: SourceSearch;
    const source = (path: string, passages: string[], o: Partial<SourceUpsert> = {}): SourceUpsert => ({ path, revision: `r-${path}`, title: o.title ?? path.split("/").pop()!, passages, bytes: passages.join("").length, truncated: false, ...o });
    beforeEach(async (t) => {
      s = (await makeHarness()).search;
      if (!s.sources) return t.skip();
      src = s.sources;
      // A page with the same words: page search and source search never see each other's text.
      await s.index({ bundle: A, changeId: "c1", upserts: [{ path: "travel.md", title: "Travel policy", content: "Book economy flights. A discount applies." }], deletes: [] });
      await src.index({ bundle: A, upserts: [], deletes: [], replace: true, format: 1 });
      await src.index({ bundle: B, upserts: [], deletes: [], replace: true, format: 1 });
      await src.index({
        bundle: A,
        upserts: [
          source("raw/2026-12-03-pricing-call.md", ["Ana opened the call.\n\n", "We agreed the annual plan gets a discount of ten percent.\n", "Café opening hours were not discussed."], { title: "Pricing call" }),
          source("raw/2026-12-04-board.md", ["The board met.", "Revenue was up."], { title: "Board notes" }),
        ],
        deletes: [],
      });
      await src.index({ bundle: B, upserts: [source("raw/secret.md", ["The discount for the board only."])], deletes: [] });
    });

    const found = async (text: string, bundles = [A], limit = 20, perSource = 3) => (await src.query(ctx, text, bundles, limit, perSource)).map((h) => `${h.bundle}/${h.path}#${h.part}`).sort();

    it("finds a passage by a word, case and accents ignored, word starts counting", async () => {
      expect(await found("DISCOUNT")).toEqual([`${A}/raw/2026-12-03-pricing-call.md#2`]);
      expect(await found("cafe")).toEqual([`${A}/raw/2026-12-03-pricing-call.md#3`]);
      expect(await found("perc")).toEqual([`${A}/raw/2026-12-03-pricing-call.md#2`]);
    });

    it("returns the source's revision, title, size, passage and a snippet holding the match", async () => {
      const [hit] = await src.query(ctx, "annual", [A], 10, 3);
      expect(hit).toMatchObject({ bundle: A, path: "raw/2026-12-03-pricing-call.md", revision: "r-raw/2026-12-03-pricing-call.md", title: "Pricing call", part: 2, parts: 3, truncated: false });
      expect(hit!.bytes).toBeGreaterThan(0);
      expect(hit!.snippet.toLowerCase()).toContain("annual");
    });

    it("needs every word within one passage, or in the title", async () => {
      expect(await found("annual discount")).toEqual([`${A}/raw/2026-12-03-pricing-call.md#2`]);
      expect(await found("ana discount")).toEqual([]); // two passages of the same source
      expect(await found("pricing discount")).toEqual([`${A}/raw/2026-12-03-pricing-call.md#2`]); // title and passage
    });

    it("never returns sources from bundles not named, and nothing from pages", async () => {
      expect(await found("discount", [B])).toEqual([`${B}/raw/secret.md#1`]);
      expect(await found("discount", [A, B])).toEqual([`${A}/raw/2026-12-03-pricing-call.md#2`, `${B}/raw/secret.md#1`]);
      expect(await found("discount", [])).toEqual([]);
      expect(await found("economy")).toEqual([]); // only a page has it
      expect((await s.query(ctx, "discount", [A])).map((h) => h.path)).toEqual(["travel.md"]); // and pages never return sources
    });

    it("keeps at most perSource passages from one source, and at most limit in all", async () => {
      const many = Array.from({ length: 12 }, (_, i) => `Note ${i}: the common word.`);
      await src.index({ bundle: A, upserts: [source("raw/long.md", many), source("raw/other.md", ["common", "common"])], deletes: [] });
      const hits = await src.query(ctx, "common", [A], 20, 3);
      expect(hits.filter((h) => h.path === "raw/long.md")).toHaveLength(3);
      expect(hits.filter((h) => h.path === "raw/other.md")).toHaveLength(2);
      expect(await src.query(ctx, "common", [A], 4, 3)).toHaveLength(4);
      expect(await src.query(ctx, "common", [A], 20, 1)).toHaveLength(2);
    });

    it("an upsert replaces every passage of a source; a delete drops it", async () => {
      await src.index({ bundle: A, upserts: [source("raw/2026-12-03-pricing-call.md", ["Flat fee now."], { revision: "r2" })], deletes: ["raw/2026-12-04-board.md"] });
      expect(await found("discount")).toEqual([]);
      expect(await found("revenue")).toEqual([]);
      expect(await found("flat fee")).toEqual([`${A}/raw/2026-12-03-pricing-call.md#1`]);
      expect(await src.files(A)).toEqual([{ path: "raw/2026-12-03-pricing-call.md", revision: "r2" }]);
    });

    it("lists indexed sources by path, with their revisions, per bundle", async () => {
      expect(await src.files(A)).toEqual([
        { path: "raw/2026-12-03-pricing-call.md", revision: "r-raw/2026-12-03-pricing-call.md" },
        { path: "raw/2026-12-04-board.md", revision: "r-raw/2026-12-04-board.md" },
      ]);
      expect(await src.files(B)).toEqual([{ path: "raw/secret.md", revision: "r-raw/secret.md" }]);
    });

    it("a source replace empties the bundle's sources and sets the format; pages and notes stay", async () => {
      await s.index({ bundle: A, changeId: "c9", upserts: [], deletes: [], notes: [{ path: "raw/z.md", note: "n" }] });
      expect(await src.format(A)).toBe(1);
      await src.index({ bundle: A, upserts: [], deletes: [], replace: true, format: 2 });
      expect(await src.format(A)).toBe(2);
      expect(await src.files(A)).toEqual([]);
      expect(await found("discount", [B])).toEqual([`${B}/raw/secret.md#1`]);
      expect((await s.query(ctx, "economy", [A])).map((h) => h.path)).toEqual(["travel.md"]);
      if (!s.capabilities.native) expect((await s.notes(ctx, A))?.map((n) => n.path)).toContain("raw/z.md");
      await src.index({ bundle: A, upserts: [], deletes: [], replace: true });
      expect(await src.format(A)).toBeNull();
    });

    it("a page rebuild (replace) leaves sources and their format alone", async () => {
      await s.index({ bundle: A, changeId: null, upserts: [], deletes: [], replace: true, format: 9 });
      expect(await src.format(A)).toBe(1);
      expect(await found("discount")).toEqual([`${A}/raw/2026-12-03-pricing-call.md#2`]);
    });

    it("reads nothing in a query as syntax (RS12)", async () => {
      for (const q of ['NEAR(discount', '"discount', "discount*", "-discount", "content:discount", "discount AND", "discount OR revenue", "NOT discount", "(discount)", "^discount", "{content}: discount"]) {
        await expect(src.query(ctx, q, [A], 10, 3), q).resolves.toBeInstanceOf(Array);
      }
      expect(await found('"discount"')).toEqual([`${A}/raw/2026-12-03-pricing-call.md#2`]);
      expect(await found("discount OR revenue")).toEqual([]); // OR is a word that must match too
      expect(await found("   ")).toEqual([]);
      expect(await found("* - ( )")).toEqual([]);
    });
  });

  describe(`Read counts conformance: ${name}`, () => {
    let s: Search;
    beforeEach(async () => {
      s = (await makeHarness()).search;
    });
    const count = async (bundle: string, path: string, day: string, times = 1, keepFrom = "2026-01-01") => {
      for (let i = 0; i < times; i++) await s.reads!.countRead(bundle, path, day, keepFrom);
    };

    it("ranks paths by reads since a day, most first, then by path; paths only", async () => {
      if (!s.reads) return; // native search keeps no counts: the brief leaves the line out
      await count(A, "memory/a.md", "2026-12-10", 2);
      await count(A, "memory/b.md", "2026-12-11", 3);
      await count(A, "memory/c.md", "2026-12-12", 2);
      await count(A, "memory/old.md", "2026-11-01", 9);
      expect(await s.reads.mostRead(A, "2026-12-01", 10)).toEqual(["memory/b.md", "memory/a.md", "memory/c.md"]);
      expect(await s.reads.mostRead(A, "2026-12-01", 2)).toEqual(["memory/b.md", "memory/a.md"]);
      expect(await s.reads.mostRead(A, "2026-12-11", 10)).toEqual(["memory/b.md", "memory/c.md"]);
    });

    it("sums a page's days; keeps bundles apart", async () => {
      if (!s.reads) return;
      await count(A, "memory/a.md", "2026-12-10");
      await count(A, "memory/a.md", "2026-12-11");
      await count(A, "memory/a.md", "2026-12-12");
      await count(A, "memory/b.md", "2026-12-12", 2);
      await count(B, "memory/b.md", "2026-12-12", 5);
      expect(await s.reads.mostRead(A, "2026-12-01", 10)).toEqual(["memory/a.md", "memory/b.md"]);
      expect(await s.reads.mostRead(B, "2026-12-01", 10)).toEqual(["memory/b.md"]);
      expect(await s.reads.mostRead("test:none", "2026-12-01", 10)).toEqual([]);
    });

    it("drops rows from before keepFrom as new ones are written", async () => {
      if (!s.reads) return;
      await count(A, "memory/old.md", "2026-10-01", 4);
      expect(await s.reads.mostRead(A, "2026-01-01", 10)).toEqual(["memory/old.md"]);
      await count(A, "memory/new.md", "2026-12-12", 1, "2026-11-13");
      expect(await s.reads.mostRead(A, "2026-01-01", 10)).toEqual(["memory/new.md"]);
    });

    it("gives each path's reads since a day, summed, by path (SKILLS-BANK.md 6.8)", async () => {
      if (!s.reads?.counts) return; // optional: without it, admins see no counts
      await count(A, "skills/b/SKILL.md", "2026-12-10", 2);
      await count(A, "skills/b/SKILL.md", "2026-12-12", 3);
      await count(A, "skills/a/SKILL.md", "2026-12-12");
      await count(A, "skills/c/SKILL.md", "2026-11-01", 4);
      await count(B, "skills/a/SKILL.md", "2026-12-12", 7);
      expect(await s.reads.counts(A, "2026-12-01")).toEqual([
        { path: "skills/a/SKILL.md", count: 1 },
        { path: "skills/b/SKILL.md", count: 5 },
      ]);
      expect(await s.reads.counts(A, "2026-12-11")).toEqual([
        { path: "skills/a/SKILL.md", count: 1 },
        { path: "skills/b/SKILL.md", count: 3 },
      ]);
      expect(await s.reads.counts("test:none", "2026-01-01")).toEqual([]);
    });

    it("a page delete drops its counts; a replace (rebuild) keeps them", async () => {
      if (!s.reads) return;
      await count(A, "memory/a.md", "2026-12-12", 2);
      await count(A, "memory/b.md", "2026-12-12", 1);
      await s.index({ bundle: A, changeId: null, upserts: [{ path: "memory/a.md", title: "A", content: "a" }, { path: "memory/b.md", title: "B", content: "b" }], deletes: [], replace: true, format: 1 });
      expect(await s.reads.mostRead(A, "2026-12-01", 10)).toEqual(["memory/a.md", "memory/b.md"]);
      await s.index({ bundle: A, changeId: "c9", upserts: [], deletes: ["memory/a.md"] });
      expect(await s.reads.mostRead(A, "2026-12-01", 10)).toEqual(["memory/b.md"]);
    });
  });

  describe(`Note summaries conformance (D178): ${name}`, () => {
    let s: Search;
    beforeEach(async () => {
      s = (await makeHarness()).search;
    });
    const note = (path: string) => ({ path, note: `{"path":"${path}"}` });

    it("keeps a value at the notes' revision, and gives it back until the next index()", async () => {
      if (!s.summaries) return; // native search keeps no notes: core works the values out each time
      const first = await s.summaries.get(A, "k");
      expect(first.value).toBeNull();
      expect(await s.summaries.set(A, "k", first.revision, "v1")).toBe(true);
      expect(await s.summaries.get(A, "k")).toEqual({ revision: first.revision, value: "v1" });
      expect((await s.summaries.get(A, "other")).value).toBeNull();
      expect((await s.summaries.get(B, "k")).value).toBeNull(); // bundles apart
      // Any update moves the revision on and drops the value: an update without notes too, and a replace.
      for (const u of [{ notes: [note("memory/a.md")] }, {}, { replace: true, format: 1 }]) {
        const before = await s.summaries.get(A, "k");
        await s.summaries.set(A, "k", before.revision, "kept");
        await s.index({ bundle: A, changeId: "c3", upserts: [], deletes: [], ...u });
        const after = await s.summaries.get(A, "k");
        expect(after.revision).not.toBe(before.revision);
        expect(after.value).toBeNull();
      }
    });

    it("refuses a value worked out from notes that changed after its revision was read", async () => {
      if (!s.summaries) return;
      const read = await s.summaries.get(A, "k");
      await s.index({ bundle: A, changeId: "c4", upserts: [], deletes: [], notes: [note("memory/a.md")] });
      expect(await s.summaries.set(A, "k", read.revision, "stale")).toBe(false);
      expect((await s.summaries.get(A, "k")).value).toBeNull();
    });

    it("says which paths have a note, in the order given", async () => {
      if (!s.summaries) return;
      await s.index({ bundle: A, changeId: "c5", upserts: [], deletes: [], notes: [note("memory/a.md"), note("memory/b.md"), note("raw/s.md")] });
      expect(await s.summaries.noted(A, ["memory/b.md", "memory/gone.md", "memory/a.md"])).toEqual(["memory/b.md", "memory/a.md"]);
      expect(await s.summaries.noted(B, ["memory/a.md"])).toEqual([]);
      expect(await s.summaries.noted(A, [])).toEqual([]);
      await s.index({ bundle: A, changeId: "c6", upserts: [], deletes: ["memory/a.md"] });
      expect(await s.summaries.noted(A, ["memory/a.md", "memory/b.md"])).toEqual(["memory/b.md"]);
    });
  });
}
