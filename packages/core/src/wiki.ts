/**
 * What a person can do with bundles (spec 6, 8). Surfaces call these and
 * format the result; adapters store; this decides (D25).
 */
import type {
  Audit,
  BundleId,
  BundleInfo,
  BundleRole,
  CallContext,
  ChangeId,
  ChangeKind,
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
import { authorise, bundleRoles, SKILLS_BANK_ONLY } from "./authorise";
import { fileNameFor, newPageContent, setFrontmatterValue, splitPage } from "./edit";
import { Refused, refusalFrom } from "./errors";
import { appendLog, parseIndex, renderIndex, type IndexEntry } from "./generated";
import { GENERATED, INDEX, isPage, isRaw, LOG, MAX_CHANGE_BYTES, MAX_PAGE_BYTES, MAX_PAGES_PER_CHANGE, MAX_RAW_BYTES, citedSources, encodingProblem, hiddenText, FOLDER_MARKER, isFolderMarker, isStuck, markerFolder, pageProblems, pathProblem, readPathProblem, SEARCH_FORMAT, searchText, shownPath, titleOf, utf8Length, withoutHidden } from "./pages";
import { changeTimes, filesFromStorage, noteFor } from "./notes";
import { countRead } from "./reads";
import { clearSources, updateSources } from "./sources";
import { callContext, type SessionDeps } from "./session";
import { W } from "./marks";
import { readSkillsGenerated, skillsGeneratedEdits } from "./skills-generated";

export interface WikiDeps extends SessionDeps {
  storage: Storage;
  search: Search;
  coordination: Coordination;
  /** For tests. */
  now?: () => Date;
  /** The install's web address, for the links in refusals (D145). */
  webUrl?: string;
}

/** How the caller reached us, and for whom (design rules 11.2, 11.3). */
export interface Acting {
  readonly trigger: Trigger;
  /** The person an agent acts for, if any. */
  readonly onBehalfOf?: Principal | null;
  /** For trigger "obsidian": the device's label, kept on the change (plugin spec S-5). Cleaned by core. */
  readonly device?: string | null;
}

/** Longest device label kept on a change. */
export const MAX_DEVICE_LABEL = 80;

/**
 * A device's label as core keeps it: what the device called itself (an
 * OAuth client name, unverified), on one line, without characters people
 * can't see, at most MAX_DEVICE_LABEL characters. Null if nothing is left.
 */
export function deviceLabel(name: unknown): string | null {
  if (typeof name !== "string") return null;
  let label = withoutHidden(name.normalize("NFC")).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  if (encodingProblem(label)) return null;
  if ([...label].length > MAX_DEVICE_LABEL) label = `${[...label].slice(0, MAX_DEVICE_LABEL - 1).join("").trimEnd()}…`;
  return label || null;
}

/** The change metadata's device field, for a change made through the sync API. */
const deviceOf = (acting: Acting): { device?: string } => {
  if (acting.trigger !== "obsidian") return {};
  const label = deviceLabel(acting.device);
  return label ? { device: label } : {};
};

export interface BundleSummary {
  readonly id: BundleId;
  readonly name: string;
  readonly description: string;
  readonly audience: string;
  readonly owner: string;
  readonly personal: boolean;
  /** What the caller may do here: their role, within their connection's scope. */
  readonly role: BundleRole;
  /** Their own role, only where the connection's scope lowers it (D129). */
  readonly ownRole?: BundleRole;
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
    // The skills bank is never one of these: list_skills shows it (D135).
    const bank = await skillsBankId(deps, ctx);
    all = all.filter((b) => b.kind !== "skills" && b.id !== bank);
    const roles = await Promise.all(all.map((b) => bundleRoles(deps, ctx, b.id)));
    return all.flatMap((b, i) => {
      const { role, own } = roles[i]!;
      return role ? [{ ...summary(b, role), ...(own ? { ownRole: own } : {}) }] : [];
    });
  } catch (error) {
    refusalFrom(error);
  }
}

export interface ReadOptions {
  /** Count this as a person reading the page, for the brief's most-read line (RAW-SEARCH.md 6.10). MCP read and the web page view set it; reads made to edit or check something don't. */
  readonly count?: boolean;
}

export async function read(deps: WikiDeps, principal: Principal, bundle: BundleId, path: string, options: ReadOptions = {}) {
  const { ctx } = await authorise(deps, principal, null, bundle, "read");
  const bad = readPathProblem(path);
  if (bad) throw new Refused("bad_format", bad, [path]);
  const page = await deps.storage.read(ctx, bundle, path).catch(refusalFrom);
  if (!page) throw new Refused("not_found", `There is no page ${path} in this ${W.one}. Read memory/index.md for the list.`);
  if (options.count) await countRead(deps, bundle, path);
  return { bundle, ...page };
}

/**
 * Who reads a bundle, for an AI to say after saving (F3): its name, the
 * audience it was made for, and how many people have a role on it.
 */
