/**
 * The sync API (Obsidian plugin spec S-1, S-3, S-5, S-6, S-7; D90, D91):
 * every endpoint and refusal, through the sync surface and core, on the
 * in-memory adapters and on the Cloudflare ones (Artifacts on its local
 * simulator, Durable Objects on SQLite). Same tests, both pass.
 *
 * Sign-in with a device token, the rate limit and /mcp are in
 * sync-worker.test.ts, through the whole Worker.
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { createCore, SYNC_LIMITS, type Core, type Principal } from "@10x-wiki/core";
import { handleSync, MAX_SYNC_BODY } from "@10x-wiki/surface-sync";
import type { Identity, Storage } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const ana = person("ana"); // contributor
const bo = person("bo"); // viewer
const cy = person("cy"); // install member, no role in the bundle
const DEVICE = "Obsidian on Ana's MacBook";

const identity: Identity = {
  provider: "test",
  signInUrl: () => "",
  completeSignIn: async () => ana,
  principal: () => null,
  revoke: async () => 0,
  storageCredential: async () => null,
};

type Adapters = () => { storage: Storage; search: ReturnType<typeof durableSearch>; coordination: ReturnType<typeof durableCoordination> };
const adapters: [string, Adapters][] = [
  ["memory", () => ({ storage: new MemoryStorage(), search: new MemorySearch(), coordination: new MemoryCoordination() })],
  [
    "artifacts + durable objects",
    () => ({ storage: new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES }), search: durableSearch(e.SEARCH), coordination: durableCoordination(e.LOCKS) }),
  ],
];

interface Setup {
  core: Core;
  storage: Storage;
  bundle: string;
  /** A bundle only ana can read. */
  other: string;
  /** Calls the sync API as `who`, from the device. */
  api(who: Principal, method: string, path: string, body?: unknown, init?: RequestInit): Promise<Response>;
  /** As api, the answer's JSON. */
  get<T = Record<string, unknown>>(who: Principal, path: string): Promise<{ status: number; body: T }>;
  post<T = Record<string, unknown>>(who: Principal, path: string, body: unknown): Promise<{ status: number; body: T }>;
}

let clock = Date.parse("2026-12-08T09:00:00Z");

async function setup(make: Adapters): Promise<Setup> {
  const { storage, search, coordination } = make();
  const permissions = new MemoryPermissions();
  // Each call moves the clock on a second, as real saves would.
  const core = createCore({ version: "t", identity, permissions, storage, search, coordination, audit: new MemoryAudit(), now: () => new Date((clock += 1000)) });
  const ctx = { principal: ana, credential: null };
  const bundle = (await storage.createBundle(ctx, { name: "Notes", description: "Our notes", audience: "Team" })).id;
  const other = (await storage.createBundle(ctx, { name: "Board", description: "Board only", audience: "Board" })).id;
  await permissions.setRole(ctx, bundle, ana.email, "contributor");
  await permissions.setRole(ctx, bundle, bo.email, "viewer");
  await permissions.setRole(ctx, other, ana.email, "admin");
  await permissions.setRole(ctx, "install", cy.email, "member");
  const api = (who: Principal, method: string, path: string, body?: unknown, init: RequestInit = {}) =>
    handleSync(
      new Request(`https://wiki.test/api/sync${path}`, {
        method,
        ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
        ...init,
      }),
      { core, principal: who, device: DEVICE },
    );
  const answer = async <T,>(res: Response) => {
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    return { status: res.status, body: (await res.json()) as T };
  };
  return {
    core,
    storage,
    bundle,
    other,
    api,
    get: (who, path) => api(who, "GET", path).then(answer),
    post: (who, path, body) => api(who, "POST", path, body).then(answer),
  };
}

const v = (bundle: string) => `/${encodeURIComponent(bundle)}`;
type Feed = { cursor: string; full: boolean; notes: { path: string; revision: string | null }[] };
type Saved = { change_id: string; revisions: Record<string, string | null>; search_updated: boolean };
type Read = { notes: { path: string; content: string; revision: string }[]; missing: string[]; later: string[] };
type Refusal = { error: string; message: string; paths: string[] };

