/**
 * What a person can do with bundles (spec 6, 8). Surfaces call these and
 * format the result; adapters store; this decides (D25).
 */
import type {
  BundleId,
  BundleInfo,
  BundleRole,
  CallContext,
  ChangeId,
  ChangeMeta,
  ChangeRecord,
  Coordination,
  PageEdit,
  Principal,
  Revision,
  Search,
  SearchHit,
  Storage,
  Trigger,
} from "@10x-wiki/interfaces";
import { authorise, bundleRole } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import { appendLog, parseIndex, renderIndex, type IndexEntry, type LogKind } from "./generated";
import { GENERATED, INDEX, isPage, isRaw, LOG, MAX_CHANGE_BYTES, MAX_PAGE_BYTES, MAX_PAGES_PER_CHANGE, MAX_RAW_BYTES, pageProblems, pathProblem, SEARCH_FORMAT, searchText, titleOf, utf8Length } from "./pages";
import { callContext, type SessionDeps } from "./session";

export interface WikiDeps extends SessionDeps {
  storage: Storage;
  search: Search;
  coordination: Coordination;
  /** For tests. */
  now?: () => Date;
}

/** How the caller reached us, and for whom (design rules 11.2, 11.3). */
export interface Acting {
  readonly trigger: Trigger;
  /** The person an agent acts for, if any. */
  readonly onBehalfOf?: Principal | null;
}

export interface BundleSummary {
  readonly id: BundleId;
  readonly name: string;
  readonly description: string;
  readonly audience: string;
  readonly owner: string;
  readonly personal: boolean;
  readonly role: BundleRole;
}

export interface PageEditInput {
  readonly path: string;
  /** New content. Omit when deleting. */
  readonly content?: string;
  readonly delete?: boolean;
  /** The revision read; null or omitted for a new page. */
  readonly baseRevision?: Revision | null;
}

export interface SaveInput {
  readonly bundle: BundleId;
  readonly changes: readonly PageEditInput[];
  readonly sourceId?: string | null;
  readonly summary: string;
}

export interface Saved {
  readonly changeId: ChangeId;
  /** New revision of each page saved; null where deleted. Generated pages too. */
  readonly revisions: Readonly<Record<string, Revision | null>>;
  /** False if the search index could not be updated; it is rebuilt from storage later. */
  readonly searchUpdated: boolean;
}

/** spec 8: meeting:<event id>:<instance start>, rec:<recorder>:<recording id>, doc:<file id or hash>. */
export const SOURCE_ID = /^(meeting:[^\s:]+:\S+|rec:[^\s:]+:\S+|doc:\S+)$/;

const now = (deps: WikiDeps) => (deps.now ?? (() => new Date()))();

// ── Reading ───────────────────────────────────────────────────────────────

/** Bundles the person can read, with their role. Creates their personal bundle on first use (spec 3). */
export async function listBundles(deps: WikiDeps, principal: Principal): Promise<BundleSummary[]> {
  const ctx = await callContext(deps, principal);
  // Creating a personal bundle grants a role, which would make anyone a member: members only.
  if (!(await deps.permissions.isMember(ctx))) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  try {
    let all = await deps.storage.listBundles(ctx);
    if (deps.storage.capabilities.createsBundles && deps.permissions.capabilities.managesMembers) all = await ensurePersonal(deps, ctx, all);
    const roles = await Promise.all(all.map((b) => bundleRole(deps, ctx, b.id)));
    return all.flatMap((b, i) => (roles[i] ? [summary(b, roles[i]!)] : []));
  } catch (error) {
    refusalFrom(error);
  }
}

export async function read(deps: WikiDeps, principal: Principal, bundle: BundleId, path: string) {
  const { ctx } = await authorise(deps, principal, null, bundle, "read");
  const page = await deps.storage.read(ctx, bundle, path).catch(refusalFrom);
  if (!page) throw new Refused("not_found", `There is no page ${path} in this bundle. Read memory/index.md for the list.`);
  return { bundle, ...page };
}

export async function search(deps: WikiDeps, principal: Principal, text: string, bundles?: readonly BundleId[], limit = 20): Promise<SearchHit[]> {
  const ctx = await callContext(deps, principal);
  const ids = bundles?.length ? await allReadable(deps, principal, bundles) : (await listBundles(deps, principal)).map((b) => b.id);
  await upgradeSearch(deps, ctx, ids);
  return deps.search.query(ctx, text, ids, Math.min(Math.max(limit, 1), 50)).catch(refusalFrom);
}