export async function audience(deps: WikiDeps, principal: Principal, bundle: BundleId): Promise<{ name: string; audience: string; members: number }> {
  const { ctx } = await authorise(deps, principal, null, bundle, "read");
  const [info, members] = await Promise.all([deps.storage.listBundles(ctx).then((all) => all.find((b) => b.id === bundle)), deps.permissions.listMembers(ctx, bundle)]).catch(refusalFrom);
  if (!info) throw new Refused("no_access", `You don't have access to that ${W.one}, or it doesn't exist.`);
  return { name: info.name, audience: info.audience, members: members.length };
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
  /** Only changes that touched this path (a page's history). */
  readonly path?: string;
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
    const touched = query.path ? mine.filter((c) => c.paths.includes(query.path!)) : mine;
    found.push(...touched.reverse()); // storage gives oldest first; ties in time keep this order
  }
  found.sort((a, b) => Date.parse(b.meta.time) - Date.parse(a.meta.time)); // stable
  return { changes: found.slice(0, limit), more: found.length > limit };
}

// ── Writing (spec 6) ──────────────────────────────────────────────────────

export async function save(deps: WikiDeps, principal: Principal, input: SaveInput, acting: Acting): Promise<Saved> {
  // 1. Authorise and validate.
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, input.bundle, "write");
  const reserved = reservedSummary(input.summary);
  if (reserved) throw new Refused("bad_format", reserved);
  let edits = validate(input);
  const sourceId = input.sourceId ?? null;

  // 2. Take the bundle lock.
  return deps.coordination
    .withBundleLock(input.bundle, async () => {
      if (sourceId) await refuseDuplicate(deps, ctx, input.bundle, sourceId);
      const source = edits.find((e) => isRaw(e.path))?.path;
      edits = await dropFiledCopies(deps, ctx, input.bundle, edits);
      return writeChange(deps, ctx, input.bundle, edits, { summary: input.summary, sourceId, acting, ...(source ? { source } : {}) });
    })
    .catch(refusalFrom);
}

export interface WriteOptions {
  readonly summary: string;
  /** Set by core for its own changes (a restore); a save is "save" or "sync" (D85). */
  readonly kind?: ChangeKind;
  readonly sourceId: string | null;
  readonly acting: Acting;
  /** For a sync: the first source it added, linked from the log line. */
  readonly source?: string;
  /** The log to add this change's line to, instead of the bundle's own (a restore brings its old log, S7). */
  readonly previousLog?: string | null;
  /** Shown in the log line instead of the page counts. */
  readonly detail?: string;
  /** Replace the bundle's whole search index with these pages (a restore into a new bundle). */
  readonly replaceSearch?: boolean;
}

/**
 * Steps 3 to 5 of the write path (spec 6), under the bundle lock the
 * caller holds, after it has authorised and validated: the change set with
 * the regenerated index and log, applied all or nothing, then search.
 */
