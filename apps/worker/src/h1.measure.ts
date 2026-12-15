/**
 * HT7: the health-check report on a bundle of 5,000 pages (D103).
 * Run with `npm run measure:a2 -w @10x-wiki/worker -- src/h1.measure.ts`.
 * Like A2, it runs against the local Artifacts simulator (real git in
 * workerd) and real Durable Object SQLite, not the live service.
 *
 * Measured: on 5,000 pages, a report from the notes, as every report after
 * the first is; on 500 pages, the first report after a format change, which
 * rebuilds the index and notes from storage once (the simulator reads a page
 * in about 0.4 s, so 5,000 would take over half an hour). Add --silent=false
 * --reporter=verbose to see the numbers. Times are wall-clock here.
 */
import { env } from "cloudflare:test";
import { afterAll, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryPermissions } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage, type ArtifactsUsage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { createCore, isPage, SEARCH_FORMAT, titleOf, type Principal } from "@10x-wiki/core";
// Not exported by core: the exact functions core uses at save time.
import { noteFor } from "../../../packages/core/src/notes";
import { searchText } from "../../../packages/core/src/pages";
import type { Identity, PageEdit } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const ana: Principal = { type: "person", id: "ana@example.com", email: "ana@example.com" };
const ctx = { principal: ana, credential: null };
const identity = { storageCredential: async () => null } as unknown as Identity;

// mulberry32: integer arithmetic, so it does not lose precision and repeat after ~10,000 draws.
let seed = 7;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const WORDS = "the a of and to in we our price plan board team meeting decided agreed customer revenue quarter hire budget launch risk owner date policy travel seat annual discount contract renewal pilot".split(" ");
const prose = (bytes: number) => {
  let s = "";
  while (s.length < bytes) s += `${WORDS[Math.floor(rand() * WORDS.length)]}${rand() < 0.08 ? ".\n" : " "}`;
  return s;
};

const PAGES = 5000;
const RAW = 600;
const FOLDERS = 40;
const pathOf = (i: number) => `memory/folder-${i % FOLDERS}/page-${i}.md`;
/** A realistic page: frontmatter, 3 KB of text, five [[wikilinks]] and two ordinary links (a few broken), a source. */
function page(i: number): string {
  const links = Array.from({ length: 5 }, () => `[[page-${Math.floor(rand() * PAGES * 1.01)}]]`).join(", ");
  const md = Array.from({ length: 2 }, () => {
    const j = Math.floor(rand() * PAGES);
    return `[Page ${j}](../folder-${j % FOLDERS}/page-${j}.md)`;
  }).join(" and ");
  return `---\ntype: reference\ntitle: "Page ${i}"\ndescription: "What we know about page ${i}."\nsources:\n  - raw/2026/transcript-${i % RAW}.md\norigin: sync\ngenerated: { by: "/sync", at: "2026-06-01" }\n---\n\n# Page ${i}\n\n${prose(1500)}\n\nSee ${links}; also ${md}.\n\n${prose(1500)}\n`;
}

const delta = (a: ArtifactsUsage, b: ArtifactsUsage) => ({ bindingReads: b.reads - a.reads, operations: b.operations - a.operations });
const created: string[] = [];
const report: Record<string, unknown> = {};

afterAll(async () => {
  console.log(`\nHT7 measurement\n${JSON.stringify(report, null, 2)}`);
  for (const bundle of created) await e.ARTIFACTS.delete(bundle.slice("artifacts:".length)).catch(() => false);
});

const log = (what: string, since: number) => console.log(`[HT7] ${what}: ${Date.now() - since} ms`);

async function setup(pages: number, raw: number) {
  const storage = new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES });
  const permissions = new MemoryPermissions();
  const search = durableSearch(e.SEARCH);
  const core = createCore({ version: "h1", identity, permissions, storage, search, coordination: durableCoordination(e.LOCKS), audit: new MemoryAudit(), now: () => new Date("2026-12-09T09:00:00Z") });
  const bundle = (await storage.createBundle(ctx, { name: `HT7 bundle ${pages}`, description: "", audience: "" })).id;
  created.push(bundle);
  await permissions.setRole(ctx, bundle, ana.email, "contributor");
  const edits: PageEdit[] = [];
  for (let i = 0; i < pages; i++) edits.push({ path: pathOf(i), content: page(i), baseRevision: null });
  for (let i = 0; i < raw; i++) edits.push({ path: `raw/2026/transcript-${i}.md`, content: prose(20_000), baseRevision: null });
  const t = Date.now();
  await storage.applyChange(ctx, bundle, { edits, meta: { actor: ana.id, onBehalfOf: null, trigger: "web", time: "2026-06-01T09:00:00Z", sourceId: null, summary: "import" } });
  log(`import of ${pages} pages and ${raw} sources`, t);
  return { storage, search, core, bundle, edits, contentMB: +(edits.reduce((n, x) => n + ("content" in x ? x.content.length : 0), 0) / 1024 / 1024).toFixed(1) };
}

describe("HT7: health_check on 5,000 pages", () => {
  it("every later report: from the notes, within 5 seconds", async () => {
    const s = await setup(PAGES, RAW);
    // The notes exactly as core writes them at save time, put straight into the index, so this
    // measures the report and not a 5,000-page rebuild on the local git simulator (measured below).
    let t = Date.now();
    const files = s.edits.flatMap((x) => ("content" in x ? [{ path: x.path, content: x.content }] : []));
    await s.search.index({
      bundle: s.bundle,
      changeId: null,
      replace: true,
      format: SEARCH_FORMAT,
      upserts: files.filter((f) => isPage(f.path)).map((f) => ({ path: f.path, title: titleOf(f.path, f.content).title, content: searchText(f.content) })),
      deletes: [],
      notes: files.map((f) => ({ path: f.path, note: noteFor(f.path, f.content, "2026-06-01T09:00:00Z")! })),
    });
    log("index and notes written", t);

    const u = { ...s.storage.usage };
    t = Date.now();
    const notes = await s.search.notes(ctx, s.bundle);
    const notesRead = { ms: Date.now() - t, notes: notes!.length, kb: Math.round(notes!.reduce((n, x) => n + x.note.length + x.path.length, 0) / 1024) };
    const warm: number[] = [];
    let r = await s.core.healthCheck(ana, s.bundle);
    for (let k = 0; k < 3; k++) {
      t = Date.now();
      r = await s.core.healthCheck(ana, s.bundle);
      warm.push(Date.now() - t);
    }
    Object.assign(report, {
      bundle: `${PAGES} pages, ${RAW} transcripts (${s.contentMB} MB)`,
      notesRead,
      reportMs: warm,
      reportStorage: delta(u, s.storage.usage),
      counts: r.counts,
      findingsShown: r.findings.length,
      more: r.more,
    });
    expect(Math.max(...warm)).toBeLessThan(5000);
    expect(delta(u, s.storage.usage).bindingReads).toBeLessThan(20); // notes, not pages
  });

  it("the first report after a format change rebuilds from storage once: measured on 500 pages", async () => {
    const s = await setup(500, 60);
    const u = { ...s.storage.usage };
    let t = Date.now();
    const cold = await s.core.healthCheck(ana, s.bundle);
    const coldCost = { ms: Date.now() - t, ...delta(u, s.storage.usage) };
    t = Date.now();
    const warm = await s.core.healthCheck(ana, s.bundle);
    Object.assign(report, { rebuild500: { ...coldCost, laterReportMs: Date.now() - t } });
    expect(warm).toEqual(cold);
  });
});
