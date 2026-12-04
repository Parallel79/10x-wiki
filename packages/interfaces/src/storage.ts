/**
 * Storage interface (spec 2.2, 2.3, 6).
 *
 * Content is plain markdown text (rule 5). Storage keeps it byte for byte;
 * it never parses pages. Page format, paths, index and log pages and the
 * raw/ rules are core's business.
 */
import type { BundleId, ChangeId, Revision } from "./common";
import type { CallContext } from "./identity";

/** Who is acting, and with which credential (Drive acts as the person; Artifacts passes null). */
export type StorageContext = CallContext;

export interface StorageCapabilities {
  /** Pages can change outside our app (Drive). Reads still reflect current storage (rule 4). */
  readonly externalEdits: boolean;
  /** createBundle works for this install. Drive may forbid creating shared drives. */
  readonly createsBundles: boolean;
}

export interface BundleInfo {
  readonly id: BundleId;
  readonly name: string;
  readonly description: string;
  /** Who the bundle is for, in words: "Leadership team". */
  readonly audience: string;
  /** Principal id of the owner. */
  readonly owner: string;
  /** A one-member personal bundle (spec 3). */
  readonly personal: boolean;
  /** ISO 8601. */
  readonly createdAt: string;
}

export interface NewBundle {
  readonly name: string;
  readonly description: string;
  readonly audience: string;
  readonly personal?: boolean;
}

export interface Page {
  readonly path: string;
  readonly content: string;
  readonly revision: Revision;
}

export interface PageRef {
  readonly path: string;
  readonly revision: Revision;
}

/** Create (baseRevision null: the page must not exist) or replace (baseRevision must be current). */
export interface PageWrite {
  readonly path: string;
  readonly content: string;
  readonly baseRevision: Revision | null;
}

/** Delete; baseRevision must be current. */
export interface PageDelete {
  readonly path: string;
  readonly delete: true;
  readonly baseRevision: Revision;
}

export type PageEdit = PageWrite | PageDelete;

export type Trigger = "ai" | "web" | "scheduled";

/** Carried by every change (spec 6, design rule 11.3). */
export interface ChangeMeta {
  /** Principal id of who made the change. */
  readonly actor: string;
  /** Principal id of the person an agent acted for, or null. */
  readonly onBehalfOf: string | null;
  readonly trigger: Trigger;
  /** ISO 8601, set by core. */
  readonly time: string;
  /** spec 8 format, or null. */
  readonly sourceId: string | null;
  readonly summary: string;
}

export interface ChangeSet {
  readonly edits: readonly PageEdit[];
  readonly meta: ChangeMeta;
}

export interface AppliedChange {
  readonly changeId: ChangeId;
  /** New revision per path; null for a deleted page. */
  readonly revisions: Readonly<Record<string, Revision | null>>;
}

export interface ChangeRecord {
  readonly id: ChangeId;
  readonly bundle: BundleId;
  readonly meta: ChangeMeta;
  /** Paths touched, sorted. */
  readonly paths: readonly string[];
  /** Set when this change undoes another. */
  readonly revertOf: ChangeId | null;
  /** Set when a later change undid this one. */
  readonly revertedBy: ChangeId | null;
}

export interface ChangeDetail extends ChangeRecord {
  /** Per path: revision before and after this change; null where the page did not exist. */
  readonly pages: readonly { readonly path: string; readonly before: Revision | null; readonly after: Revision | null }[];
}

export interface ChangeQuery {
  /** Only changes whose meta.time is after this ISO time. */
  readonly since?: string;
  /** Only changes with this source id (duplicate-source check, spec 6). */
  readonly sourceId?: string;
  readonly limit?: number;
  /** From a previous page. Opaque. */
  readonly cursor?: string;
}

export interface ChangePage {
  /** Oldest first, in the order they were applied. */
  readonly changes: readonly ChangeRecord[];
  readonly cursor: string | null;
}

/** A page as an undo leaves it; content null where the undo removes it. */
export interface RestoredPage {
  readonly path: string;
  readonly content: string | null;
}

/**
 * Optional parts of an undo (D28). Core regenerates the index and log pages in
 * every change, so an undo must neither restore them nor be blocked by later
 * edits to them, and must write their regenerated versions in the same change.
 */
export interface RevertOptions {
  /** Paths the change touched that are neither restored nor checked for later edits. */
  readonly skip?: readonly string[];
  /**
   * Called once the pages to restore are known, before anything is written.
   * The edits it returns go into the same change, all or nothing, with the
   * usual base-revision checks. They may not touch a restored path.
   */
  readonly alsoApply?: (restored: readonly RestoredPage[]) => readonly PageEdit[] | Promise<readonly PageEdit[]>;
}

export interface BundleExport {
  readonly bundle: BundleInfo;
  /** Every current page, sorted by path. */
  readonly pages: readonly Page[];
  /** As much history as the backend can give. Fidelity is not promised (rule 8). */
  readonly changes: readonly ChangeRecord[];
}

export interface Storage {
  /** The id prefix of this backend's bundles: "memory", "artifacts", "drive". */
  readonly backend: string;
  readonly capabilities: StorageCapabilities;

  /** Bundles this context can see in storage. Roles are Permissions' business, not this. */
  listBundles(ctx: StorageContext): Promise<BundleInfo[]>;
  /** Throws unsupported when capabilities.createsBundles is false. */
  createBundle(ctx: StorageContext, bundle: NewBundle): Promise<BundleInfo>;

  /** Current content, or null if no such page. Throws not_found for an unknown bundle. */
  read(ctx: StorageContext, bundle: BundleId, path: string): Promise<Page | null>;
  /** Current pages, sorted by path, optionally under a prefix ("people/"). */
  list(ctx: StorageContext, bundle: BundleId, prefix?: string): Promise<PageRef[]>;

  /**
   * Applies every edit or none (rule 1). Throws stale, naming the paths, if any
   * base revision is not current; invalid for an empty change or a path twice.
   * Must hold even if the process dies part-way.
   */
  applyChange(ctx: StorageContext, bundle: BundleId, change: ChangeSet): Promise<AppliedChange>;

  /** Changes made through applyChange or revertChange. With externalEdits, edits made elsewhere may be missing. */
  listChanges(ctx: StorageContext, bundle: BundleId, query?: ChangeQuery): Promise<ChangePage>;
  /** Null if no such change. */
  getChange(ctx: StorageContext, bundle: BundleId, change: ChangeId): Promise<ChangeDetail | null>;

  /**
   * A new change that restores every page the given change touched to its
   * state before it (spec 6 undo). All or nothing. Refused with conflict if
   * any of those pages has changed since, by us or outside the app; with
   * already_undone if it was reverted before. Options (D28) skip paths and
   * add edits to the same change.
   */
  revertChange(ctx: StorageContext, bundle: BundleId, change: ChangeId, meta: ChangeMeta, options?: RevertOptions): Promise<AppliedChange>;

  /** Everything needed to rebuild the bundle elsewhere (spec 10, rule 8). */
  export(ctx: StorageContext, bundle: BundleId): Promise<BundleExport>;
}