export async function writeChange(deps: WikiDeps, ctx: CallContext, bundle: BundleId, edits: PageEdit[], o: WriteOptions): Promise<Saved> {
  const principal = ctx.principal;
  // 3. The change set, with the regenerated index and log.
  const time = now(deps).toISOString();
  const generated = await readGenerated(deps, ctx, bundle);
  // Only the skills functions write the skills bank (D135); authorise already refuses every caller of this.
  if (generated.kind === "skills") throw new Refused("bad_format", SKILLS_BANK_ONLY);
  for (const e of edits) {
    if (!isPage(e.path)) continue;
    if ("delete" in e) generated.entries.delete(e.path);
    else generated.entries.set(e.path, titleOf(e.path, e.content));
  }
  const kind = o.kind ?? saveKind(o.summary, o.sourceId);
  const text = shownSummary(o.summary);
  const pages = edits.filter((e) => isPage(e.path));
  const log = appendLog(o.previousLog !== undefined ? o.previousLog : (generated.log?.content ?? null), generated.name, {
    kind,
    summary: text,
    who: principal.email.split("@")[0]!,
    time,
    created: pages.filter((e) => !("delete" in e) && e.baseRevision === null).length,
    changed: pages.filter((e) => !("delete" in e) && e.baseRevision !== null).length,
    deleted: pages.filter((e) => "delete" in e).length,
    ...(o.source ? { source: o.source } : {}),
    ...(o.detail ? { detail: o.detail } : {}),
  });
  const meta: ChangeMeta = { actor: principal.id, onBehalfOf: o.acting.onBehalfOf?.id ?? null, trigger: o.acting.trigger, time, sourceId: o.sourceId, summary: o.summary.trim(), kind, ...deviceOf(o.acting) };

  // 4. One change, all or nothing.
  const applied = await deps.storage.applyChange(ctx, bundle, {
    edits: [...edits, generatedEdit(INDEX, renderIndex(generated.name, generated.entries), generated.index), generatedEdit(LOG, log, generated.log)],
    meta,
  });

  // 5. The search index and the notes beside it (D103). If it fails the save still stands; rebuild from storage.
  const written = edits.filter((e) => isPage(e.path) || isRaw(e.path)).map((e) => ({ path: e.path, content: "delete" in e ? null : e.content }));
  let searchUpdated: boolean;
  if (o.replaceSearch) {
    searchUpdated = await deps.search
      .index({ ...searchUpdate(bundle, applied.changeId, time, meta.actor, written), replace: true, format: SEARCH_FORMAT })
      .then(
        () => true,
        () => false,
      );
  } else searchUpdated = await updateSearch(deps, ctx, bundle, applied.changeId, time, meta.actor, written);
  // The source index (RAW-SEARCH.md 6.4). A restore empties it, and the catch-up refills it at the first source search.
  if (o.replaceSearch) await clearSources(deps.search, bundle);
  else await updateSources(deps.search, bundle, written, applied.revisions);
  return { changeId: applied.changeId, revisions: applied.revisions, searchUpdated };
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
      if (!target) throw new Refused("not_found", `There is no such change in this ${W.one}. Use changes to find its id.`);
      // Undoing a source removal puts the file back, so it takes what removing
      // it took: a bundle admin, in the web app (D36; security review AZ2).
      if (changeKind(target) === "remove" || target.pages.some((p) => isRaw(p.path) && p.after === null)) {
        if (acting.trigger !== "web") throw new Refused("read_only", `That change removed a source. Only a ${W.one} admin can put it back, in the web app: ask one to undo it there.`);
        await authorise(deps, principal, acting.onBehalfOf ?? null, bundle, "administer");
      }
      const added = new Set(target.pages.filter((p) => p.before === null).map((p) => p.path));
      const skip = target.paths.filter((p) => GENERATED.includes(p) || (isRaw(p) && added.has(p)));
      if (target.paths.every((p) => skip.includes(p))) throw new Refused("bad_format", "That change only added sources, regenerated the index or recorded a membership change; there is nothing to undo.");
      const time = now(deps).toISOString();
      const generated = await readGenerated(deps, ctx, bundle);
      if (generated.kind === "skills") throw new Refused("bad_format", SKILLS_BANK_ONLY);
      const before = new Map(target.pages.map((p) => [p.path, p]));
      const original = shownSummary(target.meta.summary);
      let restoredPages: { path: string; content: string | null }[] = [];
      let restoredSources: { path: string; content: string | null }[] = [];

      const applied = await deps.storage.revertChange(
        ctx,
        bundle,
        changeId,
        { actor: principal.id, onBehalfOf: acting.onBehalfOf?.id ?? null, trigger: acting.trigger, time, sourceId: null, summary: `undo: ${original}`, kind: "undo", ...deviceOf(acting) },
        {
          skip,
          alsoApply: (restored) => {
            const entries = new Map(generated.entries);
            restoredPages = restored.filter((r) => isPage(r.path)).map((r) => ({ ...r }));
            restoredSources = restored.filter((r) => isRaw(r.path)).map((r) => ({ ...r }));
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
              // An undone New folder (D174) changes no page: say what it did.
              ...(!restoredPages.length && restored.some((r) => isFolderMarker(r.path)) ? { detail: restored.some((r) => isFolderMarker(r.path) && r.content === null) ? "folder removed" : "folder added back" } : {}),
            });
            return [generatedEdit(INDEX, renderIndex(generated.name, entries), generated.index), generatedEdit(LOG, log, generated.log)];
          },
        },
      );
      // A source the undo puts back keeps the time it was first filed (changeTimes): only undo reads the history for it.
      const times = restoredSources.some((r) => r.content !== null) ? await changeTimes(deps.storage, ctx, bundle).catch(() => undefined) : undefined;
      const searchUpdated = await updateSearch(deps, ctx, bundle, applied.changeId, time, principal.id, [...restoredPages, ...restoredSources], times);
      await updateSources(deps.search, bundle, restoredSources, applied.revisions);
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
async function pagesCiting(deps: WikiDeps, ctx: CallContext, bundle: BundleId, path: string): Promise<string[]> {
  const out: string[] = [];
  for (const ref of await deps.storage.list(ctx, bundle, "memory/")) {
    if (!isPage(ref.path)) continue;
    const page = await deps.storage.read(ctx, bundle, ref.path);
    if (page && citedSources(page.content).includes(path)) out.push(ref.path);
  }
  return out;
}

/** Pages whose sources name this file, for the confirm step before removing it. */
export async function citedBy(deps: WikiDeps, principal: Principal, bundle: BundleId, path: string): Promise<string[]> {
  const { ctx } = await authorise(deps, principal, null, bundle, "read");
  const bad = readPathProblem(path);
  if (bad || !isRaw(path)) throw new Refused("bad_format", bad ?? "Only sources in raw/ are cited.", [path]);
  return pagesCiting(deps, ctx, bundle, path).catch(refusalFrom);
}

