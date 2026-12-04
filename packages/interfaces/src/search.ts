/**
 * Search interface (spec 2.2). Our own rebuildable index, or a backend's
 * native search. Never returns anything from a bundle the caller did not
 * name: core passes only bundles the person may read.
 */
import type { BundleId, ChangeId } from "./common";
import type { StorageContext } from "./storage";

export interface SearchCapabilities {
  /** Backed by the storage's own search (Drive full text) rather than our index. */
  readonly native: boolean;
}

export interface IndexUpdate {
  readonly bundle: BundleId;
  /** The change this reflects; null for a rebuild. */
  readonly changeId: ChangeId | null;
  /** Title is extracted by core; search never parses markdown. */
  readonly upserts: readonly { readonly path: string; readonly title: string; readonly content: string }[];
  readonly deletes: readonly string[];
  /** Drop everything indexed for the bundle first (rebuild from storage). */
  readonly replace?: boolean;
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
  /** Pages in `bundles` matching every word of `text`, best first. */
  query(ctx: StorageContext, text: string, bundles: readonly BundleId[], limit?: number): Promise<SearchHit[]>;
}
