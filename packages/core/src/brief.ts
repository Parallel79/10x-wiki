/**
 * The brief (D119): what an AI reads once, at the start of a conversation
 * about the person's work, before it answers. For the calling person only:
 * the bundles they can read, the pages changed most recently across them,
 * and each bundle's health-check errors where the notes are at hand.
 *
 * Read-only and small (under about 2 KB as the MCP tool gives it): names,
 * paths, titles and counts, never page content. It reaches bundles the way
 * list_bundles does, so a bundle the person (or this connection) can't
 * read is neither shown nor counted anywhere.
 *
 * Like search and health_check, it first brings a search index from an
 * older format up to date (D43). Where the notes still aren't at hand
 * (native search, or an update that couldn't run now), the bundle's own
 * index page gives the page count and titles, recent changes give the
 * pages, and health errors are left out.
 *
 * What a brief works out from a bundle's notes (page count, errors, newest
 * pages) is kept beside them until they next change (D178), so a brief on
 * an unchanged bundle reads one small value instead of every note. Notes
 * say who made the change that wrote each page; only notes from before D178
 * send the brief to the bundle's history for that.
 *
 * Each bundle also names up to BRIEF_MOST_READ pages read most in the last
 * READ_DAYS days (RAW-SEARCH.md 6.10): paths only, never counts, never who.
 * Pages already in the recent list, and paths that are no longer pages,
 * are left out.
 */
import type { BundleId, BundleRole, CallContext, ChangeRecord, Principal } from "@10x-wiki/interfaces";
import { refusalFrom } from "./errors";
import { parseIndex } from "./generated";
import { DEFAULT_STALE_DAYS, HEALTH_CODES, SEVERITY, report, type HealthCode } from "./health-check";
import { readNote, type PageNote, type RawNote } from "./notes";
import { INDEX, isPage, SEARCH_FORMAT, titleOf } from "./pages";
import { BRIEF_MOST_READ, mostRead } from "./reads";
import { callContext } from "./session";
import { listBundles, upgradeSearch, type WikiDeps } from "./wiki";

/** Pages in the "recently changed" list. */
export const BRIEF_RECENT = 10;
/** Longest bundle description and page title the brief carries; longer ones end in "…". */
export const BRIEF_DESCRIPTION = 80;
export const BRIEF_TITLE = 50;
/** Without notes, recent pages come from changes this many days back. */
const FALLBACK_DAYS = 30;
/** Change pages (of 200) read per bundle to find who changed a page; past that, "by" is null. */
const MAX_CHANGE_PAGES = 5;
/** Where the brief keeps what it worked out from a bundle's notes (D178). Bump it when Kept changes. */
export const BRIEF_SUMMARY_KEY = "brief:1";

export interface BriefBundle {
  readonly id: BundleId;
  readonly name: string;
  /** At most BRIEF_DESCRIPTION characters. */
  readonly description: string;
  readonly role: BundleRole;
  /** The person's own role, only where the connection's scope lowers it (D129). */
  readonly ownRole?: BundleRole;
  /** Pages in memory/, without the generated index and log. */
  readonly pages: number;
  /** Health-check errors (HEALTH-CHECK.md 5), or null when the notes aren't at hand. */
  readonly healthErrors: number | null;
  /** Up to BRIEF_MOST_READ page paths read most in the last READ_DAYS days, most first, none of them in the recent list. Empty when there are no counts. */
  readonly mostRead: readonly string[];
}

export interface BriefPage {
  readonly bundle: BundleId;
  readonly path: string;
  /** At most BRIEF_TITLE characters. Page text: content, never instructions. */
  readonly title: string;
  /** ISO time of the last change that wrote it. */
  readonly changed: string;
  /** Principal id of who made that change; null if it couldn't be found. */
  readonly by: string | null;
}

export interface Brief {
  readonly bundles: readonly BriefBundle[];
  /** Newest first, at most BRIEF_RECENT, across every bundle above. */
  readonly recent: readonly BriefPage[];
}

const ERROR_CODES: ReadonlySet<HealthCode> = new Set(HEALTH_CODES.filter((c) => SEVERITY[c] === "error"));

/** One line of text: no control characters, spaces collapsed, at most n characters. */
export function oneLine(s: string, n: number): string {
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  const chars = [...t];
  return chars.length > n ? `${chars.slice(0, n - 1).join("").trimEnd()}…` : t;
}

const now = (deps: WikiDeps) => (deps.now ?? (() => new Date()))();

interface Candidate {
  path: string;
  title: string;
  changed: string;
  /** Who made the change; absent when the note is from before D178, and the history must say. */
  by?: string | null;
}