export interface ChangesQuery {
  /** ISO time; default seven days ago. */
  readonly since?: string;
  readonly bundles?: readonly BundleId[];
  /** Default 50, at most 200. */
  readonly limit?: number;
}

/** Changes newest first, across the bundles asked for (default: all the person can read). */
export async function changes(deps: WikiDeps, principal: Principal, query: ChangesQuery = {}): Promise<{ changes: ChangeRecord[]; more: boolean }> {
  const since = query.since ?? new Date(now(deps).getTime() - 7 * 24 * 3600 * 1000).toISOString();
  if (Number.isNaN(Date.parse(since))) throw new Refused("bad_format", "since must be an ISO date or time, such as 2026-12-01.");
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
  const ctx = await callContext(deps, principal);
  const ids = query.bundles?.length ? await allReadable(deps, principal, query.bundles) : (await listBundles(deps, principal)).map((b) => b.id);
  const found: ChangeRecord[] = [];
  for (const bundle of ids) {
    const mine: ChangeRecord[] = [];
    let cursor: string | undefined;
    do {
      const page = await deps.storage.listChanges(ctx, bundle, { since, limit: 200, ...(cursor ? { cursor } : {}) }).catch(refusalFrom);
      mine.push(...page.changes);
      cursor = page.cursor ?? undefined;
    } while (cursor);
    found.push(...mine.reverse()); // storage gives oldest first; ties in time keep this order
  }
  found.sort((a, b) => Date.parse(b.meta.time) - Date.parse(a.meta.time)); // stable
  return { changes: found.slice(0, limit), more: found.length > limit };
}

// ── Writing (spec 6) ──────────────────────────────────────────────────────

export async function save(deps: WikiDeps, principal: Principal, input: SaveInput, acting: Acting): Promise<Saved> {
  // 1. Authorise and validate.
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, input.bundle, "write");
  let edits = validate(input);
  const sourceId = input.sourceId ?? null;

  // 2. Take the bundle lock.
  return deps.coordination
    .withBundleLock(input.bundle, async () => {
      if (sourceId) await refuseDuplicate(deps, ctx, input.bundle, sourceId);
      const source = edits.find((e) => isRaw(e.path))?.path;
      edits = await dropFiledCopies(deps, ctx, input.bundle, edits);
      await checkSources(deps, ctx, input.bundle, edits);

      // 3. The change set, with the regenerated index and log.
      const time = now(deps).toISOString();
      const generated = await readGenerated(deps, ctx, input.bundle);
      for (const e of edits) {
        if (!isPage(e.path)) continue;
        if ("delete" in e) generated.entries.delete(e.path);
        else generated.entries.set(e.path, titleOf(e.path, e.content));
      }
      const { kind, text } = kindOf(input.summary, sourceId);
      const pages = edits.filter((e) => isPage(e.path));
      const log = appendLog(generated.log?.content ?? null, generated.name, {
        kind,
        summary: text,
        who: principal.email.split("@")[0]!,
        time,
        created: pages.filter((e) => !("delete" in e) && e.baseRevision === null).length,
        changed: pages.filter((e) => !("delete" in e) && e.baseRevision !== null).length,
        deleted: pages.filter((e) => "delete" in e).length,
        ...(source ? { source } : {}),
      });
      const meta: ChangeMeta = { actor: principal.id, onBehalfOf: acting.onBehalfOf?.id ?? null, trigger: acting.trigger, time, sourceId, summary: input.summary.trim() };

      // 4. One change, all or nothing.
      const applied = await deps.storage.applyChange(ctx, input.bundle, {
        edits: [...edits, generatedEdit(INDEX, renderIndex(generated.name, generated.entries), generated.index), generatedEdit(LOG, log, generated.log)],
        meta,
      });

      // 5. The search index. If it fails the save still stands; rebuild from storage.
      const searchUpdated = await updateSearch(deps, ctx, input.bundle, applied.changeId, pages.map((e) => ({ path: e.path, content: "delete" in e ? null : e.content })));
      return { changeId: applied.changeId, revisions: applied.revisions, searchUpdated };
    })
    .catch(refusalFrom);
}

