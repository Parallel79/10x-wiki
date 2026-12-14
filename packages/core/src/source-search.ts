/**
 * Searching raw/ sources (docs/RAW-SEARCH.md, D121–D123): the fallback when
 * the pages don't answer. Contributors and admins, by their own role, through
 * a connection that may read the bundle (D121). Short snippets only, never a
 * whole file; hidden characters were marked when the text was indexed.
 *
 * Before answering, each bundle's index is checked against storage's raw/
 * listing (6.5, F21 for sources): a hit is returned only if storage still
 * has that source at that revision, so a removed source never shows, even
 * when an index update failed. What the listing and the index disagree on is
 * caught up under the bundle lock, a bounded amount per search.
 */
import type { BundleId, CallContext, Principal, Revision, SourceHit } from "@10x-wiki/interfaces";
import { authorise } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import { isRaw } from "./pages";
import { callContext } from "./session";
import { MAX_SOURCE_RESULTS, PER_SOURCE, SOURCE_FORMAT, SOURCE_RESULTS, snippetOf, sourceText } from "./sources";
import { listBundles, type WikiDeps } from "./wiki";

/** What one search may catch up, per bundle: about 8 MB of sources or 10 seconds, whichever comes first, and always one source. */
export const CATCH_UP = { bytes: 8 * 1024 * 1024, ms: 10_000 } as const;

export interface SourceSearchDeps extends WikiDeps {
  /** For tests: a smaller catch-up per search. */
  sourceCatchUp?: { bytes: number; ms: number };
}

export interface SourceResult {
  readonly bundle: BundleId;
  readonly path: string;
  readonly title: string;
  /** At most MAX_SOURCE_SNIPPET characters, on one line, hidden characters marked. */
  readonly snippet: string;
  /** Which passage, from 1, of how many. */
  readonly part: number;
  readonly parts: number;
  readonly bytes: number;
  readonly truncated: boolean;
}

export interface SourceResults {
  readonly results: SourceResult[];
  /** Bundles the person reads but may not search the sources of (a viewer there): their ids and names. */
  readonly notSearched: { id: BundleId; name: string }[];
  /** Sources in raw/ that aren't searchable yet, per bundle, while the index catches up. */
  readonly waiting: { bundle: BundleId; sources: number }[];
}

export async function searchSources(deps: SourceSearchDeps, principal: Principal, text: string, bundles?: readonly BundleId[], limit = SOURCE_RESULTS): Promise<SourceResults> {
  const ctx = await callContext(deps, principal);
  const sources = deps.search.sources;
  const notSearched: { id: BundleId; name: string }[] = [];
  let ids: BundleId[];
  if (bundles?.length) {
    // Each one named must pass, or nothing is searched: the same words as a read for a bundle out of reach.
    for (const bundle of new Set(bundles)) await authorise(deps, principal, null, bundle, "searchSources");
    ids = [...new Set(bundles)];
  } else {
    ids = [];
    for (const b of await listBundles(deps, principal)) {
      try {
        await authorise(deps, principal, null, b.id, "searchSources");
        ids.push(b.id);
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        notSearched.push({ id: b.id, name: b.name });
      }
    }
  }
  if (!sources) throw new Refused("unavailable", `Sources can't be searched on this storage. Read memory/index.md and the pages instead.`);
  const words = text.trim();
  try {
    const checked = await Promise.all(ids.map(async (bundle) => ({ bundle, ...(await catchUp(deps, ctx, bundle)) })));
    const current = new Map(checked.map((c) => [c.bundle, c.current]));
    const waiting = checked.filter((c) => c.waiting > 0).map((c) => ({ bundle: c.bundle, sources: c.waiting }));
    // An index still at another format holds text made another way: not searched until it is cleared.
    const usable = checked.filter((c) => c.usable).map((c) => c.bundle);
    if (!words || usable.length === 0) return { results: [], notSearched, waiting };
    const max = Math.min(Math.max(Math.floor(limit), 1), MAX_SOURCE_RESULTS);
    // Ask for more than needed: hits storage no longer has are dropped below.
    const hits = await sources.query(ctx, words, usable, MAX_SOURCE_RESULTS * 2, PER_SOURCE);
    const results = hits
      .filter((h) => current.get(h.bundle)?.get(h.path) === h.revision)
      .slice(0, max)
      .map(shown);
    return { results, notSearched, waiting };
  } catch (error) {
    refusalFrom(error);
  }
}

const shown = (h: SourceHit): SourceResult => ({
  bundle: h.bundle,
  path: h.path,
  title: h.title,
  snippet: snippetOf(h.snippet),
  part: h.part,
  parts: h.parts,
  bytes: h.bytes,
  truncated: h.truncated,
});

/**
 * Compares the bundle's source index with storage's raw/ listing, and
 * brings it closer: drops what storage no longer has, indexes what it lacks
 * or has at another revision, a bounded amount at a time, under the bundle
 * lock. If the lock is busy or anything fails, the search goes on with the
 * index as it is; the listing still decides what may be returned.
 */
async function catchUp(deps: SourceSearchDeps, ctx: CallContext, bundle: BundleId): Promise<{ current: Map<string, Revision>; waiting: number; usable: boolean }> {
  const sources = deps.search.sources!;
  const listing = async () => new Map((await deps.storage.list(ctx, bundle, "raw/")).filter((r) => isRaw(r.path)).map((r) => [r.path, r.revision] as const));
  const indexed = async () => new Map((await sources.files(bundle)).map((f) => [f.path, f.revision] as const));
  const behind = (now: Map<string, Revision>, have: Map<string, Revision>) => [...now].filter(([path, revision]) => have.get(path) !== revision).map(([path]) => path);
  const gone = (now: Map<string, Revision>, have: Map<string, Revision>) => [...have.keys()].filter((path) => !now.has(path));

  let current = await listing();
  let usable = (await sources.format(bundle)) === SOURCE_FORMAT;
  let have = usable ? await indexed() : new Map<string, Revision>();
  if (usable && behind(current, have).length === 0 && gone(current, have).length === 0) return { current, waiting: 0, usable };

  const budget = deps.sourceCatchUp ?? CATCH_UP;
  try {
    await deps.coordination.withBundleLock(
      bundle,
      async () => {
        // Inside the lock nothing can be filed or removed: read both again.
        current = await listing();
        if ((await sources.format(bundle)) !== SOURCE_FORMAT) await sources.index({ bundle, upserts: [], deletes: [], replace: true, format: SOURCE_FORMAT });
        usable = true;
        have = await indexed();
        const drop = gone(current, have);
        if (drop.length) await sources.index({ bundle, upserts: [], deletes: drop });
        for (const path of drop) have.delete(path);
        const started = Date.now();
        let bytes = 0;
        for (const path of behind(current, have)) {
          if (bytes > 0 && (bytes >= budget.bytes || Date.now() - started >= budget.ms)) break;
          const file = await deps.storage.read(ctx, bundle, path);
          if (!file) continue;
          const text = sourceText(path, file.content);
          await sources.index({ bundle, upserts: [{ path, revision: file.revision, ...text }], deletes: [] });
          have.set(path, file.revision);
          current.set(path, file.revision);
          bytes += Math.max(text.bytes, 1);
        }
      },
      { waitMs: 2000 },
    );
  } catch {
    // Busy or failing: search what is there. The listing still filters the hits.
  }
  return { current, waiting: behind(current, have).length, usable };
}
