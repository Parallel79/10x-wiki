/**
 * What the Obsidian plugin's sync API can do (plugin spec 7, 8: S-1, S-3,
 * S-6, S-7; D91). A thin layer over the rest of core: the same authorise
 * function, and every write through save, so permissions, validation, the
 * bundle lock, the change log and undo all apply (P2).
 *
 * A note's path is its path relative to the paired folder. On the server it
 * is that path under memory/, so "Projects/Plan.md" is memory/Projects/Plan.md.
 * The generated pages (memory/index.md and memory/log.md) never sync (S-6),
 * so index.md and log.md at the top of the folder are reserved. raw/ is not
 * reachable from a note path at all.
 */
import type { BundleId, PageRef, Principal, Revision } from "@10x-wiki/interfaces";
import { authorise } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import { W } from "./marks";
import { GENERATED, isPage, isStuck, MAX_PAGES_PER_CHANGE, pathProblem, utf8Length } from "./pages";
import { listBundles, save, type Acting, type PageEditInput, type WikiDeps } from "./wiki";

const PREFIX = "memory/";

/** Limits of one sync call. */
export const SYNC_LIMITS = {
  /** Notes one read may ask for. */
  readPaths: 100,
  /** Content one read returns; the rest come back in `later`, to ask for again. */
  readBytes: 4 * 1024 * 1024,
  /** Notes one save may hold: one change, like any save. */
  saveNotes: MAX_PAGES_PER_CHANGE,
  /** Changes a feed reads before it sends the full list instead. */
  feedChanges: 1000,
  /**
   * How far back a feed looks before its cursor. A change's time is set
   * before it lands, so one can land with a time a little before a cursor
   * handed out meanwhile. Notes come back with their revision, so seeing a
   * change twice does nothing.
   */
  overlapMs: 5 * 60 * 1000,
} as const;

/** A vault (bundle) the person can sync with, and their role in it. */
export interface SyncVault {
  readonly id: BundleId;
  readonly name: string;
  readonly description: string;
  readonly personal: boolean;
  readonly role: "viewer" | "contributor" | "admin";
}

/** A note as the feed reports it: its revision now, or null where it was deleted. */
export interface SyncNoteState {
  readonly path: string;
  readonly revision: Revision | null;
}

export interface SyncFeed {
  /** Pass back as `since` next time. Opaque. */
  readonly cursor: string;
  /**
   * True when `notes` is every note in the vault (the first call, or too many
   * changes since the cursor): a note the plugin synced that isn't listed was
   * deleted. False when `notes` holds only notes changed since the cursor.
   */
  readonly full: boolean;
  readonly notes: readonly SyncNoteState[];
}

export interface SyncNote {
  readonly path: string;
  readonly content: string;
  readonly revision: Revision;
}

export interface SyncReadResult {
  readonly notes: readonly SyncNote[];
  /** Asked for, but not in the vault. */
  readonly missing: readonly string[];
  /** Not sent, to keep the answer small: ask for them again. */
  readonly later: readonly string[];
}

/**
 * One note in a sync save. Exactly one of: `content` (create or replace),
 * `delete: true`, or `from` (rename `from` to `path`, with new `content` if
 * given, else its content as it is). `baseRevision` is the revision the
 * plugin last synced (of `from`, for a rename); null for a new note.
 */
export interface SyncChange {
  readonly path: string;
  readonly content?: string;
  readonly delete?: boolean;
  readonly from?: string;
  readonly baseRevision?: Revision | null;
}

export interface SyncSaveInput {
  readonly bundle: BundleId;
  readonly changes: readonly SyncChange[];
  /** Shown in History. Default: the notes it changed. */
  readonly summary?: string | null;
}

export interface SyncSaved {
  readonly changeId: string;
  /** New revision of each note it touched; null where deleted (a rename's old path). Generated pages left out. */
  readonly revisions: Readonly<Record<string, Revision | null>>;
  readonly searchUpdated: boolean;
}

const RESERVED = new Set(GENERATED.map((p) => p.slice(PREFIX.length)));

/** Why a note path can't sync, or null. */
export function notePathProblem(path: unknown): string | null {
  if (typeof path !== "string" || path === "") return "A note path is needed.";
  if (path.startsWith("/")) return "A note path is relative to the synced folder; it can't start with /.";
  if (RESERVED.has(path)) return `${path} at the top of the folder is made by 10x Wiki after every change, so it doesn't sync. Rename the note.`;
  if (!path.toLowerCase().endsWith(".md")) return "Only markdown notes (.md) sync.";
  if (!path.endsWith(".md")) return "A note's name must end in .md, in lower case.";
  return pathProblem(PREFIX + path);
}

const toPage = (note: string) => PREFIX + note;
const toNote = (page: string) => page.slice(PREFIX.length);
/** A page the sync API shows: a wiki page, not generated, with a path it can name (not stuck, FIX-PLAN D-L). */
const synced = (path: string) => isPage(path) && !isStuck(path);