/** Notes as Obsidian keeps them: no frontmatter, other properties, CRLF, a BOM, spaces and Unicode in paths. */
const NOTES: Record<string, string> = {
  "Inbox.md": "Just a thought, no frontmatter.",
  "Meeting notes/2026-12-08 Kick-off.md": "---\r\ntags: [meeting, \"q4\"]\r\naliases:\r\n  - Kick-off\r\ncreated: 2026-12-08T09:30\r\n---\r\n# Kick-off\r\nSee [[Plan|the plan]] and ![[diagram.png]].\r\n> [!note] Owner\r\n> Ana\r\n",
  "Équipe/Réunion du lundi.md": "﻿---\ntitle: Réunion\nstatus: draft # a comment\n---\nBonjour 👋\n",
  "日本語/メモ.md": "# メモ\n\n本文。",
  "Ideas 💡.md": "",
};

describe.each(adapters)("sync API on %s", (_, make) => {
  it("says who the device is signed in as (GET /me)", async () => {
    const s = await setup(make);
    expect(await s.get(ana, "/me")).toEqual({ status: 200, body: { email: "ana@example.com", device: DEVICE } });
    expect((await s.api(ana, "POST", "/me", {})).status).toBe(405);
  });

  it("lists the vaults the person can sync, with their role, and nothing else (GET /vaults)", async () => {
    const s = await setup(make);
    const { status, body } = await s.get<{ vaults: { id: string; name: string; role: string; personal: boolean; description: string }[] }>(ana, "/vaults");
    expect(status).toBe(200);
    expect(body.vaults.map((x) => [x.name, x.role, x.personal])).toEqual([
      ["Notes", "contributor", false],
      ["Board", "admin", false],
      ["Personal (ana@example.com)", "admin", true],
    ]);
    // Everyone has a personal vault of their own.
    expect((await s.get<typeof body>(bo, "/vaults")).body.vaults.map((x) => [x.name, x.role])).toEqual([["Notes", "viewer"], ["Personal (bo@example.com)", "admin"]]);
    expect((await s.get<typeof body>(cy, "/vaults")).body.vaults.map((x) => x.name)).toEqual(["Personal (cy@example.com)"]);
    const stranger = await s.get<Refusal>(person("dan"), "/vaults");
    expect(stranger).toMatchObject({ status: 403, body: { error: "not_a_member" } });
  });

  it("saves plain Obsidian notes, with spaces and Unicode in their paths, and reads them back byte for byte", async () => {
    const s = await setup(make);
    const saved = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: Object.entries(NOTES).map(([path, content]) => ({ path, content, base_revision: null })) });
    expect(saved.status).toBe(200);
    expect(Object.keys(saved.body.revisions).sort()).toEqual(Object.keys(NOTES).sort()); // note paths, no generated pages (S-6)
    const read = await s.post<Read>(ana, `${v(s.bundle)}/read`, { paths: Object.keys(NOTES) });
    expect(read.status).toBe(200);
    expect(read.body.missing).toEqual([]);
    expect(read.body.later).toEqual([]);
    for (const n of read.body.notes) {
      expect(n.content, n.path).toBe(NOTES[n.path]);
      expect(n.revision).toBe(saved.body.revisions[n.path]);
    }
    // In core's words the notes are pages under memory/, the same ones the AI reads.
    expect((await s.core.read(ana, s.bundle, "memory/Équipe/Réunion du lundi.md")).content).toBe(NOTES["Équipe/Réunion du lundi.md"]);
  });

  it("records the change as Obsidian's, with the device, and a summary naming the notes (S-5)", async () => {
    const s = await setup(make);
    await s.post(ana, `${v(s.bundle)}/save`, { changes: [{ path: "Inbox.md", content: "x", base_revision: null }] });
    const [change] = (await s.core.changes(ana, { bundles: [s.bundle], since: "2000-01-01" })).changes;
    expect(change!.meta).toMatchObject({ actor: ana.id, trigger: "obsidian", device: DEVICE, kind: "save", summary: "Synced from Obsidian: Inbox" });
    await s.post(ana, `${v(s.bundle)}/save`, { changes: [{ path: "Two.md", content: "x", base_revision: null }], summary: "Morning notes" });
    expect((await s.core.changes(ana, { bundles: [s.bundle], since: "2000-01-01" })).changes[0]!.meta.summary).toBe("Morning notes");
    expect((await s.core.read(ana, s.bundle, "memory/log.md")).content).toContain("- **save** Morning notes: 1 page created (ana)");
  });

  it("feeds every note first, then only what changed, with deletes as null, and never the generated pages (S-1, S-6)", async () => {
    const s = await setup(make);
    const first = await s.get<Feed>(ana, `${v(s.bundle)}/changes`);
    expect(first).toMatchObject({ status: 200, body: { full: true, notes: [] } });
    const a = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", content: "a", base_revision: null }, { path: "Sub/B.md", content: "b", base_revision: null }] });
    const all = await s.get<Feed>(ana, `${v(s.bundle)}/changes`);
    expect(all.body.full).toBe(true);
    expect(all.body.notes).toEqual([
      { path: "A.md", revision: a.body.revisions["A.md"] },
      { path: "Sub/B.md", revision: a.body.revisions["Sub/B.md"] },
    ]);
    // Since the first cursor: both notes, as changed; the index and log are never listed.
    const since = await s.get<Feed>(ana, `${v(s.bundle)}/changes?since=${encodeURIComponent(first.body.cursor)}`);
    expect(since.body).toMatchObject({ full: false });
    expect(since.body.notes.map((n) => n.path)).toEqual(["A.md", "Sub/B.md"]);
    // An AI deletes a note and edits another: the feed says so.
    await s.core.save(ana, { bundle: s.bundle, summary: "save: tidy", changes: [{ path: "memory/A.md", delete: true, baseRevision: a.body.revisions["A.md"]! }, { path: "memory/Sub/B.md", content: "b2", baseRevision: a.body.revisions["Sub/B.md"]! }] }, { trigger: "ai" });
    const after = await s.get<Feed>(ana, `${v(s.bundle)}/changes?since=${encodeURIComponent(all.body.cursor)}`);
    const b2 = (await s.core.read(ana, s.bundle, "memory/Sub/B.md")).revision;
    expect(after.body).toEqual({ cursor: expect.any(String), full: false, notes: [{ path: "A.md", revision: null }, { path: "Sub/B.md", revision: b2 }] });
    // Nothing new since: nothing listed, a new cursor.
    expect(after.body.notes.some((n) => n.path.endsWith("index.md") || n.path.endsWith("log.md"))).toBe(false);
  });

  it("refuses a cursor it didn't give, or one for another vault", async () => {
    const s = await setup(make);
    const theirs = (await s.get<Feed>(ana, `${v(s.other)}/changes`)).body.cursor;
    for (const bad of ["nonsense", "1.zz.zz", theirs, "x".repeat(600)]) {
      const r = await s.get<Refusal>(ana, `${v(s.bundle)}/changes?since=${encodeURIComponent(bad)}`);
      expect(r, bad).toMatchObject({ status: 400, body: { error: "bad_format" } });
    }
  });

  it("renames a note as one change, which one undo reverses (S-7)", async () => {
    const s = await setup(make);
    const made = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "Old name.md", content: "---\ntags: [x]\n---\nBody", base_revision: null }] });
    const before = (await s.core.changes(ana, { bundles: [s.bundle], since: "2000-01-01" })).changes.length;
    const moved = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "Folder/New name.md", from: "Old name.md", base_revision: made.body.revisions["Old name.md"] }] });
    expect(moved.status).toBe(200);
    expect(moved.body.revisions).toEqual({ "Old name.md": null, "Folder/New name.md": expect.any(String) });
    const history = (await s.core.changes(ana, { bundles: [s.bundle], since: "2000-01-01" })).changes;
    expect(history).toHaveLength(before + 1);
    expect(history[0]!.paths.filter((p) => !p.endsWith("index.md") && !p.endsWith("log.md"))).toEqual(["memory/Folder/New name.md", "memory/Old name.md"]);
    expect(history[0]!.meta.summary).toBe("Synced from Obsidian: Old name → New name");
    expect((await s.core.read(ana, s.bundle, "memory/Folder/New name.md")).content).toBe("---\ntags: [x]\n---\nBody");
    await s.core.undo(ana, s.bundle, moved.body.change_id, { trigger: "web" });
    expect((await s.core.read(ana, s.bundle, "memory/Old name.md")).content).toBe("---\ntags: [x]\n---\nBody");
    expect((await s.post<Read>(ana, `${v(s.bundle)}/read`, { paths: ["Folder/New name.md"] })).body.missing).toEqual(["Folder/New name.md"]);
  });

  it("renames with new content too, and refuses a rename of a note changed since it was synced", async () => {
    const s = await setup(make);
    const made = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", content: "a", base_revision: null }] });
    const rev = made.body.revisions["A.md"]!;
    await s.core.save(ana, { bundle: s.bundle, summary: "save: edit", changes: [{ path: "memory/A.md", content: "edited by AI", baseRevision: rev }] }, { trigger: "ai" });
    for (const change of [{ path: "B.md", from: "A.md", base_revision: rev }, { path: "B.md", from: "A.md", content: "mine", base_revision: rev }]) {
      const r = await s.post<Refusal>(ana, `${v(s.bundle)}/save`, { changes: [change] });
      expect(r).toMatchObject({ status: 409, body: { error: "stale" } });
      expect(r.body.paths).toContain("A.md");
    }
    const now = (await s.core.read(ana, s.bundle, "memory/A.md")).revision;
    const ok = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "B.md", from: "A.md", content: "mine, renamed", base_revision: now }] });
    expect(ok.status).toBe(200);
    expect((await s.core.read(ana, s.bundle, "memory/B.md")).content).toBe("mine, renamed");
    const gone = await s.post<Refusal>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "C.md", from: "Nowhere.md", base_revision: now }] });
    expect(gone).toMatchObject({ status: 404, body: { error: "not_found", paths: ["Nowhere.md"] } });
  });

  it("refuses a stale edit and a create over an existing note, all or nothing, with note paths (409)", async () => {
    const s = await setup(make);
    const made = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", content: "a", base_revision: null }] });
    await s.post(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", content: "a2", base_revision: made.body.revisions["A.md"] }] });
    const stale = await s.post<Refusal>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", content: "mine", base_revision: made.body.revisions["A.md"] }, { path: "New.md", content: "n", base_revision: null }] });
    expect(stale).toMatchObject({ status: 409, body: { error: "stale", paths: ["A.md"] } });
    const exists = await s.post<Refusal>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", content: "again", base_revision: null }] });
    expect(exists).toMatchObject({ status: 409, body: { error: "stale", paths: ["A.md"] } });
    expect((await s.post<Read>(ana, `${v(s.bundle)}/read`, { paths: ["New.md"] })).body.missing).toEqual(["New.md"]);
  });

  it("deletes a note with the revision it last synced", async () => {
    const s = await setup(make);
    const made = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", content: "a", base_revision: null }] });
    const del = await s.post<Saved>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", delete: true, base_revision: made.body.revisions["A.md"] }] });
    expect(del.body.revisions).toEqual({ "A.md": null });
    const noBase = await s.post<Refusal>(ana, `${v(s.bundle)}/save`, { changes: [{ path: "B.md", delete: true }] });
    expect(noBase).toMatchObject({ status: 400, body: { error: "bad_format" } });
  });

  it("refuses paths it doesn't sync: generated pages, outside the folder, not markdown, hidden, invisible characters (S-3)", async () => {
    const s = await setup(make);
    const cases: [string, RegExp][] = [
      ["index.md", /made by 10x Wiki after every change/],
      ["log.md", /made by 10x Wiki after every change/],
      ["../raw/x.md", /'\.\.'/],
      ["/abs.md", /can't start with \//],
      ["image.png", /Only markdown notes/],
      ["Notes.MD", /must end in \.md, in lower case/],
      [".obsidian/workspace.md", /hidden files/],
      ["a​b.md", /invisible characters/],
      ["café.md", /NFC/],
      ["tab\there.md", /control characters/],
      ["back\\slash.md", /backslashes/],
    ];
    for (const [path, why] of cases) {
      const r = await s.post<Refusal>(ana, `${v(s.bundle)}/save`, { changes: [{ path, content: "x", base_revision: null }] });
      expect(r.status, path).toBe(400);
      expect(r.body.error).toBe("bad_format");
      expect(r.body.message, path).toMatch(why);
      expect(r.body.paths).toEqual([path]);
      const read = await s.post<Refusal>(ana, `${v(s.bundle)}/read`, { paths: [path] });
      expect(read.status, path).toBe(400);
    }
    // index.md in a subfolder is an ordinary note.
    expect((await s.post(ana, `${v(s.bundle)}/save`, { changes: [{ path: "Sub/index.md", content: "x", base_revision: null }] })).status).toBe(200);
  });

  it("refuses content it can't keep byte for byte, or that hides things from people, and saves nothing", async () => {
    const s = await setup(make);
    const r = await s.post<Refusal>(ana, `${v(s.bundle)}/save`, {
      changes: [
        { path: "fine.md", content: "fine", base_revision: null },
        { path: "nul.md", content: "a\u0000b", base_revision: null },
        { path: "hidden.md", content: "zero​width", base_revision: null },
        { path: "image.md", content: "![x](https://evil.example/p.png)", base_revision: null },
        { path: "big.md", content: "x".repeat(257 * 1024), base_revision: null },
      ],
    });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("bad_format");
    expect(r.body.message).toContain("nul.md: holds a NUL character");
    expect(r.body.message).toContain("hidden.md: holds zero-width characters");
    expect(r.body.message).toContain("image.md: images must be files");
    expect(r.body.message).toContain("big.md: too large");
    expect(r.body.paths).toEqual(["fine.md", "nul.md", "hidden.md", "image.md", "big.md"]);
    expect((await s.post<Read>(ana, `${v(s.bundle)}/read`, { paths: ["fine.md"] })).body.missing).toEqual(["fine.md"]);
  });

  it("refuses a lone surrogate in a note's text (it would not come back the same)", async () => {
    const s = await setup(make);
    // JSON can carry a lone surrogate as \ud800; UTF-8 can't.
    const res = await s.api(ana, "POST", `${v(s.bundle)}/save`, '{"changes":[{"path":"a.md","content":"x\\ud800y","base_revision":null}]}');
    expect(res.status).toBe(400);
    expect(((await res.json()) as Refusal).message).toContain("lone surrogate");
  });

  it("lets a viewer read and follow the feed, never save (403 read_only)", async () => {
    const s = await setup(make);
    await s.post(ana, `${v(s.bundle)}/save`, { changes: [{ path: "A.md", content: "a", base_revision: null }] });
    expect((await s.get<Feed>(bo, `${v(s.bundle)}/changes`)).body.notes.map((n) => n.path)).toEqual(["A.md"]);
    expect((await s.post<Read>(bo, `${v(s.bundle)}/read`, { paths: ["A.md"] })).body.notes[0]!.content).toBe("a");
    const r = await s.post<Refusal>(bo, `${v(s.bundle)}/save`, { changes: [{ path: "B.md", content: "b", base_revision: null }] });
    expect(r).toMatchObject({ status: 403, body: { error: "read_only" } });
  });

  it("answers the same for a vault with no role and one that doesn't exist (403 no_access, A4)", async () => {
    const s = await setup(make);
    const answers = [];
    for (const vault of [s.other, `${s.storage.backend}:nope`, "install", "not-an-id"]) {
      for (const [method, path, body] of [["GET", "/changes", undefined], ["POST", "/read", { paths: ["A.md"] }], ["POST", "/save", { changes: [{ path: "A.md", content: "a", base_revision: null }] }]] as const) {
        const res = await s.api(cy, method, `${v(vault)}${path}`, body);
        answers.push([res.status, ((await res.json()) as Refusal).message]);
      }
    }
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    expect(answers[0]![0]).toBe(403);
  });

  it("reads in batches: missing notes listed, a cap on paths, and big answers split into later", async () => {
    const s = await setup(make);
    const big = "x".repeat(250 * 1024);
    const paths = Array.from({ length: 20 }, (_, i) => `n${String(i).padStart(2, "0")}.md`);
    // Two saves: one body may carry at most 4 MiB.
    for (const half of [paths.slice(0, 10), paths.slice(10)]) {
      expect((await s.post(ana, `${v(s.bundle)}/save`, { changes: half.map((path) => ({ path, content: big, base_revision: null })) })).status).toBe(200);
    }
    const r = await s.post<Read>(ana, `${v(s.bundle)}/read`, { paths: [...paths, "absent.md"] });
    expect(r.status).toBe(200);
    const sent = r.body.notes.reduce((n, x) => n + x.content.length, 0);
    // It stops at the first note past the cap.
    expect(sent).toBeLessThan(SYNC_LIMITS.readBytes + big.length);
    expect(r.body.notes.length + r.body.later.length + r.body.missing.length).toBe(21);
    expect(r.body.later.length).toBeGreaterThan(0);
    expect(r.body.missing.concat(r.body.later)).toContain("absent.md");
    const tooMany = await s.post<Refusal>(ana, `${v(s.bundle)}/read`, { paths: Array.from({ length: SYNC_LIMITS.readPaths + 1 }, (_, i) => `p${i}.md`) });
    expect(tooMany).toMatchObject({ status: 400, body: { error: "bad_format" } });
  });

  it("refuses a save of more notes than one change may hold", async () => {
    const s = await setup(make);
    const r = await s.post<Refusal>(ana, `${v(s.bundle)}/save`, { changes: Array.from({ length: SYNC_LIMITS.saveNotes + 1 }, (_, i) => ({ path: `p${i}.md`, content: "x", base_revision: null })) });
    expect(r).toMatchObject({ status: 400, body: { error: "bad_format" } });
    expect(r.body.message).toContain(`at most ${SYNC_LIMITS.saveNotes} notes`);
  });
});

