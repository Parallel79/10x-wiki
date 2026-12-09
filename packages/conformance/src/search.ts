/**
 * Search conformance (spec 2.2). Core passes only bundles the person may
 * read; search must never return anything outside them.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Search } from "@10x-wiki/interfaces";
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
}
