/**
 * In-memory Storage (spec 2.3 rule 7): the second implementation that keeps
 * the contract honest. Used by tests and by core's own tests later.
 *
 * All or nothing: a change is applied to a copy of the bundle's pages and
 * swapped in only when every edit has succeeded.
 */
import {
  AdapterError,
  bundleId,
  type AppliedChange,
  type BundleExport,
  type BundleId,
  type BundleInfo,
  type ChangeDetail,
  type ChangeId,
  type ChangeMeta,
  type ChangePage,
  type ChangeQuery,
  type ChangeRecord,
  type ChangeSet,
  type CloneAccess,
  type NewBundle,
  type Page,
  type PageEdit,
  type PageRef,
  type RevertOptions,
  type Revision,
  type Storage,
  type StorageCapabilities,
  type StorageContext,
} from "@10x-wiki/interfaces";

interface StoredPage {
  content: string;
  revision: Revision;
}

interface StoredChange {
  record: { -readonly [K in keyof ChangeRecord]: ChangeRecord[K] };
  /** Per touched path, sorted: content and revision before and after. */
  pages: { path: string; before: StoredPage | null; after: StoredPage | null }[];
}

interface BundleState {
  info: BundleInfo;
  pages: Map<string, StoredPage>;
  changes: StoredChange[];
}

export interface MemoryStorageOptions {
  /** Pretend pages can be edited outside the app, as on Drive. Default false. */
  externalEdits?: boolean;
  /** Default true. */
  createsBundles?: boolean;
}

export class MemoryStorage implements Storage {
  readonly backend = "memory";
  readonly capabilities: StorageCapabilities;

  private bundles = new Map<BundleId, BundleState>();
  private counter = 0;
  private failAfter: number | null = null;

  constructor(options: MemoryStorageOptions = {}) {
    this.capabilities = { externalEdits: options.externalEdits ?? false, createsBundles: options.createsBundles ?? true, clones: false };
  }

  async listBundles(_ctx: StorageContext): Promise<BundleInfo[]> {
    return [...this.bundles.values()].map((b) => b.info);
  }

  async createBundle(ctx: StorageContext, bundle: NewBundle): Promise<BundleInfo> {
    if (!this.capabilities.createsBundles) throw new AdapterError("unsupported", "This backend cannot create bundles.");
    if (!bundle.name.trim()) throw new AdapterError("invalid", "A bundle needs a name.");
    const info: BundleInfo = {
      id: bundleId(this.backend, `b${this.next()}`),
      name: bundle.name,
      description: bundle.description,
      audience: bundle.audience,
      owner: bundle.owner ?? ctx.principal.id,
      personal: bundle.personal ?? false,
      createdAt: new Date().toISOString(),
      ...(bundle.kind ? { kind: bundle.kind } : {}),
    };
    this.bundles.set(info.id, { info, pages: new Map(), changes: [] });
    return info;
  }

  async read(_ctx: StorageContext, bundle: BundleId, path: string): Promise<Page | null> {
    const page = this.state(bundle).pages.get(path);
    return page ? { path, content: page.content, revision: page.revision } : null;
  }

  async list(_ctx: StorageContext, bundle: BundleId, prefix = ""): Promise<PageRef[]> {
    return [...this.state(bundle).pages.entries()]
      .filter(([path]) => path.startsWith(prefix))
      .sort(([a], [b]) => compare(a, b))
      .map(([path, p]) => ({ path, revision: p.revision }));
  }

  async applyChange(_ctx: StorageContext, bundle: BundleId, change: ChangeSet): Promise<AppliedChange> {
    const state = this.state(bundle);
    const paths = change.edits.map((e) => e.path);
    if (paths.length === 0) throw new AdapterError("invalid", "A change needs at least one edit.");
    if (paths.some((p) => p.length === 0)) throw new AdapterError("invalid", "A page needs a path.");
    if (new Set(paths).size !== paths.length) throw new AdapterError("invalid", "A change may touch each page once.");

    const stale = change.edits.filter((e) => !baseMatches(state.pages.get(e.path), e)).map((e) => e.path);
    if (stale.length) throw new AdapterError("stale", "Some pages changed since they were read.", stale.sort(compare));

    return this.commit(state, change.edits.map((e) => ({ path: e.path, content: "delete" in e ? null : e.content })), change.meta, null);
  }

  async listChanges(_ctx: StorageContext, bundle: BundleId, query: ChangeQuery = {}): Promise<ChangePage> {
    const since = query.since === undefined ? null : Date.parse(query.since);
    const matching = this.state(bundle)
      .changes.map((c) => c.record)
      .filter((r) => (since === null || Date.parse(r.meta.time) > since) && (query.sourceId === undefined || r.meta.sourceId === query.sourceId));
    const start = query.cursor ? Number(query.cursor) : 0;
    const end = query.limit ? start + query.limit : matching.length;
    return { changes: matching.slice(start, end).map((r) => ({ ...r })), cursor: end < matching.length ? String(end) : null };
  }

  async getChange(_ctx: StorageContext, bundle: BundleId, id: ChangeId): Promise<ChangeDetail | null> {
    const c = this.state(bundle).changes.find((x) => x.record.id === id);
    if (!c) return null;
    return { ...c.record, pages: c.pages.map((p) => ({ path: p.path, before: p.before?.revision ?? null, after: p.after?.revision ?? null })) };
  }