describe("sync API requests", () => {
  const make = adapters[0]![1];

  it("refuses requests it can't read: wrong method, unknown address, not JSON, bad shape, too large", async () => {
    const s = await setup(make);
    const b = v(s.bundle);
    const status = async (res: Promise<Response>) => {
      const r = await res;
      expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8");
      const body = (await r.json()) as Refusal;
      return [r.status, body.error, r.headers.get("allow")];
    };
    expect(await status(s.api(ana, "POST", "/vaults", {}))).toEqual([405, "method_not_allowed", "GET"]);
    expect(await status(s.api(ana, "GET", `${b}/save`))).toEqual([405, "method_not_allowed", "POST"]);
    expect(await status(s.api(ana, "POST", `${b}/changes`, {}))).toEqual([405, "method_not_allowed", "GET"]);
    expect(await status(s.api(ana, "GET", `${b}/read`))).toEqual([405, "method_not_allowed", "POST"]);
    expect(await status(s.api(ana, "GET", ""))).toEqual([404, "not_found", null]);
    expect(await status(s.api(ana, "GET", `${b}/other`))).toEqual([404, "not_found", null]);
    expect(await status(s.api(ana, "GET", `${b}/changes/more`))).toEqual([404, "not_found", null]);
    expect(await status(s.api(ana, "POST", `${b}/read`, undefined, { body: "paths=a", headers: { "content-type": "application/x-www-form-urlencoded" } }))).toEqual([415, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/read`, "{not json"))).toEqual([400, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/read`, { paths: "A.md" }))).toEqual([400, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/read`, { paths: ["A.md"], extra: 1 }))).toEqual([400, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/save`, { changes: [{ path: "A.md", content: 1 }] }))).toEqual([400, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/save`, { changes: [] }))).toEqual([400, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/save`, { changes: [{ path: "A.md", content: "a", delete: true, base_revision: "r" }] }))).toEqual([400, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/save`, { changes: [{ path: "A.md", from: "A.md", base_revision: "r" }] }))).toEqual([400, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/save`, { changes: [{ path: "B.md", from: "A.md" }] }))).toEqual([400, "bad_format", null]);
    expect(await status(s.api(ana, "POST", `${b}/save`, { changes: [{ path: "A.md", content: "a", base_revision: null }], summary: "members: forged" }))).toEqual([400, "bad_format", null]);
    const huge = JSON.stringify({ changes: [{ path: "A.md", content: "x".repeat(MAX_SYNC_BODY), base_revision: null }] });
    expect(await status(s.api(ana, "POST", `${b}/save`, huge))).toEqual([413, "too_large", null]);
    // Invalid UTF-8 in the body.
    expect(await status(s.api(ana, "POST", `${b}/read`, undefined, { body: new Uint8Array([0x7b, 0xff, 0x7d]), headers: { "content-type": "application/json" } }))).toEqual([400, "bad_format", null]);
  });
});
