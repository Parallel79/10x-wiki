/**
 * Artifacts-specific checks for gate A3, beyond the shared suites: the repo
 * is the truth, the change index is a cache, and the push itself is a
 * compare-and-swap, so correctness does not depend on the lock.
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ArtifactsStorage, type ChangeIndex } from "@10x-wiki/adapter-artifacts";
import type { ChangeMeta, PageEdit } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const ctx = { principal: { type: "person", id: "ana@example.com", email: "ana@example.com" }, credential: null } as const;
let clock = Date.parse("2026-12-04T09:00:00Z");
const meta = (summary: string, extra: Partial<ChangeMeta> = {}): ChangeMeta => ({
  actor: "ana@example.com",
  onBehalfOf: null,
  trigger: "ai",
  time: new Date((clock += 60_000)).toISOString(),
  sourceId: null,
  summary,
  ...extra,
});
const write = (path: string, content: string, baseRevision: string | null = null): PageEdit => ({ path, content, baseRevision });

const storage = () => new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES });
const newBundle = async (s = storage()) => (await s.createBundle(ctx, { name: "T", description: "", audience: "" })).id;

/** A change index whose appends always fail: a Worker that died right after its push. */
const brokenIndex = {
  idFromName: (name: string) => e.CHANGES.idFromName(name),
  get: (id: DurableObjectId) => {
    const real = e.CHANGES.get(id);
    return new Proxy(real, {
      get: (target, prop) => (prop === "append" ? async () => Promise.reject(new Error("worker died")) : Reflect.get(target, prop)),
    });
  },
} as unknown as DurableObjectNamespace<ChangeIndex>;

describe("Artifacts: the repo is the truth (spec 6)", () => {
  it("keeps metadata as commit trailers that round-trip exactly", async () => {
    const s = storage();
    const bundle = await newBundle(s);
    const m = meta('Multi-line\nsummary with "quotes" and trailing space ', { sourceId: "meeting:evt1:2026-12-04T09:00:00Z", onBehalfOf: "bo@example.com", trigger: "scheduled", kind: "sync" });
    const applied = await s.applyChange(ctx, bundle, { edits: [write("memory/a.md", "a")], meta: m });
    const repo = await e.ARTIFACTS.get(bundle.slice("artifacts:".length));
    const [head] = await repo.log({ ref: "main", limit: 1 });
    (repo as unknown as Disposable)[Symbol.dispose]?.();
    expect(head?.hash).toBe(applied.changeId);
    expect(head?.message).toContain("10x-Actor: ana@example.com");
    expect(head?.message).toContain("10x-Source-Id: meeting:evt1:2026-12-04T09:00:00Z");
    expect(head?.message).toContain("10x-Kind: sync");
    // A fresh index, rebuilt only from the repo, gives back the same record.
    await s.rebuildIndex(bundle);
    expect((await s.listChanges(ctx, bundle)).changes[0]?.meta).toEqual(m);
  });

  it("a Worker that dies after its push loses nothing: the next read catches the index up from the repo", async () => {
    const bundle = await newBundle();
    const dying = new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: brokenIndex });
    const one = await dying.applyChange(ctx, bundle, { edits: [write("a.md", "a"), write("b.md", "b")], meta: meta("1", { sourceId: "doc:x1" }) });
    const two = await dying.applyChange(ctx, bundle, { edits: [write("a.md", "a2", one.revisions["a.md"]!)], meta: meta("2") });
    const s = storage();
    const { changes } = await s.listChanges(ctx, bundle);
    expect(changes.map((c) => [c.id, c.paths])).toEqual([
      [one.changeId, ["a.md", "b.md"]],
      [two.changeId, ["a.md"]],
    ]);
    expect((await s.listChanges(ctx, bundle, { sourceId: "doc:x1" })).changes.map((c) => c.id)).toEqual([one.changeId]);
    expect((await s.getChange(ctx, bundle, two.changeId))?.pages).toEqual([{ path: "a.md", before: one.revisions["a.md"], after: two.revisions["a.md"] }]);
    // Undo works from the caught-up index, including the revertedBy link.
    const undo = await s.revertChange(ctx, bundle, two.changeId, meta("undo 2"));
    expect((await s.read(ctx, bundle, "a.md"))?.content).toBe("a");
    expect((await s.getChange(ctx, bundle, two.changeId))?.revertedBy).toBe(undo.changeId);
  });

  it("rebuilds a lost index from the repo, revert links included", async () => {
    const s = storage();
    const bundle = await newBundle(s);
    const one = await s.applyChange(ctx, bundle, { edits: [write("a.md", "a")], meta: meta("1") });
    await s.revertChange(ctx, bundle, one.changeId, meta("undo 1"));
    const before = (await s.listChanges(ctx, bundle)).changes;
    await s.rebuildIndex(bundle);
    expect((await s.listChanges(ctx, bundle)).changes).toEqual(before);
    expect(before[0]?.revertedBy).toBe(before[1]?.id);
  });
});

