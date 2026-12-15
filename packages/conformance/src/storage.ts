/**
 * Storage conformance (spec 2.3 rule 7). Every storage adapter must pass
 * this unchanged.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { backendOf, type BundleId, type ChangeMeta, type PageEdit, type Storage } from "@10x-wiki/interfaces";
import { ctx, rejectsWith } from "./helpers";

export interface StorageHarness {
  storage: Storage;
  /**
   * Optional. Makes the next applyChange or revertChange fail after it has
   * written this many pages, as a killed process would. The adapter must
   * leave no partial change behind.
   */
  failNextWriteAfter?: (pages: number) => void;
  /** Optional. Edits a page the way someone outside the app would (rule 4). null deletes. */
  editOutside?: (bundle: BundleId, path: string, content: string | null) => Promise<void>;
}

let clock = Date.parse("2026-12-04T09:00:00Z");
function meta(summary: string, extra: Partial<ChangeMeta> = {}): ChangeMeta {
  clock += 60_000;
  return {
    actor: "ana@example.com",
    onBehalfOf: null,
    trigger: "ai",
    time: new Date(clock).toISOString(),
    sourceId: null,
    summary,
    ...extra,
  };
}

const write = (path: string, content: string, baseRevision: string | null = null): PageEdit => ({ path, content, baseRevision });
const remove = (path: string, baseRevision: string): PageEdit => ({ path, delete: true, baseRevision });