  async revertChange(_ctx: StorageContext, bundle: BundleId, id: ChangeId, meta: ChangeMeta, options: RevertOptions = {}): Promise<AppliedChange> {
    const state = this.state(bundle);
    const target = state.changes.find((x) => x.record.id === id);
    if (!target) throw new AdapterError("not_found", "No such change in this bundle.");
    if (target.record.revertedBy) throw new AdapterError("already_undone", "This change was already undone.");

    const skip = new Set(options.skip ?? []);
    const pages = target.pages.filter((p) => !skip.has(p.path));
    const moved = pages.filter((p) => (state.pages.get(p.path)?.revision ?? null) !== (p.after?.revision ?? null)).map((p) => p.path);
    if (moved.length) throw new AdapterError("conflict", "Later edits changed the same pages.", moved);

    const restored = pages.map((p) => ({ path: p.path, content: p.before?.content ?? null }));
    const extra = options.alsoApply ? await options.alsoApply(restored.map((r) => ({ ...r }))) : [];
    if (extra.some((e) => restored.some((r) => r.path === e.path))) {
      throw new AdapterError("invalid", "An added edit touches a page the undo restores.");
    }
    if (new Set(extra.map((e) => e.path)).size !== extra.length) throw new AdapterError("invalid", "A change may touch each page once.");
    const stale = extra.filter((e) => !baseMatches(state.pages.get(e.path), e)).map((e) => e.path);
    if (stale.length) throw new AdapterError("stale", "Some pages changed since they were read.", stale.sort(compare));
    if (restored.length + extra.length === 0) throw new AdapterError("invalid", "Nothing to undo.");

    const writes = [...restored, ...extra.map((e) => ({ path: e.path, content: "delete" in e ? null : e.content }))];
    const applied = this.commit(state, writes, meta, id);
    target.record.revertedBy = applied.changeId;
    return applied;
  }

  async export(_ctx: StorageContext, bundle: BundleId): Promise<BundleExport> {
    const state = this.state(bundle);
    // A snapshot: later changes swap in a new map, so this one stays as it was.
    const pages = [...state.pages].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([path, p]) => ({ path, content: p.content, revision: p.revision }));
    const at = state.changes.length ? state.changes[state.changes.length - 1]!.record.id : null;
    return {
      bundle: state.info,
      at,
      count: pages.length,
      async *files() {
        for (const p of pages) yield { ...p };
      },
    };
  }

  /** Nothing to reach: memory always answers. */
  async selfTest(_ctx: StorageContext): Promise<void> {}

  async cloneAccess(_ctx: StorageContext, bundle: BundleId, _seconds: number): Promise<CloneAccess> {
    this.state(bundle);
    throw new AdapterError("unsupported", "This backend has no git history to clone.");
  }

  // Test hooks (StorageHarness). Not part of the Storage interface.

  /** The next write dies after this many pages, as a killed process would. */
  failNextWriteAfter(pages: number): void {
    this.failAfter = pages;
  }

  /** Edits a page the way someone outside the app would: new revision, no change record. */
  async editOutside(bundle: BundleId, path: string, content: string | null): Promise<void> {
    const pages = this.state(bundle).pages;
    if (content === null) pages.delete(path);
    else pages.set(path, { content, revision: this.revision() });
  }

  private commit(state: BundleState, writes: { path: string; content: string | null }[], meta: ChangeMeta, revertOf: ChangeId | null): AppliedChange {
    const next = new Map(state.pages);
    const failAfter = this.failAfter;
    this.failAfter = null;
    const pages: StoredChange["pages"] = [];
    const revisions: Record<string, Revision | null> = {};
    let written = 0;
    for (const { path, content } of [...writes].sort((a, b) => compare(a.path, b.path))) {
      if (failAfter !== null && written === failAfter) throw new AdapterError("unavailable", "Storage failed part-way; nothing was applied.");
      const before = next.get(path) ?? null;
      const after = content === null ? null : { content, revision: this.revision() };
      if (after) next.set(path, after);
      else next.delete(path);
      pages.push({ path, before, after });
      revisions[path] = after?.revision ?? null;
      written++;
    }
    const changeId = `c${this.next()}`;
    state.changes.push({ record: { id: changeId, bundle: state.info.id, meta: { ...meta }, paths: pages.map((p) => p.path), revertOf, revertedBy: null }, pages });
    state.pages = next; // the swap: everything or nothing
    return { changeId, revisions };
  }

  private state(bundle: BundleId): BundleState {
    const state = this.bundles.get(bundle);
    if (!state) throw new AdapterError("not_found", "No such bundle.");
    return state;
  }

  private revision(): Revision {
    return `r${this.next()}`;
  }

  private next(): string {
    return (++this.counter).toString(36);
  }
}

function baseMatches(current: StoredPage | undefined, edit: PageEdit): boolean {
  if ("delete" in edit) return current !== undefined && current.revision === edit.baseRevision;
  return edit.baseRevision === null ? current === undefined : current?.revision === edit.baseRevision;
}

/** Code-point order, the same everywhere (localeCompare is not). */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