/**
 * Undo (spec 6): a new change restoring every page the change touched,
 * refused if a later change touched one of them. Sources it added to raw/
 * stay (they are read-only once filed); a source it removed (removeSource)
 * comes back. The index and log are regenerated in the same change rather
 * than restored (D28).
 */
export async function undo(deps: WikiDeps, principal: Principal, bundle: BundleId, changeId: ChangeId, acting: Acting): Promise<Saved> {
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, bundle, "write");
  return deps.coordination
    .withBundleLock(bundle, async () => {
      const target = await deps.storage.getChange(ctx, bundle, changeId);
      if (!target) throw new Refused("not_found", "There is no such change in this bundle. Use changes to find its id.");
      const added = new Set(target.pages.filter((p) => p.before === null).map((p) => p.path));
      const skip = target.paths.filter((p) => GENERATED.includes(p) || (isRaw(p) && added.has(p)));
      if (target.paths.every((p) => skip.includes(p))) throw new Refused("bad_format", "That change only added sources or regenerated the index; there is nothing to undo.");
      const time = now(deps).toISOString();
      const generated = await readGenerated(deps, ctx, bundle);
      const before = new Map(target.pages.map((p) => [p.path, p]));
      const original = kindOf(target.meta.summary, target.meta.sourceId).text;
      let restoredPages: { path: string; content: string | null }[] = [];

      const applied = await deps.storage.revertChange(
        ctx,
        bundle,
        changeId,
        { actor: principal.id, onBehalfOf: acting.onBehalfOf?.id ?? null, trigger: acting.trigger, time, sourceId: null, summary: `undo: ${original}` },
        {
          skip,
          alsoApply: (restored) => {
            const entries = new Map(generated.entries);
            restoredPages = restored.filter((r) => isPage(r.path)).map((r) => ({ ...r }));
            for (const r of restoredPages) {
              if (r.content === null) entries.delete(r.path);
              else entries.set(r.path, titleOf(r.path, r.content));
            }
            const log = appendLog(generated.log?.content ?? null, generated.name, {
              kind: "undo",
              summary: original,
              who: principal.email.split("@")[0]!,
              time,
              created: restoredPages.filter((r) => r.content !== null && before.get(r.path)?.after === null).length,
              changed: restoredPages.filter((r) => r.content !== null && before.get(r.path)?.after !== null).length,
              deleted: restoredPages.filter((r) => r.content === null).length,
            });
            return [generatedEdit(INDEX, renderIndex(generated.name, entries), generated.index), generatedEdit(LOG, log, generated.log)];
          },
        },
      );
      const searchUpdated = await updateSearch(deps, ctx, bundle, applied.changeId, restoredPages);
      return { changeId: applied.changeId, revisions: applied.revisions, searchUpdated };
    })
    .catch(refusalFrom);
}

export interface SourceRemoved extends Saved {
  /** Pages whose sources still name the removed file. */
  readonly citedBy: readonly string[];
  readonly message: string;
}

/**
 * Removes a filed source from raw/ (D36). Bundle admins only, and only
 * through core and the web app, never MCP. Logged like any change, and
 * undone like one: undo puts the file back. The file stays in the bundle's
 * history and in any clone or export of the history.
 */
export async function removeSource(deps: WikiDeps, principal: Principal, bundle: BundleId, path: string, acting: Acting): Promise<SourceRemoved> {
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, bundle, "administer");
  const bad = pathProblem(path);
  if (bad || !isRaw(path)) throw new Refused("bad_format", bad ?? "Only a source in raw/ can be removed this way. Pages are deleted with save.", [path]);
  return deps.coordination
    .withBundleLock(bundle, async () => {
      const file = await deps.storage.read(ctx, bundle, path);
      if (!file) throw new Refused("not_found", `There is no source ${path} in this bundle.`, [path]);
      const citedBy: string[] = [];
      for (const ref of await deps.storage.list(ctx, bundle, "memory/")) {
        if (!isPage(ref.path)) continue;
        const page = await deps.storage.read(ctx, bundle, ref.path);
        if (page && pageProblems(ref.path, page.content).sources.includes(path)) citedBy.push(ref.path);
      }
      const time = now(deps).toISOString();
      const generated = await readGenerated(deps, ctx, bundle);
      const cited = citedBy.length ? `, still cited by ${citedBy.length} page${citedBy.length === 1 ? "" : "s"}` : "";
      const log = appendLog(generated.log?.content ?? null, generated.name, { kind: "remove", summary: path, who: principal.email.split("@")[0]!, time, created: 0, changed: 0, deleted: 0, detail: `source removed${cited}` });
      const applied = await deps.storage.applyChange(ctx, bundle, {
        edits: [{ path, delete: true, baseRevision: file.revision }, generatedEdit(LOG, log, generated.log)],
        meta: { actor: principal.id, onBehalfOf: acting.onBehalfOf?.id ?? null, trigger: acting.trigger, time, sourceId: null, summary: `remove: ${path}` },
      });
      return {
        changeId: applied.changeId,
        revisions: applied.revisions,
        searchUpdated: true, // raw/ is not in the search index
        citedBy,
        message: `${path} is removed from the bundle. It stays in this bundle's history and in any clone or export of the history. Undo puts it back.`,
      };
    })
    .catch(refusalFrom);
}

