/**
 * Search interface (spec 2.2). Our own rebuildable index, or a backend's
 * native search. Never returns anything from a bundle the caller did not
 * name: core passes only bundles the person may read.
 */
import type { BundleId, ChangeId, Revision } from "./common";
import type { StorageContext } from "./storage";

export interface SearchCapabilities {
  /** Backed by the storage's own search (Drive full text) rather than our index. */
  readonly native: boolean;
}

export interface IndexUpdate {
  readonly bundle: BundleId;
  /** The change this reflects; null for a rebuild. */
  readonly changeId: ChangeId | null;
  /** Title and content are extracted by core: content is the page's plain text, no frontmatter. Search never parses markdown. */
  readonly upserts: readonly { readonly path: string; readonly title: string; readonly content: string }[];
  /** Paths to drop, from the search and from the notes. */
  readonly deletes: readonly string[];
  /**
   * Notes core keeps per file for health-check (D103), pages and raw/ files
   * alike: set or replace each path's note. Opaque text written by core;
   * search never reads it, and a note never makes a file searchable. An
   * update without notes leaves every note as it was.
   */
  readonly notes?: readonly FileNote[];
  /** Drop everything indexed for the bundle first (rebuild from storage). Notes too. */
  readonly replace?: boolean;
  /**
   * With replace: the version of core's text extraction the rebuild used.
   * Search keeps it for format(); an update without replace leaves it as it
   * was. A replace without it clears it.
   */
  readonly format?: number;
}

export interface FileNote {
  readonly path: string;
  readonly note: string;
}

export interface SearchHit {
  readonly bundle: BundleId;
  readonly path: string;
  readonly title: string;
  /** Plain text around the match. */
  readonly snippet: string;
}

export interface Search {
  readonly capabilities: SearchCapabilities;
  /** spec: index(change). A no-op for native search. */
  index(update: IndexUpdate): Promise<void>;
  /**
   * The format given with this bundle's last replace, or null if there was
   * none. Core rebuilds an index whose format is not its own (D43). Native
   * search returns null and is never rebuilt.
   */
  format(bundle: BundleId): Promise<number | null>;
  /**
   * Every note kept for the bundle, sorted by path (D103). Null when this
   * search keeps none (native search): core then reads storage instead.
   */
  notes(ctx: StorageContext, bundle: BundleId): Promise<FileNote[] | null>;
  /** Pages in `bundles` matching every word of `text`, best first. */
  query(ctx: StorageContext, text: string, bundles: readonly BundleId[], limit?: number): Promise<SearchHit[]>;
  /**
   * The text of raw/ sources, in passages (docs/RAW-SEARCH.md, D126). Absent
   * when this search can't keep it (native search): core then searches no
   * sources. Kept apart from pages: a page replace never touches it, and
   * its own replace never touches pages or notes.
   */
  readonly sources?: SourceSearch;
  /**
   * How often each page was read, by day, for the brief's most-read line
   * (docs/RAW-SEARCH.md 6.10). Absent when this search can't keep it
   * (native search): core then leaves the line out. A page delete in
   * index() drops the page's rows; a replace keeps them.
   */
  readonly reads?: ReadCounts;
  /**
   * Values core works out from a bundle's notes, kept until the notes next
   * change (D178), such as the brief's page count, errors and newest pages.
   * Absent when this search keeps no notes (native search): core then works
   * them out every time.
   */
  readonly summaries?: NoteSummaries;
}

/**
 * Text core stores per bundle and key, tied to the notes' revision: any
 * index() of the bundle moves the revision on and drops every value. Search
 * never reads a value.
 */
export interface NoteSummaries {
  /** The notes' revision now, and the value stored under key at that revision, or null. */
  get(bundle: BundleId, key: string): Promise<{ readonly revision: string; readonly value: string | null }>;
  /** Stores value under key, only if the notes are still at revision (from get, before reading them). True if it was kept. */
  set(bundle: BundleId, key: string, revision: string, value: string): Promise<boolean>;
  /** Of `paths`, the ones the bundle keeps a note for, in the order given. */
  noted(bundle: BundleId, paths: readonly string[]): Promise<string[]>;
}

/** Read counts per page and day. Rows hold a path, a day and a count: never who read it, never a time finer than the day. */
export interface ReadCounts {
  /** Adds 1 to the row (path, day), and drops rows from before keepFrom. Days are YYYY-MM-DD (UTC). */
  countRead(bundle: BundleId, path: string, day: string, keepFrom: string): Promise<void>;
  /** Paths read most on or after sinceDay, most first, then by path: at most limit. Paths only, no counts. */
  mostRead(bundle: BundleId, sinceDay: string, limit: number): Promise<string[]>;
  /**
   * Each path's reads on or after sinceDay, summed over the days, sorted by
   * path (docs/SKILLS-BANK.md 6.8): for the skills bank's admins. Optional:
   * without it, no counts are shown.
   */
  counts?(bundle: BundleId, sinceDay: string): Promise<{ path: string; count: number }[]>;
}

/** One source as core prepared it: hidden characters already marked, cut into passages. Search stores it as it is. */
export interface SourceUpsert {
  readonly path: string;
  /** The storage revision this text was read at. */
  readonly revision: Revision;
  readonly title: string;
  /** In order. Every word of a query must match within one passage. */
  readonly passages: readonly string[];
  /** The file's size in UTF-8 bytes. */
  readonly bytes: number;
  /** True if core indexed only the start of it. */
  readonly truncated: boolean;
}

export interface SourceIndexUpdate {
  readonly bundle: BundleId;
  /** Set or replace each source, all its passages at once. */
  readonly upserts: readonly SourceUpsert[];
  /** Paths to drop. */
  readonly deletes: readonly string[];
  /** Drop every source of the bundle first. Pages and notes stay. */
  readonly replace?: boolean;
  /** With replace: the version of core's source text. A replace without it clears it. */
  readonly format?: number;
}

export interface IndexedSource {
  readonly path: string;
  readonly revision: Revision;
}

export interface SourceHit {
  readonly bundle: BundleId;
  readonly path: string;
  /** The revision the passage was indexed at: core returns it only if storage still has it. */
  readonly revision: Revision;
  readonly title: string;
  /** Text around the match, from one passage. */
  readonly snippet: string;
  /** Which passage, from 1, of how many. */
  readonly part: number;
  readonly parts: number;
  readonly bytes: number;
  readonly truncated: boolean;
}

export interface SourceSearch {
  index(update: SourceIndexUpdate): Promise<void>;
  /** Every source indexed for the bundle, sorted by path. */
  files(bundle: BundleId): Promise<IndexedSource[]>;
  /** The format given with the bundle's last source replace, or null. */
  format(bundle: BundleId): Promise<number | null>;
  /**
   * Passages in `bundles` matching every word of `text` (word starts count),
   * best first, at most `perSource` from any one source and `limit` in all.
   * Nothing in `text` is query syntax.
   */
  query(ctx: StorageContext, text: string, bundles: readonly BundleId[], limit: number, perSource: number): Promise<SourceHit[]>;
}