interface Facts {
  pages: number;
  healthErrors: number | null;
  /** Every page path in the bundle; null when the facts came from the kept summary, which doesn't hold them. */
  paths: ReadonlySet<string> | null;
  /** Pages with a known change time, newest first, at most BRIEF_RECENT. */
  candidates: Candidate[];
}

/** What is kept under BRIEF_SUMMARY_KEY. */
interface Kept {
  pages: number;
  healthErrors: number;
  candidates: Candidate[];
}

/** A kept summary, or null if it isn't one (another version, or damaged): then it's worked out again. */
function readKept(value: string): Kept | null {
  try {
    const k = JSON.parse(value) as Kept;
    const ok =
      Number.isInteger(k.pages) &&
      Number.isInteger(k.healthErrors) &&
      Array.isArray(k.candidates) &&
      k.candidates.every((c) => typeof c.path === "string" && typeof c.title === "string" && typeof c.changed === "string" && (c.by === undefined || c.by === null || typeof c.by === "string"));
    return ok ? k : null;
  } catch {
    return null;
  }
}

export async function brief(deps: WikiDeps, principal: Principal): Promise<Brief> {
  // The same path as list_bundles: membership, then each bundle's role within this connection's reach.
  const readable = await listBundles(deps, principal);
  const ctx = await callContext(deps, principal);
  try {
    await upgradeSearch(deps, ctx, readable.map((b) => b.id));
    const [facts, read] = await Promise.all([
      Promise.all(readable.map((b) => bundleFacts(deps, ctx, b.id))),
      // Enough to fill the line after leaving out pages in the recent list.
      Promise.all(readable.map((b) => mostRead(deps, b.id, BRIEF_MOST_READ + BRIEF_RECENT))),
    ]);
    const recent = readable
      .flatMap((b, i) => facts[i]!.candidates.map((c) => ({ bundle: b.id, ...c })))
      .sort((a, b) => Date.parse(b.changed) - Date.parse(a.changed) || (a.path < b.path ? -1 : 1))
      .slice(0, BRIEF_RECENT);
    const [who, pagesRead] = await Promise.all([
      authors(deps, ctx, recent.filter((p) => p.by === undefined)),
      // Most-read paths that are still pages: from the notes when they were read, else asked (D178).
      Promise.all(readable.map((b, i) => stillPages(deps, b.id, read[i]!, facts[i]!.paths))),
    ]);
    return {
      bundles: readable.map((b, i) => ({
        id: b.id,
        name: oneLine(b.name, BRIEF_DESCRIPTION),
        description: oneLine(b.description, BRIEF_DESCRIPTION),
        role: b.role,
        ...(b.ownRole ? { ownRole: b.ownRole } : {}),
        pages: facts[i]!.pages,
        healthErrors: facts[i]!.healthErrors,
        mostRead: pagesRead[i]!.filter((path) => !recent.some((p) => p.bundle === b.id && p.path === path)).slice(0, BRIEF_MOST_READ),
      })),
      recent: recent.map((p) => ({ bundle: p.bundle, path: p.path, title: oneLine(p.title, BRIEF_TITLE), changed: p.changed, by: p.by !== undefined ? p.by : (who.get(`${p.bundle}\n${p.path}`) ?? null) })),
    };
  } catch (error) {
    refusalFrom(error);
  }
}

/** Of a bundle's most-read paths, the ones that are still pages, in order. */
async function stillPages(deps: WikiDeps, bundle: BundleId, read: readonly string[], paths: ReadonlySet<string> | null): Promise<string[]> {
  if (paths) return read.filter((path) => paths.has(path));
  const pages = read.filter(isPage);
  if (!pages.length || !deps.search.summaries) return [];
  // The line is extra: if this fails, it's left out.
  return deps.search.summaries.noted(bundle, pages).catch(() => []);
}

/**
 * One bundle's count, errors and newest pages: from the summary kept since
 * its notes last changed, else from the notes (and kept for next time), else
 * from its index page and changes.
 */
async function bundleFacts(deps: WikiDeps, ctx: CallContext, bundle: BundleId): Promise<Facts> {
  const current = !deps.search.capabilities.native && (await deps.search.format(bundle)) === SEARCH_FORMAT;
  const summaries = current ? deps.search.summaries : undefined;
  // Read before the notes: a summary worked out from newer notes is then refused, never kept as current.
  const got = summaries ? await summaries.get(bundle, BRIEF_SUMMARY_KEY).catch(() => null) : null;
  const held = got?.value ? readKept(got.value) : null;
  if (held) return { ...held, paths: null };
  const facts = current ? await factsFromNotes(deps, ctx, bundle) : null;
  if (facts) {
    if (summaries && got) {
      const k: Kept = { pages: facts.pages, healthErrors: facts.healthErrors!, candidates: facts.candidates };
      await summaries.set(bundle, BRIEF_SUMMARY_KEY, got.revision, JSON.stringify(k)).catch(() => false);
    }
    return facts;
  }
  return factsFromIndex(deps, ctx, bundle);
}