function refuseBadPaths(paths: readonly unknown[]): void {
  const problems = paths.flatMap((p) => {
    const bad = notePathProblem(p);
    return bad ? [`${typeof p === "string" ? p : String(p)}: ${bad}`] : [];
  });
  if (problems.length) throw new Refused("bad_format", `Nothing was done. Fix these and try again:\n- ${problems.join("\n- ")}`, paths.filter((p): p is string => typeof p === "string"));
}

/** Notes refused in core's words carry server paths; the plugin knows note paths. */
function asNotes(error: unknown): never {
  if (error instanceof Refused && error.paths.some((p) => p.startsWith(PREFIX))) {
    throw new Refused(error.code, error.message, error.paths.map((p) => (p.startsWith(PREFIX) ? toNote(p) : p)));
  }
  throw error;
}

// ── Vaults ────────────────────────────────────────────────────────────────

export async function vaults(deps: WikiDeps, principal: Principal): Promise<SyncVault[]> {
  return (await listBundles(deps, principal)).map((b) => ({ id: b.id, name: b.name, description: b.description, personal: b.personal, role: b.role }));
}

// ── The change feed ───────────────────────────────────────────────────────

/** A short, stable check of a bundle id, so a cursor from one vault isn't taken for another's. FNV-1a, 32 bits. */
function tag(bundle: BundleId): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bundle.length; i++) h = Math.imul(h ^ bundle.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/** "1.<time in ms, base 36>.<vault check>". Opaque to the plugin. */
export function encodeCursor(bundle: BundleId, time: string): string {
  return `1.${Date.parse(time).toString(36)}.${tag(bundle)}`;
}

function decodeCursor(cursor: string, bundle: BundleId): { t: string } {
  const m = /^1\.([0-9a-z]{1,12})\.([0-9a-z]{1,8})$/.exec(cursor);
  const ms = m ? parseInt(m[1]!, 36) : NaN;
  if (!m || m[2] !== tag(bundle) || !Number.isFinite(ms) || ms > 8.64e15) {
    throw new Refused("bad_format", "That sync cursor isn't one this server gave for this vault. Sync again from the start (no cursor).");
  }
  return { t: new Date(ms).toISOString() };
}

const now = (deps: WikiDeps) => (deps.now ?? (() => new Date()))();

/**
 * The notes changed in a vault since a cursor, with their revision now (null
 * where deleted); or, with no cursor, every note (S-1). The plugin compares
 * revisions with what it synced, so a note listed twice is harmless.
 */
export async function changes(deps: WikiDeps, principal: Principal, bundle: BundleId, since: string | null): Promise<SyncFeed> {
  const { ctx } = await authorise(deps, principal, null, bundle, "read");
  const from = since ? decodeCursor(since, bundle) : null;
  // Read the time first: a change that lands while this runs has a later time, or falls in the overlap.
  const at = now(deps).toISOString();
  const cursor = encodeCursor(bundle, at);
  const listAll = async (): Promise<PageRef[]> => (await deps.storage.list(ctx, bundle, PREFIX).catch(refusalFrom)).filter((r) => synced(r.path));
  const full = async (): Promise<SyncFeed> => ({ cursor, full: true, notes: (await listAll()).map((r) => ({ path: toNote(r.path), revision: r.revision })) });
  if (!from) return full();

  const touched = new Set<string>();
  let seen = 0;
  let page: string | undefined;
  const sinceTime = new Date(Date.parse(from.t) - SYNC_LIMITS.overlapMs).toISOString();
  do {
    const batch = await deps.storage.listChanges(ctx, bundle, { since: sinceTime, limit: 200, ...(page ? { cursor: page } : {}) }).catch(refusalFrom);
    for (const c of batch.changes) for (const p of c.paths) if (synced(p)) touched.add(p);
    seen += batch.changes.length;
    if (seen > SYNC_LIMITS.feedChanges) return full();
    page = batch.cursor ?? undefined;
  } while (page);
  if (touched.size === 0) return { cursor, full: false, notes: [] };
  const current = new Map((await listAll()).map((r) => [r.path, r.revision]));
  const notes = [...touched].sort().map((p) => ({ path: toNote(p), revision: current.get(p) ?? null }));
  return { cursor, full: false, notes };
}

// ── Reading ───────────────────────────────────────────────────────────────

/** Several notes at once, exactly as stored (S-1). */
export async function read(deps: WikiDeps, principal: Principal, bundle: BundleId, paths: readonly string[]): Promise<SyncReadResult> {
  const { ctx } = await authorise(deps, principal, null, bundle, "read");
  if (!Array.isArray(paths) || paths.length === 0) throw new Refused("bad_format", "Name at least one note to read.");
  if (paths.length > SYNC_LIMITS.readPaths) throw new Refused("bad_format", `Read at most ${SYNC_LIMITS.readPaths} notes at a time.`);
  refuseBadPaths(paths);
  const unique = [...new Set(paths)];
  const notes: SyncNote[] = [];
  const missing: string[] = [];
  const later: string[] = [];
  let bytes = 0;
  // A few at a time: each is a storage read.
  for (let i = 0; i < unique.length; i += 10) {
    const chunk = unique.slice(i, i + 10);
    if (bytes >= SYNC_LIMITS.readBytes) {
      later.push(...chunk);
      continue;
    }
    const pages = await Promise.all(chunk.map((p) => deps.storage.read(ctx, bundle, toPage(p)))).catch(refusalFrom);
    pages.forEach((page, j) => {
      const note = chunk[j]!;
      if (!page) missing.push(note);
      else if (bytes >= SYNC_LIMITS.readBytes && notes.length > 0) later.push(note);
      else {
        bytes += utf8Length(page.content);
        notes.push({ path: note, content: page.content, revision: page.revision });
      }
    });
  }
  return { notes, missing, later };
}

// ── Saving ────────────────────────────────────────────────────────────────

/** What History shows for a sync save with no summary of its own. */
function defaultSummary(changes: readonly SyncChange[]): string {
  const name = (p: string) => p.split("/").pop()!.replace(/\.md$/, "");
  const parts = changes.map((c) => (c.from !== undefined ? `${name(c.from)} → ${name(c.path)}` : c.delete ? `${name(c.path)} (deleted)` : name(c.path)));
  const shown = parts.slice(0, 3).join(", ");
  const more = parts.length > 3 ? ` and ${parts.length - 3} more` : "";
  return `Synced from Obsidian: ${shown}${more}`.slice(0, 300);
}

/**
 * Saves notes as one change through core's save (S-1, P2). A rename is the
 * delete of the old path and the new note in the same change, so it is one
 * change in History and one undo (S-7). Refused all or nothing, in save's
 * words, with note paths.
 */
export async function saveNotes(deps: WikiDeps, principal: Principal, input: SyncSaveInput, acting: Acting): Promise<SyncSaved> {
  try {
    // Authorise first, so someone who may not write learns nothing from the checks below.
    const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, input.bundle, "write");
    const list = input.changes;
    if (!Array.isArray(list) || list.length === 0) throw new Refused("bad_format", "A save needs at least one note.");
    if (list.length > SYNC_LIMITS.saveNotes) throw new Refused("bad_format", `A save may hold at most ${SYNC_LIMITS.saveNotes} notes. Send them in smaller batches.`);
    refuseBadPaths(list.flatMap((c) => (c.from !== undefined ? [c.path, c.from] : [c.path])));
    const shape = list.flatMap((c) => {
      const given = [c.content !== undefined, c.delete === true, c.from !== undefined].filter(Boolean).length;
      if (c.from !== undefined && c.delete) return [`${c.path}: a rename can't also delete.`];
      if (c.from === undefined && given !== 1) return [`${c.path}: give the note's content, or delete: true.`];
      if (c.from !== undefined && (c.baseRevision ?? null) === null) return [`${c.path}: a rename needs the revision of ${c.from} you last synced.`];
      if (c.from === c.path) return [`${c.path}: a rename needs a new path.`];
      return [];
    });
    if (shape.length) throw new Refused("bad_format", `Nothing was saved. Fix these and save again:\n- ${shape.join("\n- ")}`, list.map((c) => c.path));

    const edits: PageEditInput[] = [];
    for (const c of list) {
      if (c.from === undefined) {
        edits.push({ path: toPage(c.path), ...(c.delete ? { delete: true } : { content: c.content! }), baseRevision: c.baseRevision ?? null });
        continue;
      }
      let content = c.content;
      if (content === undefined) {
        const old = await deps.storage.read(ctx, input.bundle, toPage(c.from)).catch(refusalFrom);
        if (!old) throw new Refused("not_found", `${c.from} isn't in this ${W.one} any more, so it can't be renamed. Sync again to see why.`, [toPage(c.from)]);
        // Checked again under the bundle lock, by the delete's base revision.
        if (old.revision !== c.baseRevision) throw new Refused("stale", `Someone changed ${c.from} since you last synced it. Nothing was saved. Sync again, then rename it.`, [toPage(c.from)]);
        content = old.content;
      }
      edits.push({ path: toPage(c.from), delete: true, baseRevision: c.baseRevision! }, { path: toPage(c.path), content, baseRevision: null });
    }
    const summary = input.summary?.trim() || defaultSummary(list);
    const saved = await save(deps, principal, { bundle: input.bundle, changes: edits, summary }, acting);
    const revisions: Record<string, Revision | null> = {};
    for (const [path, rev] of Object.entries(saved.revisions)) if (path.startsWith(PREFIX) && !GENERATED.includes(path)) revisions[toNote(path)] = rev;
    return { changeId: saved.changeId, revisions, searchUpdated: saved.searchUpdated };
  } catch (error) {
    asNotes(error);
  }
}
