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
  /** Title and content are extracted by core: content is the page's plain text, no frontmatter. Search never parses markdown. */
  readonly upserts: readonly { readonly path: string; readonly title: string; readonly content: string }[];
  readonly deletes: readonly string[];
  /** Drop everything indexed for the bundle first (rebuild from storage). */
  readonly replace?: boolean;
  /**
   * With replace: the version of core's text extraction the rebuild used.
   * Search keeps it for format(); an update without replace leaves it as it
   * was. A replace without it clears it.
   */
  readonly format?: number;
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
  /** Pages in `bundles` matching every word of `text`, best first. */
  query(ctx: StorageContext, text: string, bundles: readonly BundleId[], limit?: number): Promise<SearchHit[]>;
}