export async function removeSource(deps: WikiDeps, principal: Principal, bundle: BundleId, path: string, acting: Acting): Promise<SourceRemoved> {
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, bundle, "administer");
  const bad = pathProblem(path);
  if (bad || !isRaw(path)) throw new Refused("bad_format", bad ?? "Only a source in raw/ can be removed this way. Pages are deleted with save.", [path]);
  return deps.coordination
    .withBundleLock(bundle, async () => {
      const file = await deps.storage.read(ctx, bundle, path);
      if (!file) throw new Refused("not_found", `There is no source ${path} in this ${W.one}.`, [path]);
      const citedBy = await pagesCiting(deps, ctx, bundle, path);
      const time = now(deps).toISOString();
      const generated = await readGenerated(deps, ctx, bundle);
      const cited = citedBy.length ? `, still cited by ${citedBy.length} page${citedBy.length === 1 ? "" : "s"}` : "";
      const log = appendLog(generated.log?.content ?? null, generated.name, { kind: "remove", summary: path, who: principal.email.split("@")[0]!, time, created: 0, changed: 0, deleted: 0, detail: `source removed${cited}` });
      const applied = await deps.storage.applyChange(ctx, bundle, {
        edits: [{ path, delete: true, baseRevision: file.revision }, generatedEdit(LOG, log, generated.log)],
        meta: { actor: principal.id, onBehalfOf: acting.onBehalfOf?.id ?? null, trigger: acting.trigger, time, sourceId: null, summary: `remove: ${path}`, kind: "remove" },
      });
      // Its note goes (D103), and it leaves the source index (RAW-SEARCH.md 6.4).
      const searchUpdated = await updateSearch(deps, ctx, bundle, applied.changeId, time, principal.id, [{ path, content: null }]);
      await updateSources(deps.search, bundle, [{ path, content: null }], applied.revisions);
      return {
        changeId: applied.changeId,
        revisions: applied.revisions,
        searchUpdated,
        citedBy,
        message: `${path} is removed. It stays in the history and in any clone or export of the history. Undo puts it back.`,
      };
    })
    .catch(refusalFrom);
}

/** Rebuilds a bundle's search index from storage (spec 6: the index can be rebuilt from the repo). */
export async function rebuildSearch(deps: WikiDeps, principal: Principal, bundle: BundleId): Promise<number> {
  const { ctx } = await authorise(deps, principal, null, bundle, "administer");
  return rebuildSearchIndex(deps, ctx, bundle).catch(refusalFrom);
}

// ── Pages from the web app (S6) ───────────────────────────────────────────

export interface EditPageInput {
  readonly bundle: BundleId;
  readonly path: string;
  /** The revision the person opened. */
  readonly baseRevision: Revision;
  readonly title: string;
  readonly description: string;
  /** The text below the frontmatter, exactly as the editor gives it back. */
  readonly body: string;
  /** What changed, for the history. Default: "Edited <title>". */
  readonly summary?: string;
}

const staleRefusal = (path: string) =>
  new Refused("stale", `Someone changed these pages since you read them (${path}). Read them again, redo your edit on the new text, and save again. Nothing was saved.`, [path]);

/**
 * Saves a page edited in the web app (S6 decision 2). The frontmatter is
 * taken from storage, not from the browser: kept byte for byte except the
 * title and description values. Returns null when nothing changed. Goes
 * through save, so the write path, its checks and the stale refusal are the
 * AI's.
 */
export async function editPage(deps: WikiDeps, principal: Principal, input: EditPageInput, acting: Acting): Promise<Saved | null> {
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, input.bundle, "write");
  if (!isPage(input.path)) throw new Refused("bad_format", "Only wiki pages under memory/ can be edited here. The index and log are generated, and sources in raw/ are read-only.", [input.path]);
  const current = await deps.storage.read(ctx, input.bundle, input.path).catch(refusalFrom);
  if (!current) throw new Refused("not_found", `There is no page ${input.path} in this ${W.one}.`, [input.path]);
  if (current.revision !== input.baseRevision) throw staleRefusal(input.path);
  const parts = splitPage(current.content);
  if (!parts) throw new Refused("bad_format", "This page has no details block (frontmatter), so it can't be edited here. Ask your AI to fix the page first.", [input.path]);
  const missing = [!input.title.trim() && "Give the page a title.", !input.description.trim() && "Give the page a one-line description."].filter(Boolean);
  if (missing.length) throw new Refused("bad_format", `Nothing was saved. ${missing.join(" ")}`, [input.path]);
  let head = setFrontmatterValue(parts.head, "title", input.title.trim());
  head = setFrontmatterValue(head, "description", input.description.trim());
  // Characters the person can't see are dropped, not refused: they couldn't find them (AI-M1).
  const content = withoutHidden(head + input.body);
  if (content === current.content) return null;
  const title = input.title.trim() || titleOf(input.path, current.content).title;
  return save(deps, principal, { bundle: input.bundle, changes: [{ path: input.path, content, baseRevision: input.baseRevision }], summary: withoutHidden(input.summary?.trim() || `Edited ${title}`) }, acting);
}