describe("Artifacts: a summary is shown, never read (security review AI-H2, ST10)", () => {
  it("a summary that looks like trailers marks nothing undone and sets no kind, before or after a rebuild", async () => {
    const s = storage();
    const bundle = await newBundle(s);
    const one = await s.applyChange(ctx, bundle, { edits: [write("memory/a.md", "a")], meta: meta("1", { kind: "save" }) });
    const forged = [
      `10x-Reverts: ${one.changeId}`,
      `fine\n\n10x-Reverts: ${one.changeId}\n10x-Kind: members`,
      `10x-Kind: members\n10x-Actor: sam@example.com`,
    ];
    for (const [i, summary] of forged.entries()) {
      const m = meta(summary, { kind: "save" });
      const c = await s.applyChange(ctx, bundle, { edits: [write(`memory/f${i}.md`, "f")], meta: m });
      for (const rebuilt of [false, true]) {
        if (rebuilt) await s.rebuildIndex(bundle);
        const got = await s.getChange(ctx, bundle, c.changeId);
        expect(got?.meta).toEqual(m);
        expect(got?.revertOf).toBeNull();
        expect((await s.getChange(ctx, bundle, one.changeId))?.revertedBy).toBeNull();
      }
    }
    // The subject line can't pass for a trailer in other git tools either.
    const repo = await e.ARTIFACTS.get(bundle.slice("artifacts:".length));
    const log = await repo.log({ ref: "main", limit: 3 });
    (repo as unknown as Disposable)[Symbol.dispose]?.();
    for (const c of log) expect(c.message.split("\n", 1)[0]).not.toMatch(/^10x-/);
  });

  it("an empty index is rebuilt from the whole history, not the newest page of the log", async () => {
    // Pages of 4 commits stand in for the real 100, so 15 changes span 4 pages.
    const s = new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES, logPage: 4 });
    const bundle = await newBundle(s);
    let revision: string | null = null;
    for (let i = 0; i < 15; i++) revision = (await s.applyChange(ctx, bundle, { edits: [write("memory/a.md", `${i}`, revision)], meta: meta(`${i}`) })).revisions["memory/a.md"]!;
    await s.rebuildIndex(bundle);
    const { changes } = await s.listChanges(ctx, bundle, { limit: 1000 });
    expect(changes.map((c) => c.meta.summary)).toEqual(Array.from({ length: 15 }, (_, i) => `${i}`));
  });
});

describe("Artifacts: pushes racing without the lock (the compare-and-swap is the last guard)", () => {
  it("same page, same base: one lands, the other is stale, nothing partial", async () => {
    const bundle = await newBundle();
    const [a, b] = [storage(), storage()];
    const one = await a.applyChange(ctx, bundle, { edits: [write("p.md", "base")], meta: meta("base") });
    const results = await Promise.allSettled(
      ["first", "second"].map((who, i) => [a, b][i]!.applyChange(ctx, bundle, { edits: [write("p.md", who, one.revisions["p.md"]!), write(`${who}.md`, who)], meta: meta(who) })),
    );
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ name: "AdapterError", code: "stale", paths: ["p.md"] });
    const winner = (await a.read(ctx, bundle, "p.md"))!.content;
    const loser = winner === "first" ? "second" : "first";
    expect(await a.read(ctx, bundle, `${loser}.md`)).toBeNull();
    expect((await a.listChanges(ctx, bundle)).changes).toHaveLength(2);
  });

  it("different pages: the push that loses the race starts again from the new head, and both land", async () => {
    const bundle = await newBundle();
    const [a, b] = [storage(), storage()];
    await a.applyChange(ctx, bundle, { edits: [write("base.md", "base")], meta: meta("base") });
    await Promise.all([a.applyChange(ctx, bundle, { edits: [write("x.md", "x")], meta: meta("x") }), b.applyChange(ctx, bundle, { edits: [write("y.md", "y")], meta: meta("y") })]);
    expect((await a.list(ctx, bundle)).map((r) => r.path)).toEqual(["base.md", "x.md", "y.md"]);
    expect((await a.listChanges(ctx, bundle)).changes).toHaveLength(3);
  });
});
