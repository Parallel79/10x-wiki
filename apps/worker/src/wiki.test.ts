/**
 * The write path (spec 6), undo, and gates A3 and A4, through core, run on
 * both the in-memory adapters and the Cloudflare ones (Artifacts on its local
 * simulator, Durable Objects on SQLite). Same tests, both pass.
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { createCore, type Core, type Principal } from "@10x-wiki/core";
import type { Identity, Storage } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const ana = person("ana"); // contributor
const bo = person("bo"); // viewer
const cy = person("cy"); // install member, no role in the bundle
const dan = person("dan"); // not a member at all
const ai = { trigger: "ai" } as const;

const identity: Identity = {
  provider: "test",
  signInUrl: () => "",
  completeSignIn: async () => ana,
  principal: () => null,
  revoke: async () => 0,
  storageCredential: async () => null,
};

interface Setup {
  core: Core;
  storage: Storage;
  bundle: string;
  other: string;
  /** The next storage write dies part-way (a killed push on Artifacts). */
  killNextWrite(): void;
}

type Adapters = () => { storage: Storage & { failNextWriteAfter(n: number): void }; search: ReturnType<typeof durableSearch>; coordination: ReturnType<typeof durableCoordination> };

const adapters: [string, Adapters][] = [
  ["memory", () => ({ storage: new MemoryStorage(), search: new MemorySearch(), coordination: new MemoryCoordination() })],
  [
    "artifacts + durable objects",
    () => ({ storage: new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES }), search: durableSearch(e.SEARCH), coordination: durableCoordination(e.LOCKS) }),
  ],
];

async function setup(make: Adapters): Promise<Setup> {
  const { storage, search, coordination } = make();
  const permissions = new MemoryPermissions();
  const core = createCore({ version: "t", identity, permissions, storage, search, coordination });
  const ctx = { principal: ana, credential: null };
  const bundle = (await storage.createBundle(ctx, { name: "Leadership", description: "Decisions", audience: "Leadership team" })).id;
  const other = (await storage.createBundle(ctx, { name: "Board", description: "Board only", audience: "Board" })).id;
  await permissions.setRole(ctx, bundle, ana.email, "contributor");
  await permissions.setRole(ctx, bundle, bo.email, "viewer");
  await permissions.setRole(ctx, other, ana.email, "admin");
  await permissions.setRole(ctx, "install", cy.email, "member");
  return { core, storage, bundle, other, killNextWrite: () => storage.failNextWriteAfter(1) };
}

const page = (title: string, body: string, sources = ["session:2026-12-04"]) =>
  `---\ntype: reference\ntitle: "${title}"\ndescription: "About ${title.toLowerCase()}."\nsources:\n${sources.map((s) => `  - ${s}`).join("\n")}\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n\n${body}\n`;

const create = (path: string, content: string) => ({ path, content, baseRevision: null });

async function refusedWith(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err as { name?: string; code?: string; message?: string; paths?: string[] },
  );
  expect(error, `expected a refusal ${code}`).not.toBeNull();
  expect(error!.name).toBe("Refused");
  expect(error!.code).toBe(code);
  return error!;
}

/** Every page, content and revision: what "no partial state" compares. */
async function snapshot(s: Setup) {
  const ctx = { principal: ana, credential: null };
  const refs = await s.storage.list(ctx, s.bundle);
  return Promise.all(refs.map(async (r) => (await s.storage.read(ctx, s.bundle, r.path))!));
}