export interface CreatePageInput {
  readonly bundle: BundleId;
  /** File name under memory/, such as "hiring-plan-2027.md" or "people/ana.md". Default: from the title. */
  readonly file?: string;
  /** The page's kind, such as "reference" or "decision". */
  readonly type: string;
  readonly title: string;
  readonly description: string;
  readonly body: string;
  readonly summary?: string;
}

/** Creates a page in the existing page format (S6 decision 4). Refused if the file exists. */
export async function createPage(deps: WikiDeps, principal: Principal, input: CreatePageInput, acting: Acting): Promise<Saved & { path: string }> {
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, input.bundle, "write");
  const file = (input.file?.trim() || fileNameFor(input.title)).replace(/^memory\//, "");
  const path = `memory/${file}`;
  const problems: string[] = [];
  if (!input.title.trim()) problems.push("Give the page a title.");
  if (!input.description.trim()) problems.push("Give the page a one-line description.");
  if (!input.type.trim() || input.type.length > 40 || /[\r\n]/.test(input.type)) problems.push("Choose what kind of page this is.");
  const bad = pathProblem(path) ?? (isPage(path) ? null : "Wiki pages are markdown files ending in .md.");
  if (bad) problems.push(`File name: ${bad}`);
  else if (!/^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*\.md$/.test(file)) problems.push("File name: use lower-case letters, digits and hyphens, such as hiring-plan-2027.md.");
  if (problems.length) throw new Refused("bad_format", `Nothing was saved. Fix these and save again:\n- ${problems.join("\n- ")}`, [path]);
  if (await deps.storage.read(ctx, input.bundle, path).catch(refusalFrom)) {
    throw new Refused("bad_format", `There's already a page called ${file} in this ${W.one}. Choose another file name.`, [path]);
  }
  const today = now(deps).toISOString().slice(0, 10);
  const content = withoutHidden(newPageContent({ type: input.type, title: input.title, description: input.description, body: input.body, today }));
  const saved = await save(deps, principal, { bundle: input.bundle, changes: [{ path, content, baseRevision: null }], summary: withoutHidden(input.summary?.trim() || `Created ${input.title.trim()}`) }, acting);
  return { ...saved, path };
}

/** A new folder's own name: core's file-name rule, without the .md. */
const FOLDER_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Makes an empty folder under memory/ (D174): one change that adds the
 * folder's empty `.keep`, so it stays until it's undone, with or without
 * pages. `folder` is the path under memory/, such as "clients/acme"; its
 * last part follows the file-name rule (lower-case letters, digits and
 * hyphens). Refused if the folder already holds anything.
 */
export async function createFolder(deps: WikiDeps, principal: Principal, input: { bundle: BundleId; folder: string }, acting: Acting): Promise<Saved & { folder: string }> {
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, input.bundle, "write");
  const folder = input.folder.trim().replace(/^memory\//, "").replace(/\/+$/, "");
  const path = `memory/${folder}/${FOLDER_MARKER}`;
  const name = folder.split("/").pop() ?? "";
  const bad = folder ? pathProblem(path) : "Give the folder a name.";
  if (bad) throw new Refused("bad_format", `Nothing was saved. ${bad}`, [path]);
  if (!FOLDER_NAME.test(name)) throw new Refused("bad_format", "Nothing was saved. Use lower-case letters, digits and hyphens for the folder's name, such as customers or q1-plans.", [path]);
  return deps.coordination
    .withBundleLock(input.bundle, async () => {
      if ((await deps.storage.list(ctx, input.bundle, `memory/${folder}/`)).length) {
        throw new Refused("bad_format", `There's already a folder called ${folder} in this ${W.one}.`, [path]);
      }
      const saved = await writeChange(deps, ctx, input.bundle, [{ path, content: "", baseRevision: null }], { summary: `Added folder ${folder}`, sourceId: null, acting, detail: "folder added" });
      return { ...saved, folder };
    })
    .catch(refusalFrom);
}

/** The folders kept by a `.keep` (D174), as paths under memory/, A to Z. Changes nothing. */
export async function folders(deps: WikiDeps, principal: Principal, bundle: BundleId): Promise<string[]> {
  const { ctx } = await authorise(deps, principal, null, bundle, "read");
  const refs = await deps.storage.list(ctx, bundle, "memory/").catch(refusalFrom);
  return refs.filter((r) => isFolderMarker(r.path)).map((r) => markerFolder(r.path)).sort();
}

