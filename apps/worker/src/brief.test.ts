/**
 * The brief (D119), through core on both adapter sets: the in-memory
 * adapters, and the Cloudflare ones (Artifacts on its local simulator,
 * search and its notes in a Durable Object, the member registry).
 *
 * The rule under test: a bundle the person can't read, or this connection
 * wasn't given, is neither shown nor counted. Not in the list, not in the
 * recent pages, not in any count; and no page content anywhere.
 *
 * Read counts (RAW-SEARCH.md R4, RS16 and RS17): rows hold a path, a day and
 * a count, never who read; the brief names the most-read pages as paths, no
 * counts, and only in bundles the person reads.
 */
import { env, reset, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { BRIEF_MOST_READ, BRIEF_RECENT, createCore, type Brief, type Principal } from "@10x-wiki/core";
import { INSTALL, type Audit, type Identity, type Permissions, type Search, type Settings, type Storage } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const ana = person("ana"); // admin of Ops, viewer of Sales
const bo = person("bo"); // viewer of Ops only
const sam = person("sam"); // install admin; admin of Board only
const zed = person("zed"); // not a member
const ai = { trigger: "ai" } as const;
const identity = { storageCredential: async () => null } as unknown as Identity;

type Adapters = () => { storage: Storage; permissions: Permissions; audit: Audit; settings: Settings; search: Search; coordination: ReturnType<typeof durableCoordination> | MemoryCoordination };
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

/** A search that keeps no notes, as native search (Drive) would. */
const nativeOf = (s: Search): Search => ({ capabilities: { native: true }, index: (u) => s.index(u), format: (b) => s.format(b), query: (c, t, b, l) => s.query(c, t, b, l), notes: async () => null });

const SECRET = "SECRET-BODY-TEXT-7f3a"; // in page bodies: must never reach a brief
const fm = (title: string) => `---\ntype: reference\ntitle: "${title}"\ndescription: "About ${title.toLowerCase()}."\nsources:\n  - session:2026-12-01\n---\n\n# ${title}\n\n${SECRET}\n`;

let run = 0;
/** Calls made to search and storage, counted by name (D178). */
type Calls = Record<string, number>;

/** The same search, counting calls to notes() and to each summaries method. */
const countingSearch = (s: Search, calls: Calls): Search => {
  const n = (k: string) => (calls[k] = (calls[k] ?? 0) + 1);
  return Object.assign(Object.create(s) as Search, {
    notes: (c: Parameters<Search["notes"]>[0], b: string) => (n("notes"), s.notes(c, b)),
    ...(s.summaries
      ? {
          summaries: {
            get: (b: string, k: string) => (n("summaries.get"), s.summaries!.get(b, k)),
            set: (b: string, k: string, r: string, v: string) => (n("summaries.set"), s.summaries!.set(b, k, r, v)),
            noted: (b: string, p: readonly string[]) => (n("summaries.noted"), s.summaries!.noted(b, p)),
          },
        }
      : {}),
  });
};

/** The same storage, counting calls to listChanges (the history). */
const countingStorage = (s: Storage, calls: Calls): Storage =>
  Object.assign(Object.create(s) as Storage, { listChanges: (...a: Parameters<Storage["listChanges"]>) => ((calls.listChanges = (calls.listChanges ?? 0) + 1), s.listChanges(...a)) });

async function install(make: Adapters, o: { native?: boolean } = {}) {
  const a = make();
  let clock = new Date("2026-12-01T10:00:00Z");
  const calls: Calls = {};
  const search = countingSearch(o.native ? nativeOf(a.search) : a.search, calls);
  const core = createCore({ version: "t", identity, ...a, storage: countingStorage(a.storage, calls), search, now: () => clock });
  const ctx = { principal: sam, credential: null };
  const suffix = `${++run}-${Math.random().toString(36).slice(2, 6)}`; // repos outlive a test on the simulator
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  const ops = (await a.storage.createBundle(ctx, { name: `Ops ${suffix}`, description: "Day-to-day running.", audience: "Staff" })).id;
  const sales = (await a.storage.createBundle(ctx, { name: `Sales ${suffix}`, description: "Deals and prices.", audience: "Sales" })).id;
  const board = (await a.storage.createBundle(ctx, { name: `Board ${suffix}`, description: "Board papers.", audience: "Board" })).id;
  for (const who of [ana, bo]) await a.permissions.setRole(ctx, INSTALL, who.email, "member");
  await a.permissions.setRole(ctx, ops, ana.email, "admin");
  await a.permissions.setRole(ctx, ops, bo.email, "viewer");
  await a.permissions.setRole(ctx, sales, ana.email, "viewer");
  await a.permissions.setRole(ctx, sales, sam.email, "admin");
  await a.permissions.setRole(ctx, board, sam.email, "admin");
  const at = (iso: string) => (clock = new Date(iso));

  // Ops: three pages, one with a broken link (1 error). Sales: one page by sam.
  at("2026-12-02T09:00:00Z");
  await core.save(ana, { bundle: ops, summary: "save: ops pages", changes: [{ path: "memory/rota.md", content: fm("Rota") }, { path: "memory/hub.md", content: `${fm("Hub")}[[rota]] [[nowhere]]` }] }, ai);
  at("2026-12-03T09:00:00Z");
  await core.save(sam, { bundle: sales, summary: "save: prices", changes: [{ path: "memory/prices.md", content: fm("Prices") }] }, ai);
  at("2026-12-04T09:00:00Z");
  await core.save(ana, { bundle: ops, summary: "save: opening hours", changes: [{ path: "memory/hours.md", content: `${fm("Opening hours")}[[hub]]` }] }, ai);
  // Board: the newest pages of all, and three broken links. Nobody but sam may see a trace of them.
  at("2026-12-05T09:00:00Z");
  await core.save(sam, {
    bundle: board,
    summary: "save: board",
    changes: Array.from({ length: 12 }, (_, i) => ({ path: `memory/board-secret-${i}.md`, content: `${fm(`Board secret ${i}`)}${i < 3 ? `[[gone-${i}]]` : ""}` })),
  }, ai);
  at("2026-12-09T09:00:00Z");
  const reset = () => {
    for (const k of Object.keys(calls)) delete calls[k];
  };
  return { ...a, core, ops, sales, board, suffix, at, calls, reset };
}

/** Everything a brief says about a bundle that isn't the person's: nothing, anywhere in it. */
function expectNoTrace(b: Brief, ...bundles: { id: string; name: string }[]) {
  const all = JSON.stringify(b);
  for (const x of bundles) {
    expect(all).not.toContain(x.id);
    expect(all).not.toContain(x.name);
  }
  expect(all).not.toContain("board-secret");
  expect(all).not.toContain("Board secret");
  expect(all).not.toContain(SECRET); // no page content, ever
}

for (const [name, make] of adapters) {
  describe(`brief: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("gives the person's bundles, role, page count and health errors, and the newest pages with who changed them", async () => {
      const s = await install(make);
      const b = await s.core.brief(ana);
      const shared = b.bundles.filter((x) => x.id === s.ops || x.id === s.sales);
      expect(shared).toHaveLength(2);
      expect(shared).toEqual(
        expect.arrayContaining([
          { id: s.ops, name: `Ops ${s.suffix}`, description: "Day-to-day running.", role: "admin", pages: 3, healthErrors: 1, mostRead: [] },
          { id: s.sales, name: `Sales ${s.suffix}`, description: "Deals and prices.", role: "viewer", pages: 1, healthErrors: 0, mostRead: [] },
        ]),
      );
      // Her personal bundle (made on first use, as list_bundles does) is the only other one.
      expect(b.bundles.filter((x) => x.id !== s.ops && x.id !== s.sales)).toEqual([expect.objectContaining({ role: "admin", pages: 0, healthErrors: 0 })]);
      expect(b.recent).toEqual([
        { bundle: s.ops, path: "memory/hours.md", title: "Opening hours", changed: "2026-12-04T09:00:00.000Z", by: ana.id },
        { bundle: s.sales, path: "memory/prices.md", title: "Prices", changed: "2026-12-03T09:00:00.000Z", by: sam.id },
        { bundle: s.ops, path: "memory/hub.md", title: "Hub", changed: "2026-12-02T09:00:00.000Z", by: ana.id },
        { bundle: s.ops, path: "memory/rota.md", title: "Rota", changed: "2026-12-02T09:00:00.000Z", by: ana.id },
      ]);
      expectNoTrace(b, { id: s.board, name: `Board ${s.suffix}` });
    });

    it("a bundle the person can't read is neither shown nor counted", async () => {
      const s = await install(make);
      // bo reads Ops only: Sales and Board leave no trace, and Ops's counts are Ops's alone.
      const b = await s.core.brief(bo);
      expect(b.bundles.find((x) => x.id === s.ops)).toEqual(expect.objectContaining({ role: "viewer", pages: 3, healthErrors: 1 }));
      expect(b.bundles.map((x) => x.id)).not.toContain(s.sales);
      expect(b.recent.every((p) => p.bundle === s.ops || b.bundles.some((x) => x.id === p.bundle))).toBe(true);
      expect(b.recent.map((p) => p.path)).toEqual(["memory/hours.md", "memory/hub.md", "memory/rota.md"]);
      expectNoTrace(b, { id: s.board, name: `Board ${s.suffix}` }, { id: s.sales, name: `Sales ${s.suffix}` });
      // An install admin gets no bundle content by being one (D31): sam sees Board and Sales, never Ops.
      const own = await s.core.brief(sam);
      expect(own.bundles.map((x) => x.id)).not.toContain(s.ops);
      expect(JSON.stringify(own)).not.toContain(`Ops ${s.suffix}`);
      expect(own.recent).toHaveLength(BRIEF_RECENT);
      expect(own.recent.every((p) => p.bundle === s.board)).toBe(true);
      expect(own.bundles.find((x) => x.id === s.board)).toEqual(expect.objectContaining({ pages: 12, healthErrors: 3 }));
    });

    it("a connection sees only the bundles it was given, though the person has more (F3 reach)", async () => {
      const s = await install(make);
      const connected: Principal = { ...ana, reach: { read: [s.sales], write: [] } };
      const b = await s.core.brief(connected);
      expect(b.bundles).toEqual([expect.objectContaining({ id: s.sales, role: "viewer", pages: 1, healthErrors: 0 })]);
      expect(b.recent.map((p) => [p.bundle, p.path])).toEqual([[s.sales, "memory/prices.md"]]);
      expectNoTrace(b, { id: s.ops, name: `Ops ${s.suffix}` }, { id: s.board, name: `Board ${s.suffix}` });
    });

    it("gives the person's own role only where the connection's scope lowers it, never for a bundle outside it (D129)", async () => {
      const s = await install(make);
      // Reads everything, changes nothing: Ops (admin) is capped, Sales (viewer) isn't, Board isn't hers.
      const b = await s.core.brief({ ...ana, reach: { read: "all", write: [] } });
      expect(b.bundles.find((x) => x.id === s.ops)).toEqual(expect.objectContaining({ role: "viewer", ownRole: "admin" }));
      expect(b.bundles.find((x) => x.id === s.sales)).not.toHaveProperty("ownRole");
      // Given Ops to change, or no scope at all (the web app): her role, and nothing else.
      for (const p of [{ ...ana, reach: { read: "all" as const, write: [s.ops] } }, ana]) {
        const ops = (await s.core.brief(p)).bundles.find((x) => x.id === s.ops);
        expect(ops).toEqual(expect.objectContaining({ role: "admin" }));
        expect(ops).not.toHaveProperty("ownRole");
      }
      expect((await s.core.brief(ana)).bundles.some((x) => "ownRole" in x)).toBe(false);
      // Outside the scope: not there, so no role of any kind.
      const narrow = await s.core.brief({ ...ana, reach: { read: [s.sales], write: [] } });
      expectNoTrace(narrow, { id: s.ops, name: `Ops ${s.suffix}` }, { id: s.board, name: `Board ${s.suffix}` });
    });

    it("refuses someone who isn't a member, as list_bundles does", async () => {
      const s = await install(make);
      await expect(s.core.brief(zed)).rejects.toMatchObject({ code: "not_a_member" });
    });

    it("without current notes: counts and titles from the index page, who from the changes, and no health errors", async () => {
      const s = await install(make, { native: true });
      const b = await s.core.brief(ana);
      expect(b.bundles.find((x) => x.id === s.ops)).toEqual(expect.objectContaining({ pages: 3, healthErrors: null }));
      expect(b.recent.slice(0, 2)).toEqual([
        { bundle: s.ops, path: "memory/hours.md", title: "Opening hours", changed: "2026-12-04T09:00:00.000Z", by: ana.id },
        { bundle: s.sales, path: "memory/prices.md", title: "Prices", changed: "2026-12-03T09:00:00.000Z", by: sam.id },
      ]);
      expect(b.recent).toHaveLength(4);
      expectNoTrace(b, { id: s.board, name: `Board ${s.suffix}` });
    });

    /** Every read-count row a bundle keeps, as the adapter stores it. */
    const readRows = async (s: Awaited<ReturnType<typeof install>>, bundle: string): Promise<Record<string, unknown>[]> =>
      s.search instanceof MemorySearch
        ? s.search.readRows(bundle)
        : runInDurableObject(e.SEARCH.get(e.SEARCH.idFromName(bundle)), async (_o, state) => state.storage.sql.exec("SELECT * FROM reads ORDER BY path, day").toArray().map((r) => ({ ...r })));

    it("RS16: read counts store no one: path, day and count only, in the bundle read and no other", async () => {
      const s = await install(make);
      await s.core.read(bo, s.ops, "memory/rota.md", { count: true });
      await s.core.read(bo, s.ops, "memory/rota.md", { count: true });
      await s.core.read(ana, s.ops, "memory/hub.md", { count: true });
      // Not counted: a read made to edit or check something, the generated index, and a refused read.
      await s.core.read(bo, s.ops, "memory/hours.md");
      await s.core.read(bo, s.ops, "memory/index.md", { count: true });
      await expect(s.core.read(bo, s.sales, "memory/prices.md", { count: true })).rejects.toMatchObject({ code: "no_access" });
      const rows = await readRows(s, s.ops);
      expect(rows).toEqual([
        { path: "memory/hub.md", day: "2026-12-09", n: 1 },
        { path: "memory/rota.md", day: "2026-12-09", n: 2 },
      ]);
      expect(JSON.stringify(rows)).not.toMatch(/example\.com|ana|bo@|T\d\d:/); // no one, and nothing finer than the day
      expect(await readRows(s, s.sales)).toEqual([]);
      expect(await readRows(s, s.board)).toEqual([]);
    });

    it("RS17: the brief names the pages read most in 30 days, paths only, leaving out recent ones, and only in bundles the person reads", async () => {
      const s = await install(make);
      const reads = async (who: Principal, bundle: string, path: string, n: number) => {
        for (let i = 0; i < n; i++) await s.core.read(who, bundle, path, { count: true });
      };
      // Board's recent list holds 10 of its 12 pages (0, 1, 10, 11, 2 to 7); 8 and 9 are the only ones it leaves out.
      s.at("2026-11-01T09:00:00Z");
      await reads(sam, s.board, "memory/board-secret-9.md", 9); // older than 30 days: dropped, never counted
      s.at("2026-12-09T09:00:00Z");
      await reads(sam, s.board, "memory/board-secret-0.md", 5); // in the recent list: left out
      await reads(sam, s.board, "memory/board-secret-8.md", 3);
      await reads(sam, s.board, "memory/board-secret-9.md", 1);
      await reads(ana, s.ops, "memory/rota.md", 4);

      const own = await s.core.brief(sam);
      expect(own.bundles.find((x) => x.id === s.board)!.mostRead).toEqual(["memory/board-secret-8.md", "memory/board-secret-9.md"]);
      expect(own.bundles.find((x) => x.id === s.sales)!.mostRead).toEqual([]);
      expect(JSON.stringify(own)).not.toContain("rota"); // Ops is not his
      for (const who of [ana, bo]) {
        const b = await s.core.brief(who);
        expect(b.bundles.find((x) => x.id === s.ops)!.mostRead).toEqual([]); // rota is in the recent list
        expectNoTrace(b, { id: s.board, name: `Board ${s.suffix}` });
      }
      // A connection given only Sales: nothing from Ops or Board.
      const connected = await s.core.brief({ ...sam, reach: { read: [s.sales], write: [] } });
      expect(connected.bundles.map((x) => x.mostRead)).toEqual([[]]);
      expect(JSON.stringify(connected)).not.toContain("board-secret");
      expect(BRIEF_MOST_READ).toBe(3);
    });

    it("RS17: a deleted page leaves the line; native search keeps no counts, so the line is empty", async () => {
      const s = await install(make);
      for (const p of ["memory/board-secret-8.md", "memory/board-secret-9.md"]) await s.core.read(sam, s.board, p, { count: true });
      const del = await s.core.read(sam, s.board, "memory/board-secret-9.md");
      await s.core.save(sam, { bundle: s.board, summary: "save: drop 9", changes: [{ path: "memory/board-secret-9.md", delete: true, baseRevision: del.revision }] }, ai);
      expect((await s.core.brief(sam)).bundles.find((x) => x.id === s.board)!.mostRead).not.toContain("memory/board-secret-9.md");

      const native = await install(make, { native: true });
      await native.core.read(ana, native.ops, "memory/rota.md", { count: true });
      expect((await native.core.brief(ana)).bundles.every((x) => x.mostRead.length === 0)).toBe(true);
    });

    it("D178: a second brief reads the summary kept since the notes changed, not the notes; a save works it out again", async () => {
      const s = await install(make);
      await s.core.read(ana, s.ops, "memory/rota.md", { count: true });
      await s.core.brief(ana); // makes her personal bundle, as list_bundles does
      s.reset();
      const fresh = await s.core.brief(ana);
      // Ops, Sales and her personal bundle: each summary worked out from the notes once, then kept.
      s.reset();
      const kept = await s.core.brief(ana);
      expect(kept).toEqual(fresh);
      expect(s.calls.notes ?? 0).toBe(0);
      expect(s.calls["summaries.get"]).toBe(3);
      expect(s.calls["summaries.set"] ?? 0).toBe(0);

      // A save to Ops: only Ops is worked out again, and the brief says what changed.
      s.at("2026-12-10T09:00:00Z");
      await s.core.save(ana, { bundle: s.ops, summary: "save: menu", changes: [{ path: "memory/menu.md", content: fm("Menu") }] }, ai);
      s.reset();
      const after = await s.core.brief(ana);
      expect(s.calls.notes).toBe(1);
      expect(s.calls["summaries.set"]).toBe(1);
      expect(after.bundles.find((x) => x.id === s.ops)).toEqual(expect.objectContaining({ pages: 4, healthErrors: 1 }));
      expect(after.recent[0]).toEqual({ bundle: s.ops, path: "memory/menu.md", title: "Menu", changed: "2026-12-10T09:00:00.000Z", by: ana.id });
      s.reset();
      expect(await s.core.brief(ana)).toEqual(after);
      expect(s.calls.notes ?? 0).toBe(0);
    });

    it("D178: from the kept summary, the most-read line still leaves out a page that was deleted", async () => {
      const s = await install(make);
      for (const p of ["memory/board-secret-8.md", "memory/board-secret-9.md"]) await s.core.read(sam, s.board, p, { count: true });
      await s.core.brief(sam);
      const kept = await s.core.brief(sam); // from the summary: most-read paths are checked against the notes
      expect(kept.bundles.find((x) => x.id === s.board)!.mostRead).toEqual(["memory/board-secret-8.md", "memory/board-secret-9.md"]);
      expect(s.calls["summaries.noted"]).toBeGreaterThan(0);
    });

    it("D178: who changed each recent page comes from its note, without reading the history", async () => {
      const s = await install(make);
      await s.core.brief(ana);
      await s.core.save(ana, { bundle: s.ops, summary: "save: menu", changes: [{ path: "memory/menu.md", content: fm("Menu") }] }, ai);
      s.reset();
      const b = await s.core.brief(ana);
      expect(b.recent.map((p) => p.by)).toEqual([ana.id, ana.id, sam.id, ana.id, ana.id]);
      expect(s.calls.listChanges ?? 0).toBe(0);
    });

    it("D178: a note from before D178 has no 'by': the history says who, as before", async () => {
      const s = await install(make);
      const note = JSON.parse((await s.search.notes({ principal: ana, credential: null }, s.ops))!.find((n) => n.path === "memory/hours.md")!.note);
      delete note.by;
      await s.search.index({ bundle: s.ops, changeId: null, upserts: [], deletes: [], notes: [{ path: "memory/hours.md", note: JSON.stringify(note) }] });
      s.reset();
      const b = await s.core.brief(ana);
      expect(b.recent[0]).toEqual({ bundle: s.ops, path: "memory/hours.md", title: "Opening hours", changed: "2026-12-04T09:00:00.000Z", by: ana.id });
      expect(s.calls.listChanges).toBeGreaterThan(0);
    });

    it("changes nothing in a bundle", async () => {
      const s = await install(make);
      await s.core.brief(ana); // the first call makes her personal bundle, as list_bundles does
      const before = await s.core.changes(ana, { since: "2026-01-01" });
      await s.core.brief(ana);
      expect(await s.core.changes(ana, { since: "2026-01-01" })).toEqual(before);
    });
  });
}
