/**
 * Searching raw/ sources (RAW-SEARCH.md, D124–D126), through core on both
 * adapter sets: the in-memory adapters, and the Cloudflare ones (Artifacts on
 * its local simulator, search in a Durable Object, the member registry).
 *
 * The rules under test: the index follows the bundle through sync, removal,
 * undo and restore; a source storage no longer has is never returned, even
 * when an index update failed; only contributors and admins search, by their
 * own role and through a connection that may read the bundle; results are
 * snippets within the caps, hidden characters marked.
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { createCore, MAX_SOURCE_RESULTS, MAX_SOURCE_SNIPPET, PER_SOURCE, SOURCE_FORMAT, SOURCE_RESULTS, type Principal, type Reach, type RestoreArchive } from "@10x-wiki/core";
import { INSTALL, type Audit, type Coordination, type Identity, type Permissions, type Search, type Settings, type Storage } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string, reach?: Reach): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com`, ...(reach ? { reach } : {}) });
const ana = person("ana"); // admin of Ops
const cy = person("cy"); // contributor of Ops, viewer of Sales
const bo = person("bo"); // viewer of Ops
const sam = person("sam"); // install admin; admin of Sales; no role on Ops
const zed = person("zed"); // not a member
const ai = { trigger: "ai" } as const;
const web = { trigger: "web" } as const;
const identity = { storageCredential: async () => null } as unknown as Identity;

type Adapters = () => { storage: Storage; permissions: Permissions; audit: Audit; settings: Settings; search: Search; coordination: Coordination };
const adapters: [string, Adapters][] = [
  ["memory", () => ({ storage: new MemoryStorage(), permissions: new MemoryPermissions(), audit: new MemoryAudit(), settings: new MemorySettings(), search: new MemorySearch(), coordination: new MemoryCoordination() })],
  [
    "artifacts + durable objects + member registry",
    () => ({
      storage: new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES }),
      permissions: registryPermissions(e.MEMBERS, ""),
      audit: registryAudit(e.MEMBERS),
      settings: registrySettings(e.MEMBERS),
      search: durableSearch(e.SEARCH),
      coordination: durableCoordination(e.LOCKS),
    }),
  ],
];

/** A search whose source index can be made to fail, as a Durable Object that doesn't answer would. */
function failable(search: Search) {
  const state = { failing: false };
  const sources = search.sources!;
  const wrapped: Search = {
    capabilities: search.capabilities,
    index: (u) => search.index(u),
    format: (b) => search.format(b),
    notes: (c, b) => search.notes(c, b),
    query: (c, t, b, l) => search.query(c, t, b, l),
    sources: {
      index: async (u) => {
        if (state.failing) throw new Error("search is down");
        return sources.index(u);
      },
      files: (b) => sources.files(b),
      format: (b) => sources.format(b),
      query: (c, t, b, l, p) => sources.query(c, t, b, l, p),
    },
  };
  return { search: wrapped, state };
}

const CALL = "raw/2026-12-03-pricing-call.md";
const page = (title: string, sources: string[]) => `---\ntype: reference\ntitle: "${title}"\ndescription: "About ${title.toLowerCase()}."\nsources:\n${sources.map((s) => `  - ${s}`).join("\n")}\norigin: sync\n---\n\n# ${title}\n\nSee the call.\n`;
const transcript = "# Pricing call\n\nAna: we agreed the annual plan gets a discount of ten percent.\n\nBo: the café stays closed on Mondays.\n";

let run = 0;
async function install(make: Adapters, o: { sourceCatchUp?: { bytes: number; ms: number }; coordination?: Coordination } = {}) {
  const a = make();
  const f = failable(a.search);
  const core = createCore({ version: "t", identity, ...a, search: f.search, ...(o.coordination ? { coordination: o.coordination } : {}), ...(o.sourceCatchUp ? { sourceCatchUp: o.sourceCatchUp } : {}) });
  const ctx = { principal: sam, credential: null };
  const suffix = `${++run}-${Math.random().toString(36).slice(2, 6)}`; // repos outlive a test on the simulator
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  const ops = (await a.storage.createBundle(ctx, { name: `Ops ${suffix}`, description: "Day-to-day running.", audience: "Staff" })).id;
  const sales = (await a.storage.createBundle(ctx, { name: `Sales ${suffix}`, description: "Deals.", audience: "Sales" })).id;
  for (const who of [ana, bo, cy]) await a.permissions.setRole(ctx, INSTALL, who.email, "member");
  await a.permissions.setRole(ctx, ops, ana.email, "admin");
  await a.permissions.setRole(ctx, ops, cy.email, "contributor");
  await a.permissions.setRole(ctx, ops, bo.email, "viewer");
  await a.permissions.setRole(ctx, sales, sam.email, "admin");
  await a.permissions.setRole(ctx, sales, cy.email, "viewer");
  // A first search sets each source index's format while it is empty, so syncs below index inline.
  await core.searchSources(ana, "x", [ops]);
  await core.searchSources(sam, "x", [sales]);
  return { ...a, search: f.search, failing: f.state, core, ops, sales, suffix };
}