/** Deletes a page through save. The revision must be the one the person saw. */
export async function deletePage(deps: WikiDeps, principal: Principal, input: { bundle: BundleId; path: string; baseRevision: Revision }, acting: Acting): Promise<Saved> {
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, input.bundle, "write");
  if (!isPage(input.path)) throw new Refused("bad_format", `Only wiki pages under memory/ can be deleted. Sources are removed by ${W.aOne} admin.`, [input.path]);
  const current = await deps.storage.read(ctx, input.bundle, input.path).catch(refusalFrom);
  if (!current) throw new Refused("not_found", `There is no page ${input.path} in this ${W.one}.`, [input.path]);
  if (current.revision !== input.baseRevision) throw staleRefusal(input.path);
  const title = titleOf(input.path, current.content).title;
  return save(deps, principal, { bundle: input.bundle, changes: [{ path: input.path, delete: true, baseRevision: input.baseRevision }], summary: `Deleted ${title}` }, acting);
}

/**
 * Deletes a file saved before the path checks whose path they now refuse
 * (FIX-PLAN D-L). Nobody can read it by that path, so it can't go through
 * save. Bundle admins, in the web app only. The change is a removal, so only
 * a bundle admin can undo it (F6), and undoing it brings the name back.
 */
export async function deleteStuck(deps: WikiDeps, principal: Principal, bundle: BundleId, path: string, acting: Acting): Promise<Saved> {
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, bundle, "administer");
  if (acting.trigger !== "web") throw new Refused("read_only", `A file whose name has hidden characters is deleted by ${W.aOne} admin, in the web app.`, [path]);
  if (!isStuck(path)) throw new Refused("bad_format", "This name has no hidden characters. Delete the page, or remove the source, the usual way.", [path]);
  return deps.coordination
    .withBundleLock(bundle, async () => {
      const file = await deps.storage.read(ctx, bundle, path);
      if (!file) throw new Refused("not_found", `There is no file ${shownPath(path)} in this ${W.one}.`, [path]);
      const what = isRaw(path) ? "source" : "page";
      return writeChange(deps, ctx, bundle, [{ path, delete: true, baseRevision: file.revision }], {
        summary: `remove: ${shownPath(path)}`,
        kind: "remove",
        sourceId: null,
        acting,
        detail: `${what} deleted: its name had hidden characters`,
      });
    })
    .catch(refusalFrom);
}

/**
 * Writes a membership change into a shared bundle's history (D31, D37; S6
 * decision 8): one change that adds a line to the log, through the bundle
 * lock and storage like any other change. It has nothing to undo.
 */
