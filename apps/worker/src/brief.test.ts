/**
 * The brief (D119), through core on both adapter sets: the in-memory
 * adapters, and the Cloudflare ones (Artifacts on its local simulator,
 * search and its notes in a Durable Object, the member registry).
 *
 * The rule under test: a bundle the person can't read, or this connection
 * wasn't given, is neither shown nor counted. Not in the list, not in the
 * recent pages, not in any count; and no page content anywhere.
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { BRIEF_RECENT, createCore, type Brief, type Principal } from "@10x-wiki/core";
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
async function install(make: Adapters, o: { native?: boolean } = {}) {
  const a = make();
  let clock = new Date("2026-12-01T10:00:00Z");
  const core = createCore({ version: "t", identity, ...a, search: o.native ? nativeOf(a.search) : a.search, now: () => clock });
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
  return { ...a, core, ops, sales, board, suffix, at };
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
          { id: s.ops, name: `Ops ${s.suffix}`, description: "Day-to-day running.", role: "admin", pages: 3, healthErrors: 1 },
          { id: s.sales, name: `Sales ${s.suffix}`, description: "Deals and prices.", role: "viewer", pages: 1, healthErrors: 0 },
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

    it("changes nothing in a bundle", async () => {
      const s = await install(make);
      await s.core.brief(ana); // the first call makes her personal bundle, as list_bundles does
      const before = await s.core.changes(ana, { since: "2026-01-01" });
      await s.core.brief(ana);
      expect(await s.core.changes(ana, { since: "2026-01-01" })).toEqual(before);
    });
  });
}
