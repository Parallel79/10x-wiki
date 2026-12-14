/**
 * RS13 and the D123 gate: indexing and searching a 5 MB source in real
 * Durable Object SQLite (FTS5) in workerd, and the catch-up on a bundle of
 * many sources. Run with
 * `npm run measure:a2 -w @10x-wiki/worker -- src/raw-search.measure.ts --silent=false --reporter=verbose`.
 * Like A2 and H1, it runs against the local Artifacts simulator and real
 * Durable Object SQLite, not the live service. Times are wall-clock here.
 *
 * The gate (D123): one 5 MB source indexed in under 2 s, or the cap drops
 * to the first 1 MB.
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { MemoryAudit, MemoryPermissions } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { createCore, PER_SOURCE, SOURCE_FORMAT, type Principal } from "@10x-wiki/core";
// Not exported by core: the exact function core uses to prepare a source.
import { sourceText } from "../../../packages/core/src/sources";
import type { Identity } from "@10x-wiki/interfaces";
import { INSTALL } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const ana: Principal = { type: "person", id: "ana@example.com", email: "ana@example.com" };
const ctx = { principal: ana, credential: null };
const identity = { storageCredential: async () => null } as unknown as Identity;
const MB = 1024 * 1024;

let seed = 11;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const WORDS = "the a of and to in we our price plan board team meeting decided agreed customer revenue quarter hire budget launch risk owner date policy travel seat annual discount contract renewal pilot".split(" ");
/** A transcript: speaker lines of 10 to 40 words, a blank line between turns. */
const transcript = (bytes: number) => {
  const out: string[] = [];
  let n = 0;
  while (n < bytes) {
    const line = `Speaker ${Math.floor(rand() * 5)}: ${Array.from({ length: 10 + Math.floor(rand() * 30) }, () => WORDS[Math.floor(rand() * WORDS.length)]).join(" ")}.\n\n`;
    out.push(line);
    n += line.length;
  }
  return out.join("").slice(0, bytes);
};
const fill = (unit: string) => unit.repeat(Math.floor((5 * MB - 1) / unit.length)) + "x";
const time = async <T>(fn: () => Promise<T> | T): Promise<[T, number]> => {
  const start = performance.now();
  const value = await fn();
  return [value, Math.round(performance.now() - start)];
};

describe("raw/ search measurements (D123 gate, RS13)", () => {
  const cases: [string, string][] = [
    ["5 MB transcript", transcript(5 * MB)],
    ["5 MB, no line breaks", fill("budget plan ")],
    ["5 MB of '[' (ST1)", fill("[")],
    ["5 MB of zero-width spaces", fill("​")],
    ["5 MB of '#\\n'", fill("#\n")],
  ];

  it.each(cases)("%s: prepare, index and search in one Durable Object", async (label, content) => {
    const search = durableSearch(e.SEARCH);
    const bundle = `measure:${label.replace(/\W+/g, "-")}-${Date.now()}`;
    await search.sources!.index({ bundle, upserts: [], deletes: [], replace: true, format: SOURCE_FORMAT });
    const [text, prepare] = await time(() => sourceText("raw/big.md", content));
    const [, index] = await time(() => search.sources!.index({ bundle, upserts: [{ path: "raw/big.md", revision: "r1", ...text }], deletes: [] }));
    const [hits, query] = await time(() => search.sources!.query(ctx, "budget plan", [bundle], 20, PER_SOURCE));
    const [, again] = await time(() => search.sources!.index({ bundle, upserts: [{ path: "raw/big.md", revision: "r2", ...text }], deletes: [] }));
    const [, drop] = await time(() => search.sources!.index({ bundle, upserts: [], deletes: ["raw/big.md"] }));
    console.log(`${label}: ${text.passages.length} passages, truncated ${text.truncated}; prepare ${prepare} ms, index ${index} ms, query ${query} ms (${hits.length} hits), replace ${again} ms, delete ${drop} ms`);
    expect(prepare + index).toBeLessThan(2000); // the D123 gate
    expect(await search.sources!.files(bundle)).toEqual([]);
  });

  it("the catch-up on a bundle of 100 sources of 20 KB, filed before the source index existed", async () => {
    const storage = new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES });
    const search = durableSearch(e.SEARCH);
    const permissions = new MemoryPermissions();
    const core = createCore({ version: "m", identity, storage, permissions, audit: new MemoryAudit(), search, coordination: durableCoordination(e.LOCKS) });
    await permissions.setRole(ctx, INSTALL, ana.email, "admin");
    const bundle = (await storage.createBundle(ctx, { name: `Measure ${Date.now()}`, description: "", audience: "" })).id;
    await permissions.setRole(ctx, bundle, ana.email, "admin");
    const page = `---\ntype: reference\ntitle: "Calls"\ndescription: "Calls."\nsources:\n  - raw/call-000.md\n---\n\nCalls.\n`;
    // A save holds at most 100 files: two syncs of 50.
    const batch = (from: number, last: string | null) => [...Array.from({ length: 50 }, (_, i) => ({ path: `raw/call-${String(from + i).padStart(3, "0")}.md`, content: transcript(20 * 1024) })), { path: "memory/calls.md", content: page, ...(last ? { baseRevision: last } : {}) }];
    const [, filed] = await time(async () => {
      const one = await core.save(ana, { bundle, summary: "sync: calls 1", changes: batch(0, null) }, { trigger: "ai" });
      await core.save(ana, { bundle, summary: "sync: calls 2", changes: batch(50, one.revisions["memory/calls.md"]!) }, { trigger: "ai" });
    });
    await search.sources!.index({ bundle, upserts: [], deletes: [], replace: true }); // as before this feature: no format
    // Each search catches up at most 8 MB or 10 s; count the searches until nothing waits.
    const rounds: string[] = [];
    let last = await core.searchSources(ana, "budget plan", [bundle]);
    for (let i = 0; i < 20; i++) {
      const [r, ms] = await time(() => core.searchSources(ana, "budget plan", [bundle]));
      rounds.push(`${ms} ms (waiting ${r.waiting[0]?.sources ?? 0})`);
      last = r;
      if (r.waiting.length === 0) break;
    }
    const [warm, ms] = await time(() => core.searchSources(ana, "budget plan", [bundle]));
    console.log(`100 x 20 KB: filed in ${filed} ms; searches while catching up: ${rounds.join(", ")}; then ${ms} ms, ${warm.results.length} results`);
    expect(last.waiting).toEqual([]);
    expect(warm.results.length).toBeGreaterThan(0);
  });
});