export async function recordMembership(deps: WikiDeps, ctx: CallContext, bundle: BundleId, text: string, acting: Acting): Promise<ChangeId> {
  return deps.coordination
    .withBundleLock(bundle, async () => {
      const time = now(deps).toISOString();
      const who = ctx.principal.email.split("@")[0]!;
      const generated = await readGenerated(deps, ctx, bundle);
      let edits: PageEdit[];
      if (generated.kind === "skills") {
        // The skills bank keeps its own generated files at its root (SKILLS-BANK.md 6.1), and no memory/.
        const g = await readSkillsGenerated(deps.storage, ctx, bundle);
        edits = skillsGeneratedEdits(g, { kind: "members", summary: text, who, time, detail: "membership changed" });
      } else {
        const log = appendLog(generated.log?.content ?? null, generated.name, { kind: "members", summary: text, who, time, created: 0, changed: 0, deleted: 0, detail: "membership changed" });
        edits = [generatedEdit(LOG, log, generated.log)];
        if (!generated.index) edits.push(generatedEdit(INDEX, renderIndex(generated.name, generated.entries), null));
      }
      const applied = await deps.storage.applyChange(ctx, bundle, {
        edits,
        meta: { actor: ctx.principal.id, onBehalfOf: acting.onBehalfOf?.id ?? null, trigger: acting.trigger, time, sourceId: null, summary: `members: ${text}`, kind: "members" },
      });
      return applied.changeId;
    })
    .catch(refusalFrom);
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

/** How long after it was made an empty personal bundle with no role is taken for a crash after create, and repaired. */
export const PERSONAL_REPAIR_MS = 10 * 60 * 1000;

/**
 * The person's personal bundle, made on first use (spec 3). A personal bundle
 * is theirs while they hold a role on it. Removal from the install takes every
 * role, and nothing else can take the owner's, so one with their email as
 * owner and no role belongs to someone who left: never handed to whoever
 * holds that email now (D-C, security review ID2, AZ3). They get a new, empty
 * one. An install admin can still give them the old one, on the record.
 * Only a bundle made in the last few minutes that holds nothing is repaired
 * instead (a crash after create), and the repair is written to the audit log
 * first. Empty matters: someone removed and invited again within minutes
 * would otherwise get the notes back.
 */
async function ensurePersonal(deps: WikiDeps & { audit?: Audit }, ctx: CallContext, all: BundleInfo[]): Promise<BundleInfo[]> {
  const owned = (list: BundleInfo[]) => list.filter((b) => b.personal && b.owner === ctx.principal.id);
  const held = async (list: BundleInfo[]) => {
    for (const b of owned(list)) if (await deps.permissions.roleFor(ctx, b.id)) return true;
    return false;
  };
  if (await held(all)) return all;
  return deps.coordination.withBundleLock(`personal:${ctx.principal.id}`, async () => {
    const listed = await deps.storage.listBundles(ctx);
    if (await held(listed)) return listed;
    const at = now(deps);
    let fresh: BundleInfo | undefined;
    for (const b of owned(listed)) {
      if (at.getTime() - Date.parse(b.createdAt) >= PERSONAL_REPAIR_MS) continue;
      // Storage not answering: neither repair nor make another; next call tries again.
      const pages = await deps.storage.list(ctx, b.id).catch(() => null);
      if (pages === null) return listed;
      if (pages.length === 0) fresh = b;
    }
    if (fresh) {
      if (deps.audit) {
        await deps.audit
          .record(ctx, { action: "bundle_role", subject: ctx.principal.email, scope: fresh.id, bundleName: fresh.name, personal: true, role: "admin", time: at.toISOString(), failedOf: null })
          .catch(() => {
            throw new Refused("unavailable", "The audit log isn't answering. Try again in a minute.");
          });
      }
      await deps.permissions.setRole(ctx, fresh.id, ctx.principal.email, "admin");
      return listed;
    }
    const bundle = await deps.storage.createBundle(ctx, {
      name: `Personal (${ctx.principal.email})`,
      description: PERSONAL.description,
      audience: PERSONAL.audience,
      personal: true,
    });
    await deps.permissions.setRole(ctx, bundle.id, ctx.principal.email, "admin");
    return [...listed, bundle];
  });
}

/** The install's skills bank, or null. Fails closed, as authorise does. */
async function skillsBankId(deps: WikiDeps, ctx: CallContext): Promise<BundleId | null> {
  if (!deps.skillsBank) return null;
  return deps.skillsBank(ctx).catch(() => {
    throw new Refused("unavailable", "10x Wiki can't read its settings right now. Try again in a minute.");
  });
}

async function allReadable(deps: WikiDeps, principal: Principal, bundles: readonly BundleId[]): Promise<BundleId[]> {
  const ids = [...new Set(bundles)];
  for (const id of ids) await authorise(deps, principal, null, id, "read");
  return ids;
}

/** How much one change may hold. A restore into a new bundle may hold more (S7). */
export interface ChangeLimits {
  readonly files: number;
  readonly bytes: number;
}
const SAVE_LIMITS: ChangeLimits = { files: MAX_PAGES_PER_CHANGE, bytes: MAX_CHANGE_BYTES };

export function validate(input: SaveInput, limits: ChangeLimits = SAVE_LIMITS): PageEdit[] {
  const problems: string[] = [];
  if (!input.summary?.trim()) problems.push("A save needs a summary: one line saying what changed.");
  if (input.summary && input.summary.length > 1000) problems.push("The summary is over 1000 characters.");
  const hidden = input.summary ? hiddenText(input.summary) : null;
  if (hidden) problems.push(`The summary ${hidden}`);
  if (input.sourceId != null && !SOURCE_ID.test(input.sourceId)) {
    problems.push("source_id must be meeting:<event id>:<instance start>, rec:<recorder>:<recording id> or doc:<file id or hash>.");
  }
  if (input.changes.length === 0) problems.push("A save needs at least one page.");
  if (input.changes.length > limits.files) problems.push(`A save may hold at most ${limits.files} pages.`);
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
    else if (isFolderMarker(c.path)) {
      if (c.content !== "") problems.push(`${c.path}: a folder's .keep is empty. Write the text in a page instead.`);
    } else {
      const encoding = encodingProblem(c.content);
      if (encoding) problems.push(`${c.path}: ${encoding}`);
    }
    edits.push({ path: c.path, content: c.content, baseRevision: base });
  }
  if (total > limits.bytes) problems.push(`The save is too large in total (${Math.ceil(total / (1024 * 1024))} MB).`);
  if (problems.length) {
    throw new Refused("bad_format", `Nothing was saved. Fix these and save again:\n- ${problems.join("\n- ")}`, input.changes.map((c) => c.path));
  }
  return edits;
}

async function refuseDuplicate(deps: WikiDeps, ctx: CallContext, bundle: BundleId, sourceId: string): Promise<void> {
  const { changes: filed } = await deps.storage.listChanges(ctx, bundle, { sourceId });
  const live = filed.find((c) => c.revertedBy === null);
  if (live) {
    throw new Refused("duplicate_source", `This source is already filed in this ${W.one}, by change ${live.id} on ${live.meta.time.slice(0, 10)} ("${live.meta.summary}"). Undo that change first to file it again.`);
  }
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
  /** The bundle's kind: "skills" for the skills bank, which takes none of the memory-bank files (D135). */
  kind?: BundleInfo["kind"];
  index: { content: string; revision: Revision } | null;
  log: { content: string; revision: Revision } | null;
  entries: Map<string, IndexEntry>;
}