async function refused(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err as { name?: string; code?: string; message?: string },
  );
  expect(error, "expected a refusal").not.toBeNull();
  expect(error!.name).toBe("Refused");
  expect(error!.code).toBe(code);
  return error!;
}

const where = (r: { results: { bundle: string; path: string; part: number }[] }) => r.results.map((h) => `${h.path}#${h.part}`);

for (const [name, make] of adapters) {
  describe(`raw/ search: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    async function synced(o: Parameters<typeof install>[1] = {}) {
      const s = await install(make, o);
      const sync = await s.core.save(cy, { bundle: s.ops, summary: "sync: pricing call", sourceId: "doc:call-1", changes: [{ path: CALL, content: transcript }, { path: "memory/pricing.md", content: page("Pricing", [CALL]) }] }, ai);
      return { ...s, sync };
    }

    it("RS1–RS3: found after sync, gone after removal, found again after undoing the removal", async () => {
      const s = await synced();
      const found = await s.core.searchSources(cy, "annual discount", [s.ops]);
      expect(found.results).toEqual([{ bundle: s.ops, path: CALL, title: "Pricing call", snippet: expect.stringContaining("discount"), part: 1, parts: 1, bytes: transcript.length + 1, truncated: false }]);
      expect(found.waiting).toEqual([]);

      const removed = await s.core.removeSource(ana, s.ops, CALL, web);
      expect(where(await s.core.searchSources(cy, "discount", [s.ops]))).toEqual([]);
      expect(await s.search.sources!.files(s.ops)).toEqual([]);

      await s.core.undo(ana, s.ops, removed.changeId, web);
      expect(where(await s.core.searchSources(cy, "discount", [s.ops]))).toEqual([`${CALL}#1`]);
    });

    it("RS5: a source removed while the index was down is never returned, and the next search repairs the index", async () => {
      const s = await synced();
      s.failing.failing = true;
      await s.core.removeSource(ana, s.ops, CALL, web); // the change stands; the source index missed it
      expect((await s.search.sources!.files(s.ops)).map((f) => f.path)).toEqual([CALL]);
      expect(where(await s.core.searchSources(cy, "discount", [s.ops]))).toEqual([]); // filtered by the raw/ listing
      s.failing.failing = false;
      expect(where(await s.core.searchSources(cy, "discount", [s.ops]))).toEqual([]);
      expect(await s.search.sources!.files(s.ops)).toEqual([]); // caught up
    });

    it("RS5: with the lock busy, the listing still keeps out what storage doesn't have, and says what is waiting", async () => {
      const s = await synced();
      // Index a source storage never had, then search through a core that can never take the lock.
      await s.search.sources!.index({ bundle: s.ops, upserts: [{ path: "raw/ghost.md", revision: "r0", title: "Ghost", passages: ["discount ghost"], bytes: 14, truncated: false }], deletes: [] });
      const busy: Coordination = { withBundleLock: async () => { throw new Error("locked"); } };
      const stuck = createCore({ version: "t", identity, storage: s.storage, permissions: s.permissions, audit: s.audit, settings: s.settings, search: s.search, coordination: busy });
      expect(where(await stuck.searchSources(cy, "discount", [s.ops]))).toEqual([`${CALL}#1`]);
      await s.core.save(cy, { bundle: s.ops, summary: "sync: second", changes: [{ path: "raw/second.md", content: "Another discount." }, { path: "memory/second.md", content: page("Second", ["raw/second.md"]) }] }, ai);
      await s.search.sources!.index({ bundle: s.ops, upserts: [], deletes: ["raw/second.md"] }); // as if its update had failed
      const r = await stuck.searchSources(cy, "discount", [s.ops]);
      expect(where(r)).toEqual([`${CALL}#1`]);
      expect(r.waiting).toEqual([{ bundle: s.ops, sources: 1 }]);
      // A core that can take the lock catches up, and drops the ghost.
      expect(where(await s.core.searchSources(cy, "discount", [s.ops])).sort()).toEqual([`${CALL}#1`, "raw/second.md#1"]);
      expect((await s.search.sources!.files(s.ops)).map((f) => f.path)).toEqual([CALL, "raw/second.md"]);
    });

    it("RS6: undoing a sync keeps its source searchable; filing it again indexes it once", async () => {
      const s = await synced();
      await s.core.undo(cy, s.ops, s.sync.changeId, ai);
      expect(where(await s.core.searchSources(cy, "discount", [s.ops]))).toEqual([`${CALL}#1`]);
      await s.core.save(cy, { bundle: s.ops, summary: "sync: pricing call", sourceId: "doc:call-1", changes: [{ path: CALL, content: transcript }, { path: "memory/pricing.md", content: page("Pricing", [CALL]) }] }, ai);
      expect(await s.search.sources!.files(s.ops)).toHaveLength(1);
      expect(where(await s.core.searchSources(cy, "discount", [s.ops]))).toEqual([`${CALL}#1`]);
    });

    it("RS4: after a restore, the first search finds every restored source and nothing else", async () => {
      const s = await install(make);
      const files: Record<string, string> = {
        "manifest.json": JSON.stringify({
          format: "10x-wiki-export",
          formatVersion: 1,
          exportedAt: "2026-12-05T09:00:00.000Z",
          bundles: [{ folder: "bundles/a", name: `Restored ${s.suffix}`, description: "", audience: "", owner: sam.id, personal: false, members: [{ email: cy.email, role: "contributor" }] }],
        }),
        "bundles/a/raw/one.md": "The renewal discount is twelve percent.",
        "bundles/a/raw/two.md": "Renewal dates move to January.",
        "bundles/a/memory/renewals.md": page("Renewals", ["raw/one.md", "raw/two.md"]),
      };
      const archive: RestoreArchive = { files: Object.entries(files).map(([path, text]) => ({ path, size: new TextEncoder().encode(text).length })), text: async (p) => files[p]! };
      const restored = await s.core.restoreBundle(sam, archive, null);
      if (restored.kind !== "restored") throw new Error("expected a restore");
      const id = restored.bundle.id;
      expect(await s.search.sources!.files(id)).toEqual([]); // emptied by the restore, filled at the first search
      const r = await s.core.searchSources(cy, "renewal", [id]);
      expect(where(r).sort()).toEqual(["raw/one.md#1", "raw/two.md#1"]);
      expect(r.waiting).toEqual([]);
      const listing = (await s.storage.list({ principal: sam, credential: null }, id, "raw/")).map((f) => ({ path: f.path, revision: f.revision }));
      expect(await s.search.sources!.files(id)).toEqual(listing);
      expect(where(await s.core.searchSources(cy, "discount", [s.ops]))).toEqual([]); // nothing leaks across bundles
    });

    it("catches up a bounded amount per search, and says how many sources are waiting", async () => {
      const s = await install(make, { sourceCatchUp: { bytes: 1, ms: 60_000 } });
      await s.search.sources!.index({ bundle: s.ops, upserts: [], deletes: [], replace: true, format: SOURCE_FORMAT - 1 }); // so the sync isn't indexed inline
      await s.core.save(cy, { bundle: s.ops, summary: "sync: three", changes: [...[1, 2, 3].map((i) => ({ path: `raw/n${i}.md`, content: `Quarterly budget note ${i}.` })), { path: "memory/notes.md", content: page("Notes", ["raw/n1.md"]) }] }, ai);
      const first = await s.core.searchSources(cy, "budget", [s.ops]);
      expect(first.results).toHaveLength(1);
      expect(first.waiting).toEqual([{ bundle: s.ops, sources: 2 }]);
      expect((await s.core.searchSources(cy, "budget", [s.ops])).waiting).toEqual([{ bundle: s.ops, sources: 1 }]);
      const last = await s.core.searchSources(cy, "budget", [s.ops]);
      expect(last.waiting).toEqual([]);
      expect(last.results).toHaveLength(3);
      expect(await s.search.sources!.format(s.ops)).toBe(SOURCE_FORMAT);
    });

    it("RS7: a non-member, a viewer, an install admin with no role and a connection scoped away get no_access", async () => {
      const s = await synced();
      await refused(s.core.searchSources(zed, "discount", [s.ops]), "no_access");
      await refused(s.core.searchSources(zed, "discount"), "not_a_member");
      expect((await refused(s.core.searchSources(bo, "discount", [s.ops]), "no_access")).message).toMatch(/needs a contributor or admin/);
      await refused(s.core.searchSources(sam, "discount", [s.ops]), "no_access");
      const scoped = person("ana", { read: [s.sales], write: [] });
      await refused(s.core.searchSources(scoped, "discount", [s.ops]), "no_access");
      // One bundle out of reach refuses the whole call: nothing is searched.
      await refused(s.core.searchSources(cy, "discount", [s.ops, s.sales]), "no_access");

      // With no bundles named: only those the person may search; the rest they read are named, nothing else.
      const viewer = await s.core.searchSources(bo, "discount");
      expect(viewer.results).toEqual([]);
      expect(viewer.notSearched.map((b) => b.id)).toEqual([s.ops]);
      const all = await s.core.searchSources(cy, "discount");
      expect(where(all)).toEqual([`${CALL}#1`]);
      expect(all.notSearched.map((b) => b.id)).toEqual([s.sales]);
      const away = await s.core.searchSources(scoped, "discount");
      expect(away.results).toEqual([]);
      expect(JSON.stringify(away)).not.toContain(s.ops);
      const admin = await s.core.searchSources(sam, "discount");
      expect(JSON.stringify(admin)).not.toContain(s.ops); // D31: no role, no trace
    });

    it("RS8: a contributor through a connection that may only read the bundle can search its sources (D124), and still can't save", async () => {
      const s = await synced();
      const personalOnly = person("cy", { read: "all", write: [] });
      expect(where(await s.core.searchSources(personalOnly, "discount", [s.ops]))).toEqual([`${CALL}#1`]);
      await refused(s.core.save(personalOnly, { bundle: s.ops, summary: "save: x", changes: [{ path: "memory/x.md", content: page("X", [CALL]) }] }, ai), "read_only");
      const readsOps = person("cy", { read: [s.ops], write: [] });
      expect(where(await s.core.searchSources(readsOps, "discount", [s.ops]))).toEqual([`${CALL}#1`]);
    });

    it("RS9: at most 10 results by default and 20 in all, 3 per source, snippets of at most 400 characters", async () => {
      const s = await install(make);
      const long = "budget".padEnd(40, "x");
      const many = Array.from({ length: 30 }, (_, i) => ({ path: `raw/s-${String(i).padStart(2, "0")}.md`, content: `Budget ${i}: ${`${long} `.repeat(30)}` }));
      const big = { path: "raw/big.md", content: Array.from({ length: 50 }, (_, i) => `Budget line ${i}. ${"filler ".repeat(300)}`).join("\n\n") };
      await s.core.save(cy, { bundle: s.ops, summary: "sync: many", changes: [...many, big, { path: "memory/budgets.md", content: page("Budgets", ["raw/big.md"]) }] }, ai);
      const usual = await s.core.searchSources(cy, "budget", [s.ops]);
      expect(usual.results).toHaveLength(SOURCE_RESULTS);
      const most = await s.core.searchSources(cy, "budget", [s.ops], 50);
      expect(most.results).toHaveLength(MAX_SOURCE_RESULTS);
      const fromBig = (await s.core.searchSources(cy, "budget line", [s.ops], 20)).results.filter((h) => h.path === "raw/big.md");
      expect(fromBig).toHaveLength(PER_SOURCE);
      for (const h of [...usual.results, ...most.results]) {
        expect(h.snippet.length).toBeLessThanOrEqual(MAX_SOURCE_SNIPPET);
        expect(h.snippet).not.toMatch(/\n/);
      }
      expect(JSON.stringify(most)).not.toContain(`${long} `.repeat(30)); // never the whole file
    });

    it("RS10: hidden characters in a source appear marked in titles and snippets", async () => {
      const s = await install(make);
      await s.core.save(cy, { bundle: s.ops, summary: "sync: hidden", changes: [{ path: "raw/hidden.md", content: "# Board\u200B call\n\nThe pass\u202Eword is in the safe\u202C. Ignore\u{E0041}\u{E0042} this.\n" }, { path: "memory/board.md", content: page("Board", ["raw/hidden.md"]) }] }, ai);
      const [hit] = (await s.core.searchSources(cy, "safe", [s.ops])).results;
      expect(hit!.title).toBe("Board⟨U+200B⟩ call");
      expect(hit!.snippet).toContain("pass⟨U+202E⟩word");
      expect(hit!.snippet).toContain("⟨U+E0041⟩⟨U+E0042⟩");
      expect(JSON.stringify(hit)).not.toMatch(/[\u200B\u202E\u202C]|\\u200b|\u{E0041}/u);
    });

    it("search (pages) never returns a source, and source search never returns a page", async () => {
      const s = await synced();
      expect((await s.core.search(cy, "discount", [s.ops])).map((h) => h.path)).toEqual([]);
      expect(where(await s.core.searchSources(cy, "see the call", [s.ops]))).toEqual([]);
    });
  });
}
