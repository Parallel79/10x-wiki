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
  /** cloneAccess works: a short-lived, read-only way for git to fetch a bundle's whole history (S7). */
  readonly clones: boolean;
}

/**
 * What a bundle is for (docs/SKILLS-BANK.md 6.1, D131). Absent: a memory
 * bank. "skills": the install's skills bank. Set when the bundle is created,
 * never changed; storage keeps it and gives it back.
 */
export type BundleKind = "skills";
export const BUNDLE_KINDS: readonly BundleKind[] = ["skills"];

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
  /** Absent for a memory bank (D131). */
  readonly kind?: BundleKind;
}

export interface NewBundle {
  readonly name: string;
  readonly description: string;
  readonly audience: string;
  readonly personal?: boolean;
  /**
   * Principal id of the owner. Default: the caller. Set when a bundle is
   * restored from a download (S7), so a personal bundle keeps its owner.
   */
  readonly owner?: string;
  /** Set only by core, for the skills bank (D131). */
  readonly kind?: BundleKind;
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

/** How a change came in: an AI app, the web app, a scheduled task, or the Obsidian plugin's sync API (plugin spec S-5). */
export type Trigger = "ai" | "web" | "scheduled" | "obsidian";
export const TRIGGERS: readonly Trigger[] = ["ai", "web", "scheduled", "obsidian"];

/**
 * What a change is (spec 6, D85). Set by core only, never read from the
 * caller's summary: a save is "save" or "sync"; the others are made by core.
 * The skills bank's own (D134): a draft saved or discarded, a draft sent
 * back, a publish, a rollback and a retire.
 */
export type ChangeKind = "save" | "sync" | "undo" | "remove" | "members" | "restore" | "draft" | "review" | "publish" | "rollback" | "retire";
export const CHANGE_KINDS: readonly ChangeKind[] = ["save", "sync", "undo", "remove", "members", "restore", "draft", "review", "publish", "rollback", "retire"];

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
  /** The caller's words. Shown, never parsed (D85). */
  readonly summary: string;
  /**
   * Set by core on every change since D85; storage keeps it and gives it
   * back. Absent on older changes: read those with core's changeKind.
   */
  readonly kind?: ChangeKind;
  /**
   * For trigger "obsidian": the device's label, such as "Obsidian on Ana's
   * MacBook" (plugin spec S-5). Shown, never parsed. Absent otherwise.
   */
  readonly device?: string;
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

/**
 * One bundle as it stands at one change, for "Download everything" (spec
 * 10, rule 8). Files are read one at a time, so a large bundle is never
 * held in memory whole. History is not included: the clone link gives it.
 */
export interface BundleExport {
  readonly bundle: BundleInfo;
  /** The change this snapshot is at; null for a bundle nothing was ever saved to. */
  readonly at: ChangeId | null;
  /** How many files files() will give. */
  readonly count: number;
  /** Every file at that change, pages and raw/ alike, sorted by path. Later changes don't show. */
  files(): AsyncIterable<Page>;
}

/** A short-lived, read-only credential for git to fetch one bundle with its history (S7). */
export interface CloneAccess {
  /** The git remote address. Holds no credential. */
  readonly remote: string;
  /** Sent by git as a Bearer header, never in an address. */
  readonly token: string;
  /** ISO 8601. */
  readonly expiresAt: string;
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

  /** The bundle's current files, read from one snapshot (spec 10, rule 8). */
  export(ctx: StorageContext, bundle: BundleId): Promise<BundleExport>;

  /**
   * A read-only credential for git that ends after `seconds` (S7). Throws
   * unsupported when capabilities.clones is false. Not stored anywhere.
   */
  cloneAccess(ctx: StorageContext, bundle: BundleId, seconds: number): Promise<CloneAccess>;

  /**
   * The doctor's storage check (S8): save a small file somewhere that is not
   * a bundle, and read it back. Throws AdapterError unavailable if storage
   * can't save. Never adds, changes or lists a bundle.
   */
  selfTest(ctx: StorageContext): Promise<void>;
}