export async function readGenerated(deps: WikiDeps, ctx: CallContext, bundle: BundleId): Promise<Generated> {
  const [all, index, log] = await Promise.all([deps.storage.listBundles(ctx), deps.storage.read(ctx, bundle, INDEX), deps.storage.read(ctx, bundle, LOG)]);
  const info = all.find((b) => b.id === bundle);
  const name = info?.name ?? "Bundle";
  if (info?.kind === "skills") return { name, kind: info.kind, index, log, entries: new Map() };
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

/** The summary as the log shows it: without the "sync:" or "save:" the guides ask callers to start with. */
function shownSummary(summary: string): string {
  return summary.trim().replace(/^(?:sync|save|undo|remove|members|restore):[ \t]*/, "");
}

/** A save's kind: the caller may say "sync:" or "save:", nothing else (D85). */
function saveKind(summary: string, sourceId: string | null): "save" | "sync" {
  const said = /^(sync|save):/.exec(summary.trim())?.[1] as "sync" | "save" | undefined;
  return said ?? (sourceId ? "sync" : "save");
}

/** Summaries that would read as a change only core makes (security review AI-H2, AZ1). */
const RESERVED = /^\s*(members|remove|restore|undo)\s*:/i;

export function reservedSummary(summary: string | undefined): string | null {
  const m = summary ? RESERVED.exec(summary) : null;
  return m ? `A summary can't start with "${m[1]!.toLowerCase()}:". 10x Wiki writes those itself. Start with "save:" or "sync:", or just say what changed.` : null;
}

/**
 * What a change is, for the history and the log (D85). Changes since D85
 * carry their kind. Before that it was read from the summary, which the
 * caller wrote, so for those it is trusted only where the change's shape
 * proves it: an undo names what it reverts, and only core writes a change
 * that touches nothing but the generated pages (a membership change). Any
 * other old change reads as a save or a sync, which is always safe to show.
 */
export function changeKind(c: ChangeRecord): ChangeKind {
  if (c.meta.kind) return c.meta.kind;
  if (c.revertOf) return "undo";
  if (c.paths.length > 0 && c.paths.every((p) => GENERATED.includes(p))) return "members";
  return saveKind(c.meta.summary, c.meta.sourceId);
}

/**
 * What a change does to the index: pages are searched; pages and raw/
 * sources get a note for health-check, made when they are written (D103).
 */
function searchUpdate(bundle: BundleId, changeId: ChangeId, time: string, by: string, files: readonly { path: string; content: string | null }[], times?: ReadonlyMap<string, string>) {
  const pages = files.filter((f) => isPage(f.path));
  return {
    bundle,
    changeId,
    upserts: pages.filter((p) => p.content !== null).map((p) => ({ path: p.path, title: titleOf(p.path, p.content!).title, content: searchText(p.content!) })),
    deletes: files.filter((f) => f.content === null).map((f) => f.path),
    notes: files.flatMap((f) => {
      const note = f.content === null ? null : noteFor(f.path, f.content, times?.get(f.path) ?? time, by);
      return note ? [{ path: f.path, note }] : [];
    }),
  };
}

async function updateSearch(deps: WikiDeps, ctx: CallContext, bundle: BundleId, changeId: ChangeId, time: string, by: string, files: { path: string; content: string | null }[], times?: ReadonlyMap<string, string>): Promise<boolean> {
  if (files.length === 0) return true;
  try {
    await deps.search.index(searchUpdate(bundle, changeId, time, by, files, times));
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
  // Every change rewrites the log, so its revision says whether one landed while we read.
  const logRevision = async () => (await deps.storage.read(ctx, bundle, LOG))?.revision ?? null;
  const before = await logRevision();
  // Every page, and the notes for pages and sources with their times from the history (D103).
  const { pages, notes } = await filesFromStorage(deps.storage, ctx, bundle);
  // The lock's lease can lapse during a long read. Replacing the index now would bring back what that change replaced (D177).
  if ((await logRevision()) !== before) throw new Refused("locked", `This ${W.one} changed while its search index was being rebuilt. Try again in a moment.`);
  const upserts = pages.map((page) => ({ path: page.path, title: titleOf(page.path, page.content).title, content: searchText(page.content) }));
  await deps.search.index({ bundle, changeId: null, upserts, deletes: [], notes, replace: true, format: SEARCH_FORMAT });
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
export async function upgradeSearch(deps: WikiDeps, ctx: CallContext, bundles: readonly BundleId[]): Promise<void> {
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
