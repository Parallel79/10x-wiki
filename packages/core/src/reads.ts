/**
 * Read counts for the brief's most-read line (docs/RAW-SEARCH.md 6.10, R4).
 *
 * A page read through MCP `read` or viewed in the web app adds 1 to the row
 * (path, day) in its bundle's search index. Nothing says who read it, and
 * nothing is finer than the day. Only memory/ pages are counted: never
 * raw/, the index or the log. Rows older than READ_DAYS go as new ones are
 * written. A count that fails never fails the read.
 */
import type { BundleId } from "@10x-wiki/interfaces";
import { isPage } from "./pages";
import type { WikiDeps } from "./wiki";

/** Days of reads the brief looks back over, and keeps. */
export const READ_DAYS = 30;
/** Most-read pages per bundle in the brief, at most. */
export const BRIEF_MOST_READ = 3;

const DAY = 24 * 3600 * 1000;
const today = (deps: WikiDeps) => (deps.now ?? (() => new Date()))();
/** The UTC day, as YYYY-MM-DD. */
export const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
/** The first day of the READ_DAYS window that ends today. */
export const firstReadDay = (d: Date): string => dayOf(new Date(d.getTime() - (READ_DAYS - 1) * DAY));

/** Counts one read of a page. Never throws. */
export async function countRead(deps: WikiDeps, bundle: BundleId, path: string): Promise<void> {
  const reads = deps.search.reads;
  if (!reads || !isPage(path)) return;
  const now = today(deps);
  try {
    await reads.countRead(bundle, path, dayOf(now), firstReadDay(now));
  } catch {
    // A count is a hint for the brief: losing one never matters more than the read.
  }
}

/** Paths read most in the window, most first; empty when this search keeps no counts or they can't be read. */
export async function mostRead(deps: WikiDeps, bundle: BundleId, limit: number): Promise<string[]> {
  const reads = deps.search.reads;
  if (!reads) return [];
  return reads.mostRead(bundle, firstReadDay(today(deps)), limit).catch(() => []);
}