/** Rebuilds a bundle's search index from storage (spec 6: the index can be rebuilt from the repo). */
export async function rebuildSearch(deps: WikiDeps, principal: Principal, bundle: BundleId): Promise<number> {
  const { ctx } = await authorise(deps, principal, null, bundle, "administer");
  return rebuildSearchIndex(deps, ctx, bundle).catch(refusalFrom);
}

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * What a personal bundle says about itself (D37). Shown from here, not from
 * what was stored at creation, so every personal bundle says the same.
 */
export const PERSONAL = {
  description:
    "Your own notes. Other members can't see them. Like a work inbox, it belongs to the company: an install admin can give someone access or download it, and each time is recorded in the install's audit log.",
  audience: "You, and anyone an install admin gives access",
} as const;

function summary(b: BundleInfo, role: BundleRole): BundleSummary {
  const text = b.personal ? PERSONAL : { description: b.description, audience: b.audience };
  return { id: b.id, name: b.name, description: text.description, audience: text.audience, owner: b.owner, personal: b.personal, role };
}

async function ensurePersonal(deps: WikiDeps, ctx: CallContext, all: BundleInfo[]): Promise<BundleInfo[]> {
  const mine = (list: BundleInfo[]) => list.find((b) => b.personal && b.owner === ctx.principal.id);
  const existing = mine(all);
  if (existing && (await deps.permissions.roleFor(ctx, existing.id))) return all;
  return deps.coordination.withBundleLock(`personal:${ctx.principal.id}`, async () => {
    const now = await deps.storage.listBundles(ctx);
    const bundle =
      mine(now) ??
      (await deps.storage.createBundle(ctx, {
        name: `Personal (${ctx.principal.email})`,
        description: PERSONAL.description,
        audience: PERSONAL.audience,
        personal: true,
      }));
    // Also repairs a personal bundle whose role was never set (a crash after create).
    await deps.permissions.setRole(ctx, bundle.id, ctx.principal.email, "admin");
    return now.some((b) => b.id === bundle.id) ? now : [...now, bundle];
  });
}

async function allReadable(deps: WikiDeps, principal: Principal, bundles: readonly BundleId[]): Promise<BundleId[]> {
  const ids = [...new Set(bundles)];
  for (const id of ids) await authorise(deps, principal, null, id, "read");
  return ids;
}