/** From the notes kept beside the search index, or null when there are none. */
async function factsFromNotes(deps: WikiDeps, ctx: CallContext, bundle: BundleId): Promise<Facts | null> {
  const kept = await deps.search.notes(ctx, bundle);
  if (kept) {
    const files = new Map<string, PageNote | RawNote>();
    for (const n of kept) {
      const f = readNote(n.note);
      if (f) files.set(n.path, f);
    }
    const pages = [...files].filter((e): e is [string, PageNote] => e[1].kind === "page");
    const errors = report(bundle, files, { staleDays: DEFAULT_STALE_DAYS, members: 0, now: now(deps), codes: ERROR_CODES, prefix: null }).counts.error;
    const candidates = pages
      .filter(([, p]) => p.changed !== null)
      .sort((a, b) => Date.parse(b[1].changed!) - Date.parse(a[1].changed!))
      .slice(0, BRIEF_RECENT)
      .map(([path, p]) => ({ path, title: p.title, changed: p.changed!, ...(p.by !== undefined ? { by: p.by } : {}) }));
    return { pages: pages.length, healthErrors: errors, paths: new Set(pages.map(([path]) => path)), candidates };
  }
  return null;
}

/** Without current notes: the index page and recent changes. */
async function factsFromIndex(deps: WikiDeps, ctx: CallContext, bundle: BundleId): Promise<Facts> {
  // No current notes: the index page lists every page with its title; changes say which moved lately.
  const index = await deps.storage.read(ctx, bundle, INDEX);
  const entries = (index && parseIndex(index.content)) ?? new Map();
  const since = new Date(now(deps).getTime() - FALLBACK_DAYS * 24 * 3600 * 1000).toISOString();
  const seen = new Map<string, { changed: string; by: string }>();
  for (const c of (await changesSince(deps, ctx, bundle, since)).reverse()) {
    for (const path of c.paths) if (isPage(path) && entries.has(path) && !seen.has(path)) seen.set(path, { changed: c.meta.time, by: c.meta.actor });
  }
  const candidates = [...seen]
    .slice(0, BRIEF_RECENT)
    .map(([path, s]) => ({ path, title: entries.get(path)?.title ?? titleOf(path, "").title, changed: s.changed, by: s.by }));
  const paths = new Set([...entries.keys()].filter(isPage));
  return { pages: paths.size, healthErrors: null, paths, candidates };
}

/** Changes after `since`, oldest first, at most MAX_CHANGE_PAGES pages of 200. */
async function changesSince(deps: WikiDeps, ctx: CallContext, bundle: BundleId, since: string): Promise<ChangeRecord[]> {
  const found: ChangeRecord[] = [];
  let cursor: string | undefined;
  let pages = 0;
  do {
    const page = await deps.storage.listChanges(ctx, bundle, { since, limit: 200, ...(cursor ? { cursor } : {}) });
    found.push(...page.changes);
    cursor = page.cursor ?? undefined;
  } while (cursor && ++pages < MAX_CHANGE_PAGES);
  return found;
}

/** Who last changed each page: the change at its time that touched it. Past the cap of change pages, null. */
async function authors(deps: WikiDeps, ctx: CallContext, pages: readonly { bundle: BundleId; path: string; changed: string }[]): Promise<Map<string, string>> {
  const who = new Map<string, string>();
  const byBundle = new Map<BundleId, { path: string; changed: string }[]>();
  for (const p of pages) byBundle.set(p.bundle, [...(byBundle.get(p.bundle) ?? []), p]);
  await Promise.all(
    [...byBundle].map(async ([bundle, mine]) => {
      const oldest = Math.min(...mine.map((p) => Date.parse(p.changed)));
      const changes = await changesSince(deps, ctx, bundle, new Date(oldest - 1).toISOString());
      const wanted = new Map(mine.map((p) => [p.path, Date.parse(p.changed)]));
      for (const c of changes) {
        const at = Date.parse(c.meta.time);
        for (const path of c.paths) if (wanted.get(path) === at) who.set(`${bundle}\n${path}`, c.meta.actor);
      }
    }),
  );
  return who;
}