for (const [name, make] of adapters) {
  describe(`write path (spec 6): ${name}`, () => {
    it("saves pages as one change, with the index and log regenerated in it, and reads, searches and lists them", async () => {
      const s = await setup(make);
      const saved = await s.core.save(
        ana,
        {
          bundle: s.bundle,
          summary: "save: Prices and travel",
          changes: [create("memory/pricing.md", page("Pricing", "We charge per seat. The annual plan has a discount.")), create("memory/people/travel.md", page("Travel policy", "Book economy."))],
        },
        ai,
      );
      expect(Object.keys(saved.revisions).sort()).toEqual(["memory/index.md", "memory/log.md", "memory/people/travel.md", "memory/pricing.md"]);
      expect(saved.searchUpdated).toBe(true);

      const index = await s.core.read(ana, s.bundle, "memory/index.md");
      expect(index.content).toContain("- [Travel policy](people/travel.md): About travel policy.\n- [Pricing](pricing.md): About pricing.");
      expect((await s.core.read(ana, s.bundle, "memory/log.md")).content).toMatch(/## \d{4}-\d{2}-\d{2}\n- \*\*save\*\* Prices and travel: 2 pages created \(ana\)/);
      expect((await s.core.read(bo, s.bundle, "memory/pricing.md")).revision).toBe(saved.revisions["memory/pricing.md"]);

      const hits = await s.core.search(bo, "annual discount");
      expect(hits.map((h) => [h.bundle, h.path, h.title])).toEqual([[s.bundle, "memory/pricing.md", "Pricing"]]);

      const { changes } = await s.core.changes(bo);
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({ id: saved.changeId, meta: { actor: ana.id, onBehalfOf: null, trigger: "ai", sourceId: null, summary: "save: Prices and travel" } });
      expect([...changes[0]!.paths].sort()).toEqual(Object.keys(saved.revisions).sort());
    });

    it("patches the index on later changes: updates titles, drops deleted pages", async () => {
      const s = await setup(make);
      const one = await s.core.save(ana, { bundle: s.bundle, summary: "save: two", changes: [create("memory/a.md", page("A", "a")), create("memory/b.md", page("B", "bananas"))] }, ai);
      await s.core.save(
        ana,
        {
          bundle: s.bundle,
          summary: "save: rename A, drop B",
          changes: [
            { path: "memory/a.md", content: page("A renamed", "a"), baseRevision: one.revisions["memory/a.md"]! },
            { path: "memory/b.md", delete: true, baseRevision: one.revisions["memory/b.md"]! },
          ],
        },
        ai,
      );
      const index = (await s.core.read(ana, s.bundle, "memory/index.md")).content;
      expect(index).toContain("- [A renamed](a.md)");
      expect(index).not.toContain("b.md");
      expect((await s.core.read(ana, s.bundle, "memory/log.md")).content).toContain("1 page changed, 1 deleted (ana)");
      expect(await s.core.search(ana, "bananas")).toEqual([]);
    });

    it("refuses a stale base revision and saves nothing", async () => {
      const s = await setup(make);
      const one = await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [create("memory/a.md", page("A", "one"))] }, ai);
      await s.core.save(ana, { bundle: s.bundle, summary: "save: a2", changes: [{ path: "memory/a.md", content: page("A", "two"), baseRevision: one.revisions["memory/a.md"]! }] }, ai);
      const before = await snapshot(s);
      const refused = await refusedWith(
        s.core.save(ana, { bundle: s.bundle, summary: "save: late", changes: [{ path: "memory/a.md", content: page("A", "mine"), baseRevision: one.revisions["memory/a.md"]! }, create("memory/c.md", page("C", "c"))] }, ai),
        "stale",
      );
      expect(refused.paths).toEqual(["memory/a.md"]);
      expect(await snapshot(s)).toEqual(before);
    });

    it("refuses what breaks the layout or page format, naming every problem, and saves nothing", async () => {
      const s = await setup(make);
      const refused = await refusedWith(
        s.core.save(
          ana,
          {
            bundle: s.bundle,
            summary: "save: bad",
            changes: [create("memory/index.md", "# mine"), create("memory/no-frontmatter.md", "# Hello"), create("notes.md", "x"), create("memory/x.md", page("X", "x").replace("origin: save", "origin: guess"))],
          },
          ai,
        ),
        "bad_format",
      );
      expect(refused.message).toContain("memory/index.md is generated");
      expect(refused.message).toContain("memory/no-frontmatter.md: starts with no frontmatter");
      expect(refused.message).toContain("notes.md: Pages go under memory/");
      expect(refused.message).toContain('memory/x.md: "origin" must be sync, save or query');
      expect(await snapshot(s)).toEqual([]);
    });

    it("keeps raw/ read-only once filed, and checks that cited sources exist", async () => {
      const s = await setup(make);
      const filed = await s.core.save(
        ana,
        { bundle: s.bundle, summary: "sync: Board call", sourceId: "doc:abc123", changes: [create("raw/2026-12-04-board.md", "Transcript."), create("memory/board.md", page("Board", "b", ["raw/2026-12-04-board.md"]))] },
        ai,
      );
      expect((await s.core.read(ana, s.bundle, "memory/log.md")).content).toContain("- **sync** [Board call](../raw/2026-12-04-board.md): 1 page created (ana)");
      await refusedWith(
        s.core.save(ana, { bundle: s.bundle, summary: "save: edit raw", changes: [{ path: "raw/2026-12-04-board.md", content: "edited", baseRevision: filed.revisions["raw/2026-12-04-board.md"]! }] }, ai),
        "bad_format",
      );
      await refusedWith(
        s.core.save(ana, { bundle: s.bundle, summary: "save: drop raw", changes: [{ path: "raw/2026-12-04-board.md", delete: true, baseRevision: filed.revisions["raw/2026-12-04-board.md"]! }] }, ai),
        "bad_format",
      );
      const missing = await refusedWith(s.core.save(ana, { bundle: s.bundle, summary: "save: x", changes: [create("memory/x.md", page("X", "x", ["raw/nope.md"]))] }, ai), "bad_format");
      expect(missing.message).toContain("source raw/nope.md does not exist");
    });

    it("refuses a source already filed; once undone, it can be filed again (spec 6)", async () => {
      const s = await setup(make);
      const sourceId = "meeting:evt42:2026-12-04T09:00:00Z";
      const first = await s.core.save(
        ana,
        { bundle: s.bundle, summary: "sync: Standup", sourceId, changes: [create("raw/standup.md", "notes"), create("memory/standup.md", page("Standup", "s", ["raw/standup.md"]))] },
        ai,
      );
      const dup = await refusedWith(
        s.core.save(ana, { bundle: s.bundle, summary: "sync: Standup again", sourceId, changes: [create("memory/standup-2.md", page("Standup 2", "s", ["raw/standup.md"]))] }, ai),
        "duplicate_source",
      );
      expect(dup.message).toContain(first.changeId);
      await s.core.undo(ana, s.bundle, first.changeId, ai);
      // The raw copy stays (read-only once filed); the refiling cites it.
      expect((await s.core.read(ana, s.bundle, "raw/standup.md")).content).toBe("notes");
      await s.core.save(ana, { bundle: s.bundle, summary: "sync: Standup again", sourceId, changes: [create("memory/standup.md", page("Standup", "s2", ["raw/standup.md"]))] }, ai);
      await refusedWith(s.core.save(ana, { bundle: s.bundle, summary: "x", sourceId: "not-a-source-id", changes: [create("memory/q.md", page("Q", "q"))] }, ai), "bad_format");
    });
  });

  describe(`undo: ${name}`, () => {
    it("restores every page the change touched and regenerates the index and log in the same change", async () => {
      const s = await setup(make);
      const one = await s.core.save(ana, { bundle: s.bundle, summary: "save: a and b", changes: [create("memory/a.md", page("A", "a")), create("memory/b.md", page("B", "b"))] }, ai);
      const two = await s.core.save(
        ana,
        {
          bundle: s.bundle,
          summary: "save: edit a, drop b, add c",
          changes: [
            { path: "memory/a.md", content: page("A edited", "a2"), baseRevision: one.revisions["memory/a.md"]! },
            { path: "memory/b.md", delete: true, baseRevision: one.revisions["memory/b.md"]! },
            create("memory/c.md", page("C", "c")),
          ],
        },
        ai,
      );
      const undone = await s.core.undo(ana, s.bundle, two.changeId, ai);
      expect((await s.core.read(ana, s.bundle, "memory/a.md")).content).toBe(page("A", "a"));
      expect((await s.core.read(ana, s.bundle, "memory/b.md")).content).toBe(page("B", "b"));
      await refusedWith(s.core.read(ana, s.bundle, "memory/c.md"), "not_found");
      const index = (await s.core.read(ana, s.bundle, "memory/index.md")).content;
      expect(index).toContain("- [A](a.md)");
      expect(index).toContain("- [B](b.md)");
      expect(index).not.toContain("c.md");
      expect((await s.core.read(ana, s.bundle, "memory/log.md")).content).toContain("- **undo** edit a, drop b, add c: 1 page created, 1 changed, 1 deleted (ana)");
      expect((await s.core.search(ana, "edited")).length).toBe(0);
      const { changes } = await s.core.changes(ana);
      expect(changes[0]).toMatchObject({ id: undone.changeId, revertOf: two.changeId, meta: { summary: "undo: edit a, drop b, add c" } });
      expect(changes.find((c) => c.id === two.changeId)?.revertedBy).toBe(undone.changeId);
      await refusedWith(s.core.undo(ana, s.bundle, two.changeId, ai), "already_undone");
    });

    it("undoes an older change when later changes touched other pages only (index and log do not block, D28)", async () => {
      const s = await setup(make);
      const one = await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [create("memory/a.md", page("A", "a"))] }, ai);
      await s.core.save(ana, { bundle: s.bundle, summary: "save: b", changes: [create("memory/b.md", page("B", "b"))] }, ai);
      await s.core.undo(ana, s.bundle, one.changeId, ai);
      await refusedWith(s.core.read(ana, s.bundle, "memory/a.md"), "not_found");
      const index = (await s.core.read(ana, s.bundle, "memory/index.md")).content;
      expect(index).not.toContain("a.md");
      expect(index).toContain("- [B](b.md)");
    });

    it("refuses when a later change edited the same page, and changes nothing", async () => {
      const s = await setup(make);
      const one = await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [create("memory/a.md", page("A", "a"))] }, ai);
      await s.core.save(ana, { bundle: s.bundle, summary: "save: a2", changes: [{ path: "memory/a.md", content: page("A", "a2"), baseRevision: one.revisions["memory/a.md"]! }] }, ai);
      const before = await snapshot(s);
      const refused = await refusedWith(s.core.undo(ana, s.bundle, one.changeId, ai), "conflict");
      expect(refused.paths).toEqual(["memory/a.md"]);
      expect(await snapshot(s)).toEqual(before);
      await refusedWith(s.core.undo(ana, s.bundle, "no-such-change", ai), "not_found");
    });
  });

  describe(`gate A3, racing saves and a killed write: ${name}`, () => {
    it("two saves racing on the same page: exactly one lands, the other is refused, nothing partial", async () => {
      const s = await setup(make);
      const one = await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [create("memory/a.md", page("A", "a"))] }, ai);
      const base = one.revisions["memory/a.md"]!;
      const results = await Promise.allSettled(
        ["first", "second"].map((who) =>
          s.core.save(ana, { bundle: s.bundle, summary: `save: ${who}`, changes: [{ path: "memory/a.md", content: page("A", who), baseRevision: base }, create(`memory/${who}.md`, page(who, who))] }, ai),
        ),
      );
      const ok = results.filter((r) => r.status === "fulfilled");
      const refused = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      expect(ok).toHaveLength(1);
      expect(refused).toHaveLength(1);
      expect(refused[0]!.reason).toMatchObject({ name: "Refused", code: "stale" });
      const winner = (await s.core.read(ana, s.bundle, "memory/a.md")).content.includes("first") ? "first" : "second";
      const loser = winner === "first" ? "second" : "first";
      await refusedWith(s.core.read(ana, s.bundle, `memory/${loser}.md`), "not_found");
      expect((await s.core.read(ana, s.bundle, "memory/index.md")).content).not.toContain(`${loser}.md`);
      expect((await s.core.changes(ana)).changes).toHaveLength(2);
    });

    it("saves racing on different pages both land, one after the other, and the index has both", async () => {
      const s = await setup(make);
      await Promise.all(["x", "y", "z"].map((n) => s.core.save(ana, { bundle: s.bundle, summary: `save: ${n}`, changes: [create(`memory/${n}.md`, page(n.toUpperCase(), n))] }, ai)));
      const index = (await s.core.read(ana, s.bundle, "memory/index.md")).content;
      for (const n of ["x", "y", "z"]) expect(index).toContain(`(${n}.md)`);
      expect((await s.core.read(ana, s.bundle, "memory/log.md")).content.match(/\*\*save\*\*/g)).toHaveLength(3);
    });

    it("a write killed part-way is refused as unavailable and leaves no partial state", async () => {
      const s = await setup(make);
      await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [create("memory/a.md", page("A", "a"))] }, ai);
      const before = await snapshot(s);
      s.killNextWrite();
      await refusedWith(
        s.core.save(ana, { bundle: s.bundle, summary: "save: killed", changes: [create("memory/k1.md", page("Killed one", "zebra")), create("memory/k2.md", page("Killed two", "zebra"))] }, ai),
        "unavailable",
      );
      expect(await snapshot(s)).toEqual(before);
      expect((await s.core.changes(ana)).changes).toHaveLength(1);
      expect(await s.core.search(ana, "zebra")).toEqual([]);
      // And the bundle still takes saves.
      await s.core.save(ana, { bundle: s.bundle, summary: "save: after", changes: [create("memory/k1.md", page("K1", "zebra"))] }, ai);
    });
  });

  describe(`gate A4, non-members and viewers: ${name}`, () => {
    it("a viewer reads and searches, but cannot save or undo", async () => {
      const s = await setup(make);
      const one = await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [create("memory/a.md", page("A", "secret plans"))] }, ai);
      expect((await s.core.read(bo, s.bundle, "memory/a.md")).content).toContain("secret plans");
      expect(await s.core.search(bo, "secret")).toHaveLength(1);
      await refusedWith(s.core.save(bo, { bundle: s.bundle, summary: "save: b", changes: [create("memory/b.md", page("B", "b"))] }, ai), "read_only");
      await refusedWith(s.core.undo(bo, s.bundle, one.changeId, ai), "read_only");
      expect((await s.core.changes(ana)).changes).toHaveLength(1);
    });

    it("a member without a role in the bundle, and a non-member, get nothing from it", async () => {
      const s = await setup(make);
      const one = await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [create("memory/a.md", page("A", "secret plans"))] }, ai);
      for (const who of [cy, dan]) {
        await refusedWith(s.core.read(who, s.bundle, "memory/a.md"), "no_access");
        await refusedWith(s.core.save(who, { bundle: s.bundle, summary: "save: b", changes: [create("memory/b.md", page("B", "b"))] }, ai), "no_access");
        await refusedWith(s.core.undo(who, s.bundle, one.changeId, ai), "no_access");
        await refusedWith(s.core.search(who, "secret", [s.bundle]), "no_access");
        await refusedWith(s.core.changes(who, { bundles: [s.bundle] }), "no_access");
      }
      // Unasked, search and changes cover only bundles they can read.
      expect(await s.core.search(cy, "secret")).toEqual([]);
      expect((await s.core.changes(cy)).changes).toEqual([]);
      // A non-member is refused outright, and gets no personal bundle (it would make them a member).
      await refusedWith(s.core.listBundles(dan), "not_a_member");
      await refusedWith(s.core.search(dan, "secret"), "not_a_member");
      expect((await s.core.listBundles(cy)).map((b) => b.personal)).toEqual([true]);
      // Unknown bundles get the same refusal as forbidden ones: existence is not revealed.
      await refusedWith(s.core.read(ana, `${s.bundle}x`, "memory/a.md"), "no_access");
    });

    it("search never returns pages from bundles the caller cannot read", async () => {
      const s = await setup(make);
      await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [create("memory/a.md", page("Leadership pricing", "pricing"))] }, ai);
      await s.core.save(ana, { bundle: s.other, summary: "save: b", changes: [create("memory/b.md", page("Board pricing", "pricing"))] }, ai);
      expect((await s.core.search(ana, "pricing")).map((h) => h.bundle).sort()).toEqual([s.bundle, s.other].sort());
      expect((await s.core.search(bo, "pricing")).map((h) => h.bundle)).toEqual([s.bundle]);
      await refusedWith(s.core.search(bo, "pricing", [s.other]), "no_access");
    });
  });

  describe(`listing bundles: ${name}`, () => {
    it("lists the bundles you can read with your role, and creates your personal bundle once", async () => {
      const s = await setup(make);
      const first = await s.core.listBundles(ana);
      const again = await s.core.listBundles(ana);
      expect(again).toEqual(first);
      expect(first.map((b) => [b.name, b.role]).sort()).toEqual([
        ["Board", "admin"],
        ["Leadership", "contributor"],
        ["Personal (ana@example.com)", "admin"],
      ]);
      expect((await s.core.listBundles(bo)).filter((b) => !b.personal).map((b) => [b.name, b.role])).toEqual([["Leadership", "viewer"]]);
    });
  });
}