function validate(input: SaveInput): PageEdit[] {
  const problems: string[] = [];
  if (!input.summary?.trim()) problems.push("A save needs a summary: one line saying what changed.");
  if (input.summary && input.summary.length > 1000) problems.push("The summary is over 1000 characters.");
  if (input.sourceId != null && !SOURCE_ID.test(input.sourceId)) {
    problems.push("source_id must be meeting:<event id>:<instance start>, rec:<recorder>:<recording id> or doc:<file id or hash>.");
  }
  if (input.changes.length === 0) problems.push("A save needs at least one page.");
  if (input.changes.length > MAX_PAGES_PER_CHANGE) problems.push(`A save may hold at most ${MAX_PAGES_PER_CHANGE} pages.`);
  const paths = input.changes.map((c) => c.path);
  const twice = paths.filter((p, i) => paths.indexOf(p) !== i);
  if (twice.length) problems.push(`Each page may appear once in a save: ${[...new Set(twice)].join(", ")}.`);

  const edits: PageEdit[] = [];
  let total = 0;
  for (const c of input.changes) {
    const bad = pathProblem(c.path);
    if (bad) {
      problems.push(`${c.path}: ${bad}`);
      continue;
    }
    const base = c.baseRevision ?? null;
    if (c.delete) {
      if (c.content !== undefined) problems.push(`${c.path}: give either content or delete, not both.`);
      if (isRaw(c.path)) problems.push(`${c.path}: sources in raw/ are read-only once filed and can't be deleted.`);
      else if (base === null) problems.push(`${c.path}: deleting needs the base_revision you read.`);
      else edits.push({ path: c.path, delete: true, baseRevision: base });
      continue;
    }
    if (typeof c.content !== "string") {
      problems.push(`${c.path}: give the page's full new content, or delete: true.`);
      continue;
    }
    if (isRaw(c.path) && base !== null) {
      problems.push(`${c.path}: sources in raw/ are read-only once filed. Add a new source instead.`);
      continue;
    }
    const size = utf8Length(c.content);
    total += size;
    if (size > (isRaw(c.path) ? MAX_RAW_BYTES : MAX_PAGE_BYTES)) problems.push(`${c.path}: too large (${Math.ceil(size / 1024)} KB).`);
    if (isPage(c.path)) problems.push(...pageProblems(c.path, c.content).problems);
    edits.push({ path: c.path, content: c.content, baseRevision: base });
  }
  if (total > MAX_CHANGE_BYTES) problems.push(`The save is too large in total (${Math.ceil(total / (1024 * 1024))} MB).`);
  if (problems.length) {
    throw new Refused("bad_format", `Nothing was saved. Fix these and save again:\n- ${problems.join("\n- ")}`, input.changes.map((c) => c.path));
  }
  return edits;
}

async function refuseDuplicate(deps: WikiDeps, ctx: CallContext, bundle: BundleId, sourceId: string): Promise<void> {
  const { changes: filed } = await deps.storage.listChanges(ctx, bundle, { sourceId });
  const live = filed.find((c) => c.revertedBy === null);
  if (live) {
    throw new Refused("duplicate_source", `This source is already filed in this bundle, by change ${live.id} on ${live.meta.time.slice(0, 10)} ("${live.meta.summary}"). Undo that change first to file it again.`);
  }
}

/** Every raw/ or memory/ source a page cites must exist after the change. */
async function checkSources(deps: WikiDeps, ctx: CallContext, bundle: BundleId, edits: PageEdit[]): Promise<void> {
  const written = new Set(edits.filter((e) => !("delete" in e)).map((e) => e.path));
  const deleted = new Set(edits.filter((e) => "delete" in e).map((e) => e.path));
  const cited = new Map<string, string[]>();
  for (const e of edits) {
    if ("delete" in e || !isPage(e.path)) continue;
    for (const s of pageProblems(e.path, e.content).sources) cited.set(s, [...(cited.get(s) ?? []), e.path]);
  }
  const missing: string[] = [];
  for (const [source, by] of cited) {
    if (written.has(source)) continue;
    if (deleted.has(source) || !(await deps.storage.read(ctx, bundle, source))) missing.push(`${by.join(", ")}: source ${source} does not exist.`);
  }
  if (missing.length) throw new Refused("bad_format", `Nothing was saved. Fix these and save again:\n- ${missing.join("\n- ")}`, [...cited.keys()]);
}

/**
 * Re-filing a source whose change was undone (spec 6): its raw/ copy is still
 * there, because undo keeps sources. A copy sent again with exactly the same
 * content is already filed, so it is left out of the change; different
 * content at the same path is refused (raw/ is read-only once filed).
 */
async function dropFiledCopies(deps: WikiDeps, ctx: CallContext, bundle: BundleId, edits: PageEdit[]): Promise<PageEdit[]> {
  const kept: PageEdit[] = [];
  const clash: string[] = [];
  for (const e of edits) {
    if (!isRaw(e.path) || "delete" in e || e.baseRevision !== null) {
      kept.push(e);
      continue;
    }
    const existing = await deps.storage.read(ctx, bundle, e.path);
    if (!existing) kept.push(e);
    else if (existing.content !== e.content) clash.push(e.path);
  }
  if (clash.length) {
    throw new Refused("bad_format", `Nothing was saved. ${clash.join(", ")} ${clash.length === 1 ? "is" : "are"} already filed with different content, and sources in raw/ are read-only. File the new version under a new name.`, clash);
  }
  if (!kept.some((e) => !isRaw(e.path))) throw new Refused("bad_format", "Nothing was saved: those sources are already filed and the save has no pages. Add the pages to file from them.");
  return kept;
}