export function storageConformance(name: string, makeHarness: () => Promise<StorageHarness>) {
  describe(`Storage conformance: ${name}`, () => {
    let h: StorageHarness;
    let s: Storage;
    let bundle: BundleId;

    beforeEach(async () => {
      h = await makeHarness();
      s = h.storage;
      bundle = (await s.createBundle(ctx, { name: "Leadership", description: "Decisions", audience: "Leadership team" })).id;
    });

    async function snapshot(b = bundle) {
      const refs = await s.list(ctx, b);
      return Promise.all(refs.map(async (r) => ({ ...(await s.read(ctx, b, r.path))! })));
    }

    describe("bundles", () => {
      it("creates a bundle whose id carries the backend (rule 6)", async () => {
        const info = (await s.listBundles(ctx)).find((b) => b.id === bundle)!;
        expect(info).toMatchObject({ name: "Leadership", description: "Decisions", audience: "Leadership team", owner: ctx.principal.id, personal: false });
        expect(backendOf(info.id)).toBe(s.backend);
        expect(Number.isNaN(Date.parse(info.createdAt))).toBe(false);
      });

      it("creates a personal bundle", async () => {
        const mine = await s.createBundle(ctx, { name: "Ana", description: "", audience: "Ana", personal: true });
        expect(mine.personal).toBe(true);
        expect(mine.id).not.toBe(bundle);
      });

      it("the doctor's test save works, twice, and never shows as a bundle (S8)", async () => {
        const before = await s.listBundles(ctx);
        await s.selfTest(ctx);
        await s.selfTest(ctx);
        expect(await s.listBundles(ctx)).toEqual(before);
        expect(await snapshot()).toEqual([]);
      });

      it("keeps a given owner, as a restore needs (S7)", async () => {
        const theirs = await s.createBundle(ctx, { name: "Bo", description: "", audience: "Bo", personal: true, owner: "bo@example.com" });
        expect(theirs.owner).toBe("bo@example.com");
        expect((await s.listBundles(ctx)).find((b) => b.id === theirs.id)?.owner).toBe("bo@example.com");
      });

      it("keeps a bundle's kind, and a memory bank has none (D131)", async () => {
        const skills = await s.createBundle(ctx, { name: "Skills", description: "Approved skills", audience: "Everyone", kind: "skills" });
        expect(skills.kind).toBe("skills");
        const listed = await s.listBundles(ctx);
        expect(listed.find((b) => b.id === skills.id)?.kind).toBe("skills");
        expect(listed.find((b) => b.id === bundle)).not.toHaveProperty("kind");
      });

      it("keeps the skills bank's change kinds (D134)", async () => {
        for (const kind of ["draft", "review", "publish", "rollback", "retire"] as const) {
          await s.applyChange(ctx, bundle, { edits: [write(`${kind}.md`, kind)], meta: { ...meta(kind), kind } });
        }
        const kinds = (await s.listChanges(ctx, bundle)).changes.map((c) => c.meta.kind);
        expect(kinds).toEqual(["draft", "review", "publish", "rollback", "retire"]);
      });

      it("starts empty", async () => {
        expect(await s.list(ctx, bundle)).toEqual([]);
        expect((await s.listChanges(ctx, bundle)).changes).toEqual([]);
      });

      it("refuses an unknown bundle", async () => {
        const missing = `${s.backend}:does-not-exist`;
        await rejectsWith(s.read(ctx, missing, "a.md"), "not_found");
        await rejectsWith(s.list(ctx, missing), "not_found");
        await rejectsWith(s.applyChange(ctx, missing, { edits: [write("a.md", "x")], meta: meta("x") }), "not_found");
      });

      it("keeps bundles apart", async () => {
        const other = (await s.createBundle(ctx, { name: "Sales", description: "", audience: "Sales" })).id;
        await s.applyChange(ctx, bundle, { edits: [write("a.md", "leadership")], meta: meta("a") });
        expect(await s.read(ctx, other, "a.md")).toBeNull();
        expect(await s.list(ctx, other)).toEqual([]);
        expect((await s.listChanges(ctx, other)).changes).toEqual([]);
      });
    });

    describe("reading and writing", () => {
      it("returns null for a missing page", async () => {
        expect(await s.read(ctx, bundle, "nope.md")).toBeNull();
      });

      it("creates pages and reads them back byte for byte", async () => {
        const content = "---\ntitle: Café ☕\ntags: [a, b]\n---\n\n# Café\n\nLine with trailing spaces  \n[[link]] and \\escapes\r\nCRLF line\n";
        const applied = await s.applyChange(ctx, bundle, { edits: [write("people/café.md", content), write("index.md", "# Index\n")], meta: meta("create") });
        const page = await s.read(ctx, bundle, "people/café.md");
        expect(page).toEqual({ path: "people/café.md", content, revision: applied.revisions["people/café.md"] });
        expect(typeof applied.changeId).toBe("string");
      });

      it("lists pages sorted by path, optionally under a prefix", async () => {
        const a = await s.applyChange(ctx, bundle, { edits: [write("z.md", "z"), write("people/b.md", "b"), write("people/a.md", "a")], meta: meta("c") });
        expect((await s.list(ctx, bundle)).map((r) => r.path)).toEqual(["people/a.md", "people/b.md", "z.md"]);
        expect(await s.list(ctx, bundle, "people/")).toEqual([
          { path: "people/a.md", revision: a.revisions["people/a.md"] },
          { path: "people/b.md", revision: a.revisions["people/b.md"] },
        ]);
      });

      it("replaces a page when the base revision is current, with a new revision", async () => {
        const v1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "one")], meta: meta("1") });
        const v2 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "two", v1.revisions["a.md"]!)], meta: meta("2") });
        expect(v2.revisions["a.md"]).not.toBe(v1.revisions["a.md"]);
        expect((await s.read(ctx, bundle, "a.md"))?.content).toBe("two");
      });

      it("leaves untouched pages' revisions alone", async () => {
        const v1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b")], meta: meta("1") });
        await s.applyChange(ctx, bundle, { edits: [write("a.md", "a2", v1.revisions["a.md"]!)], meta: meta("2") });
        expect((await s.read(ctx, bundle, "b.md"))?.revision).toBe(v1.revisions["b.md"]);
      });

      it("deletes a page when the base revision is current", async () => {
        const v1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
        const del = await s.applyChange(ctx, bundle, { edits: [remove("a.md", v1.revisions["a.md"]!)], meta: meta("2") });
        expect(del.revisions["a.md"]).toBeNull();
        expect(await s.read(ctx, bundle, "a.md")).toBeNull();
        expect(await s.list(ctx, bundle)).toEqual([]);
      });
    });

    describe("all or nothing (rule 1)", () => {
      it("refuses a stale base revision, naming the path, and applies nothing", async () => {
        const v1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b")], meta: meta("1") });
        await s.applyChange(ctx, bundle, { edits: [write("a.md", "a by someone else", v1.revisions["a.md"]!)], meta: meta("2") });
        const before = await snapshot();
        const error = await rejectsWith(
          s.applyChange(ctx, bundle, { edits: [write("b.md", "b2", v1.revisions["b.md"]!), write("a.md", "a mine", v1.revisions["a.md"]!), write("c.md", "new")], meta: meta("3") }),
          "stale",
        );
        expect(error.paths).toEqual(["a.md"]);
        expect(await snapshot()).toEqual(before);
        expect((await s.listChanges(ctx, bundle)).changes).toHaveLength(2);
      });

      it("refuses to create a page that already exists", async () => {
        await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
        const error = await rejectsWith(s.applyChange(ctx, bundle, { edits: [write("a.md", "again", null)], meta: meta("2") }), "stale");
        expect(error.paths).toEqual(["a.md"]);
      });

      it("refuses to delete a page that does not exist", async () => {
        await rejectsWith(s.applyChange(ctx, bundle, { edits: [remove("ghost.md", "r1")], meta: meta("1") }), "stale");
      });

      it("refuses an empty change or the same path twice", async () => {
        await rejectsWith(s.applyChange(ctx, bundle, { edits: [], meta: meta("empty") }), "invalid");
        await rejectsWith(s.applyChange(ctx, bundle, { edits: [write("a.md", "1"), write("a.md", "2")], meta: meta("dup") }), "invalid");
        expect(await s.list(ctx, bundle)).toEqual([]);
      });

      it("leaves nothing behind when a write dies part-way", async (t) => {
        if (!h.failNextWriteAfter) return t.skip();
        const v1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b")], meta: meta("1") });
        const before = await snapshot();
        h.failNextWriteAfter(1);
        await rejectsWith(
          s.applyChange(ctx, bundle, { edits: [write("a.md", "a2", v1.revisions["a.md"]!), write("b.md", "b2", v1.revisions["b.md"]!), write("c.md", "c")], meta: meta("2") }),
          "unavailable",
        );
        expect(await snapshot()).toEqual(before);
        expect((await s.listChanges(ctx, bundle)).changes).toHaveLength(1);
        // And the bundle still works afterwards.
        await s.applyChange(ctx, bundle, { edits: [write("a.md", "a3", v1.revisions["a.md"]!)], meta: meta("3") });
      });
    });

    describe("change records", () => {
      it("records every change with its metadata, oldest first", async () => {
        const m1 = meta("first", { sourceId: "meeting:evt1:2026-12-04T09:00:00Z", kind: "sync" });
        const m2 = meta("members: second\n\n10x-Reverts: x", { actor: "agent:scheduler", onBehalfOf: "ana@example.com", trigger: "scheduled", kind: "members" });
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("b.md", "b"), write("a.md", "a")], meta: m1 });
        const c2 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a2", c1.revisions["a.md"]!)], meta: m2 });
        const { changes } = await s.listChanges(ctx, bundle);
        expect(changes).toEqual([
          { id: c1.changeId, bundle, meta: m1, paths: ["a.md", "b.md"], revertOf: null, revertedBy: null },
          { id: c2.changeId, bundle, meta: m2, paths: ["a.md"], revertOf: null, revertedBy: null },
        ]);
        expect(c1.changeId).not.toBe(c2.changeId);
      });

      it("keeps an Obsidian change's trigger and device label (plugin spec S-5)", async () => {
        const m = meta("Synced 2 notes", { trigger: "obsidian", device: "Obsidian on Ana's \"MacBook\" ✨", kind: "save" });
        const c = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: m });
        expect((await s.listChanges(ctx, bundle)).changes).toEqual([{ id: c.changeId, bundle, meta: m, paths: ["a.md"], revertOf: null, revertedBy: null }]);
        expect((await s.getChange(ctx, bundle, c.changeId))?.meta).toEqual(m);
      });

      it("filters by time and by source id", async () => {
        const m1 = meta("1", { sourceId: "doc:abc" });
        await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: m1 });
        const c2 = await s.applyChange(ctx, bundle, { edits: [write("b.md", "b")], meta: meta("2") });
        expect((await s.listChanges(ctx, bundle, { since: m1.time })).changes.map((c) => c.id)).toEqual([c2.changeId]);
        expect((await s.listChanges(ctx, bundle, { sourceId: "doc:abc" })).changes.map((c) => c.meta.summary)).toEqual(["1"]);
        expect((await s.listChanges(ctx, bundle, { sourceId: "doc:none" })).changes).toEqual([]);
      });

      it("pages through changes", async () => {
        for (let i = 0; i < 5; i++) await s.applyChange(ctx, bundle, { edits: [write(`p${i}.md`, `${i}`)], meta: meta(`${i}`) });
        const seen: string[] = [];
        let cursor: string | undefined;
        do {
          const page = await s.listChanges(ctx, bundle, { limit: 2, ...(cursor ? { cursor } : {}) });
          expect(page.changes.length).toBeLessThanOrEqual(2);
          seen.push(...page.changes.map((c) => c.meta.summary));
          cursor = page.cursor ?? undefined;
        } while (cursor);
        expect(seen).toEqual(["0", "1", "2", "3", "4"]);
      });

      it("details a change: revisions before and after each page", async () => {
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b")], meta: meta("1") });
        const c2 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a2", c1.revisions["a.md"]!), remove("b.md", c1.revisions["b.md"]!), write("c.md", "c")], meta: meta("2") });
        const detail = await s.getChange(ctx, bundle, c2.changeId);
        expect(detail?.pages).toEqual([
          { path: "a.md", before: c1.revisions["a.md"], after: c2.revisions["a.md"] },
          { path: "b.md", before: c1.revisions["b.md"], after: null },
          { path: "c.md", before: null, after: c2.revisions["c.md"] },
        ]);
        expect(await s.getChange(ctx, bundle, "no-such-change")).toBeNull();
      });
    });

    describe("undo (revertChange)", () => {
      it("restores updated, created and deleted pages as one new change", async () => {
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b")], meta: meta("1") });
        const before = await snapshot();
        const c2 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a2", c1.revisions["a.md"]!), remove("b.md", c1.revisions["b.md"]!), write("c.md", "c")], meta: meta("2") });
        const undoMeta = meta("undo 2", { trigger: "web" });
        const undo = await s.revertChange(ctx, bundle, c2.changeId, undoMeta);
        expect((await snapshot()).map(({ path, content }) => ({ path, content }))).toEqual(before.map(({ path, content }) => ({ path, content })));
        const { changes } = await s.listChanges(ctx, bundle);
        expect(changes.at(-1)).toMatchObject({ id: undo.changeId, meta: undoMeta, revertOf: c2.changeId, paths: ["a.md", "b.md", "c.md"] });
        expect(changes.find((c) => c.id === c2.changeId)?.revertedBy).toBe(undo.changeId);
      });

      it("refuses when a later change touched the same pages, and applies nothing", async () => {
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b")], meta: meta("1") });
        await s.applyChange(ctx, bundle, { edits: [write("b.md", "b2", c1.revisions["b.md"]!)], meta: meta("2") });
        const before = await snapshot();
        const error = await rejectsWith(s.revertChange(ctx, bundle, c1.changeId, meta("undo 1")), "conflict");
        expect(error.paths).toEqual(["b.md"]);
        expect(await snapshot()).toEqual(before);
      });

      it("allows undo when later changes touched other pages only", async () => {
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
        await s.applyChange(ctx, bundle, { edits: [write("b.md", "b")], meta: meta("2") });
        await s.revertChange(ctx, bundle, c1.changeId, meta("undo 1"));
        expect(await s.read(ctx, bundle, "a.md")).toBeNull();
        expect((await s.read(ctx, bundle, "b.md"))?.content).toBe("b");
      });

      it("refuses to undo the same change twice, and refuses unknown changes", async () => {
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
        await s.revertChange(ctx, bundle, c1.changeId, meta("undo"));
        await rejectsWith(s.revertChange(ctx, bundle, c1.changeId, meta("undo again")), "already_undone");
        await rejectsWith(s.revertChange(ctx, bundle, "no-such-change", meta("x")), "not_found");
      });

      it("lets a source be filed again after its change was undone (spec 6)", async () => {
        const sourceId = "rec:otter:42";
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1", { sourceId }) });
        await s.revertChange(ctx, bundle, c1.changeId, meta("undo"));
        const [record] = (await s.listChanges(ctx, bundle, { sourceId })).changes;
        expect(record?.revertedBy).not.toBeNull();
      });

      describe("with options (D28)", () => {
        it("neither restores skipped paths nor lets later edits to them block", async () => {
          const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("log.md", "log 1")], meta: meta("1") });
          const c2 = await s.applyChange(ctx, bundle, { edits: [write("log.md", "log 2", c1.revisions["log.md"]!)], meta: meta("2") });
          const undo = await s.revertChange(ctx, bundle, c1.changeId, meta("undo 1"), { skip: ["log.md"] });
          expect(await s.read(ctx, bundle, "a.md")).toBeNull();
          expect((await s.read(ctx, bundle, "log.md"))?.revision).toBe(c2.revisions["log.md"]);
          expect(Object.keys(undo.revisions)).toEqual(["a.md"]);
          expect((await s.listChanges(ctx, bundle)).changes.at(-1)?.paths).toEqual(["a.md"]);
        });

        it("applies added edits in the same change, built from the pages as the undo leaves them", async () => {
          const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b"), write("log.md", "log 1")], meta: meta("1") });
          const c2 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a2", c1.revisions["a.md"]!), write("c.md", "c"), write("log.md", "log 2", c1.revisions["log.md"]!)], meta: meta("2") });
          let seen: unknown;
          const undo = await s.revertChange(ctx, bundle, c2.changeId, meta("undo 2"), {
            skip: ["log.md"],
            alsoApply: (restored) => {
              seen = [...restored].sort((x, y) => (x.path < y.path ? -1 : 1));
              return [write("log.md", "log 3", c2.revisions["log.md"]!)];
            },
          });
          expect(seen).toEqual([
            { path: "a.md", content: "a" },
            { path: "c.md", content: null },
          ]);
          expect((await s.read(ctx, bundle, "log.md"))?.content).toBe("log 3");
          expect((await s.read(ctx, bundle, "a.md"))?.content).toBe("a");
          expect(await s.read(ctx, bundle, "c.md")).toBeNull();
          const { changes } = await s.listChanges(ctx, bundle);
          expect(changes).toHaveLength(3);
          expect(changes.at(-1)).toMatchObject({ id: undo.changeId, revertOf: c2.changeId, paths: ["a.md", "c.md", "log.md"] });
        });

        it("refuses as stale, applying nothing, when an added edit's base is not current", async () => {
          const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("log.md", "log 1")], meta: meta("1") });
          await s.applyChange(ctx, bundle, { edits: [write("log.md", "log 2", c1.revisions["log.md"]!)], meta: meta("2") });
          const before = await snapshot();
          const error = await rejectsWith(
            s.revertChange(ctx, bundle, c1.changeId, meta("undo"), { skip: ["log.md"], alsoApply: () => [write("log.md", "log x", c1.revisions["log.md"]!)] }),
            "stale",
          );
          expect(error.paths).toEqual(["log.md"]);
          expect(await snapshot()).toEqual(before);
          expect((await s.listChanges(ctx, bundle)).changes.map((c) => c.revertedBy)).toEqual([null, null]);
        });

        it("refuses an added edit to a page the undo restores", async () => {
          const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
          await rejectsWith(
            s.revertChange(ctx, bundle, c1.changeId, meta("undo"), { alsoApply: () => [write("a.md", "x", c1.revisions["a.md"]!)] }),
            "invalid",
          );
          expect((await s.read(ctx, bundle, "a.md"))?.content).toBe("a");
        });
      });

      it("leaves nothing behind when an undo dies part-way", async (t) => {
        if (!h.failNextWriteAfter) return t.skip();
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b")], meta: meta("1") });
        const before = await snapshot();
        h.failNextWriteAfter(1);
        await rejectsWith(s.revertChange(ctx, bundle, c1.changeId, meta("undo")), "unavailable");
        expect(await snapshot()).toEqual(before);
        expect((await s.listChanges(ctx, bundle)).changes.map((c) => c.revertedBy)).toEqual([null]);
      });
    });

    describe("edits outside the app (rule 4)", () => {
      it("reads reflect them, and they make a base revision stale", async (t) => {
        if (!h.editOutside) return t.skip();
        const v1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
        await h.editOutside(bundle, "a.md", "edited in Drive");
        const now = await s.read(ctx, bundle, "a.md");
        expect(now?.content).toBe("edited in Drive");
        expect(now?.revision).not.toBe(v1.revisions["a.md"]);
        await rejectsWith(s.applyChange(ctx, bundle, { edits: [write("a.md", "mine", v1.revisions["a.md"]!)], meta: meta("2") }), "stale");
      });

      it("block an undo of the change they followed", async (t) => {
        if (!h.editOutside) return t.skip();
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
        await h.editOutside(bundle, "a.md", "edited in Drive");
        await rejectsWith(s.revertChange(ctx, bundle, c1.changeId, meta("undo")), "conflict");
      });
    });

    describe("export (rule 8, S7)", () => {
      const all = async (files: AsyncIterable<{ path: string; content: string; revision: string }>) => {
        const out = [];
        for await (const f of files) out.push(f);
        return out;
      };

      it("holds every current file and the bundle's details", async () => {
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("b.md", "b"), write("a.md", "a"), write("raw/x.md", "source"), write("gone.md", "x")], meta: meta("1") });
        const c2 = await s.applyChange(ctx, bundle, { edits: [remove("gone.md", c1.revisions["gone.md"]!)], meta: meta("2") });
        const out = await s.export(ctx, bundle);
        expect(out.bundle.id).toBe(bundle);
        expect(out.bundle.name).toBe("Leadership");
        expect(out.at).toBe(c2.changeId);
        expect(out.count).toBe(3);
        const files = await all(out.files());
        expect(files).toEqual(await snapshot());
        expect(files.map((p) => p.path)).toEqual(["a.md", "b.md", "raw/x.md"]);
      });

      it("is one snapshot: a change made while reading doesn't show", async () => {
        const c1 = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a1"), write("b.md", "b1")], meta: meta("1") });
        const out = await s.export(ctx, bundle);
        await s.applyChange(ctx, bundle, { edits: [write("a.md", "a2", c1.revisions["a.md"]!), write("c.md", "c")], meta: meta("2") });
        const files = await all(out.files());
        expect(files.map((f) => [f.path, f.content])).toEqual([
          ["a.md", "a1"],
          ["b.md", "b1"],
        ]);
        expect(out.at).toBe(c1.changeId);
      });

      it("of an empty bundle is empty, at no change", async () => {
        const out = await s.export(ctx, bundle);
        expect(out.at).toBeNull();
        expect(out.count).toBe(0);
        expect(await all(out.files())).toEqual([]);
      });

      it("of an unknown bundle is not_found", async () => {
        await rejectsWith(s.export(ctx, `${s.backend}:nope-${Date.now()}`), "not_found");
      });
    });

    describe("clone access (S7)", () => {
      it("is read-only, short-lived and holds no credential in the address, or unsupported", async () => {
        await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
        if (!s.capabilities.clones) {
          await rejectsWith(s.cloneAccess(ctx, bundle, 3600), "unsupported");
          return;
        }
        const before = Date.now();
        const access = await s.cloneAccess(ctx, bundle, 3600);
        expect(access.token.length).toBeGreaterThan(10);
        expect(access.remote).not.toContain(access.token);
        expect(access.remote).not.toMatch(/^[a-z]+:\/\/[^/]*@/i);
        const ends = Date.parse(access.expiresAt) - before;
        expect(ends).toBeGreaterThan(50 * 60_000);
        expect(ends).toBeLessThanOrEqual(61 * 60_000);
      });
    });
  });
}