interface Generated {
  name: string;
  index: { content: string; revision: Revision } | null;
  log: { content: string; revision: Revision } | null;
  entries: Map<string, IndexEntry>;
}

async function readGenerated(deps: WikiDeps, ctx: CallContext, bundle: BundleId): Promise<Generated> {
  const [all, index, log] = await Promise.all([deps.storage.listBundles(ctx), deps.storage.read(ctx, bundle, INDEX), deps.storage.read(ctx, bundle, LOG)]);
  const name = all.find((b) => b.id === bundle)?.name ?? "Bundle";
  let entries = index ? parseIndex(index.content) : null;
  if (!entries) {
    // No index of ours yet (new bundle, or written by something else): build it from every page.
    entries = new Map();
    for (const ref of await deps.storage.list(ctx, bundle, "memory/")) {
      if (!isPage(ref.path)) continue;
      const page = await deps.storage.read(ctx, bundle, ref.path);
      if (page) entries.set(ref.path, titleOf(ref.path, page.content));
    }
  }
  return { name, index, log, entries };
}

function generatedEdit(path: string, content: string, current: { revision: Revision } | null): PageEdit {
  return { path, content, baseRevision: current?.revision ?? null };
}

function kindOf(summary: string, sourceId: string | null): { kind: LogKind; text: string } {
  const m = /^(sync|save|undo|remove):\s*([\s\S]*)$/.exec(summary.trim());
  if (m) return { kind: m[1] as LogKind, text: m[2]!.trim() };
  return { kind: sourceId ? "sync" : "save", text: summary.trim() };
}

async function updateSearch(deps: WikiDeps, ctx: CallContext, bundle: BundleId, changeId: ChangeId, pages: { path: string; content: string | null }[]): Promise<boolean> {
  if (pages.length === 0) return true;
  try {
    await deps.search.index({
      bundle,
      changeId,
      upserts: pages.filter((p) => p.content !== null).map((p) => ({ path: p.path, title: titleOf(p.path, p.content!).title, content: searchText(p.content!) })),
      deletes: pages.filter((p) => p.content === null).map((p) => p.path),
    });
    return true;
  } catch {
    try {
      await rebuildSearchIndex(deps, ctx, bundle);
      return true;
    } catch {
      return false; // reported to the caller as searchUpdated: false
    }
  }
}

async function rebuildSearchIndex(deps: WikiDeps, ctx: CallContext, bundle: BundleId): Promise<number> {
  const upserts: { path: string; title: string; content: string }[] = [];
  for (const ref of await deps.storage.list(ctx, bundle, "memory/")) {
    if (!isPage(ref.path)) continue;
    const page = await deps.storage.read(ctx, bundle, ref.path);
    if (page) upserts.push({ path: page.path, title: titleOf(page.path, page.content).title, content: searchText(page.content) });
  }
  await deps.search.index({ bundle, changeId: null, upserts, deletes: [], replace: true, format: SEARCH_FORMAT });
  return upserts.length;
}

/**
 * D43: an index built by another version of searchText (or never rebuilt) is
 * rebuilt from storage before it is searched, so nobody has to remember a
 * deploy step. Only bundles the person may read get here, and the rebuild
 * reads with their context. It holds the bundle lock, so a save can't land
 * between reading storage and replacing the index. If it fails or the lock
 * is busy, the search uses the index as it is and the next search tries again.
 */
async function upgradeSearch(deps: WikiDeps, ctx: CallContext, bundles: readonly BundleId[]): Promise<void> {
  if (deps.search.capabilities.native) return;
  const current = async (bundle: BundleId) => (await deps.search.format(bundle)) === SEARCH_FORMAT;
  await Promise.all(
    [...new Set(bundles)].map(async (bundle) => {
      try {
        if (await current(bundle)) return;
        await deps.coordination.withBundleLock(bundle, async () => {
          if (!(await current(bundle))) await rebuildSearchIndex(deps, ctx, bundle);
        });
      } catch {
        // Search what is there; this is retried at the next search.
      }
    }),
  );
}
