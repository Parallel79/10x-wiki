/**
 * What core keeps about each file for health-check (D103), captured when the
 * file is saved and kept beside the search index (Search notes), so a report
 * reads one small record per file instead of every page.
 *
 * A note holds facts read from the file, never a verdict: links as written,
 * frontmatter facts, size, when it last changed. The checks resolve links and
 * decide what is wrong when the report is made, against the whole bundle.
 */
import type { BundleId, CallContext, Storage } from "@10x-wiki/interfaces";
import { readFrontmatter, type Value } from "./frontmatter";
import { pageLinks } from "./links";
import { citedSources, isPage, isRaw, titleOf, utf8Length } from "./pages";

/** Changes with the shape of a note: bump it, and SEARCH_FORMAT with it, so every index is rebuilt. */
export const NOTE_VERSION = 1;

/** Links kept per page. A page with more has the rest left unchecked, and the note says how many. */
export const MAX_NOTE_LINKS = 500;

/** Keys only the 10x page format uses: a page with any of them follows the format (H-D4). */
const FORMAT_KEYS = ["type", "sources", "origin", "generated"] as const;
/** What a page that follows the format must have (HEALTH-CHECK.md 5, missing-field). */
export const REQUIRED_KEYS = ["title", "description", "type", "sources"] as const;

export interface PageNote {
  readonly kind: "page";
  readonly v: number;
  /** ISO time of the last change that wrote it; null when unknown. */
  readonly changed: string | null;
  /** Principal id of who made that change, for the brief (D178); null when unknown. Absent in notes made before D178. */
  readonly by?: string | null;
  readonly bytes: number;
  readonly title: string;
  readonly frontmatter: "none" | "ok" | "bad";
  /** Why the frontmatter doesn't parse, for "bad". */
  readonly why?: string;
  /** Follows the 10x page format. */
  readonly format: boolean;
  /** Required keys a format page lacks. */
  readonly missing: readonly string[];
  /** Characters in the description; 0 when there is none. */
  readonly description: number;
  readonly aliases: readonly string[];
  /** raw/ and memory/ paths its frontmatter sources name. */
  readonly sources: readonly string[];
  /** [[wikilinks]] as written. */
  readonly wiki: readonly string[];
  /** Ordinary link targets as written. */
  readonly links: readonly string[];
  /** Links past MAX_NOTE_LINKS, not kept. */
  readonly dropped: number;
  /** Its frontmatter's replaced_by, as written: a merged duplicate points at the page kept (H-Q1). */
  readonly replacedBy: string | null;
  /**
   * Its frontmatter's name, as Claude's memory files write it (`name: contact-dana`). Links that use
   * it don't resolve in Obsidian or here, but it says which page such a link meant (H5, D107).
   */
  readonly name: string | null;
}

export interface RawNote {
  readonly kind: "raw";
  readonly v: number;
  /** ISO time it was filed; null when unknown. */
  readonly changed: string | null;
}

export type FileFacts = PageNote | RawNote;

const text = (v: Value | undefined): v is string => typeof v === "string" && v.trim() !== "";
const filled = (v: Value | undefined) => (Array.isArray(v) ? v.some((x) => text(x)) : v !== undefined && (typeof v !== "string" || v.trim() !== "") && (typeof v !== "object" || Object.keys(v).length > 0));

/**
 * Why a frontmatter block wouldn't parse as YAML, or null. Only what any
 * YAML reader refuses: no closing ---, or a top-level line that is neither
 * a key, a list item, a comment nor indented (such as "key:value" or a line
 * of prose). YAML our reader doesn't follow (block text, nested maps) is fine.
 */
export function frontmatterProblem(content: string): string | null {
  const lines = (content.startsWith("﻿") ? content.slice(1) : content).split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  const end = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  if (end < 0) return "The frontmatter block at the top has no closing --- line.";
  for (let i = 1; i < end; i++) {
    const line = lines[i]!;
    if (line.trim() === "" || /^\s/.test(line) || line.startsWith("#") || /^-(\s|$)/.test(line)) continue;
    if (/^[^:#]*?:(\s|$)/.test(line) || /^"[^"]*"\s*:(\s|$)/.test(line) || /^'[^']*'\s*:(\s|$)/.test(line)) continue;
    return `Line ${i + 1} of the frontmatter isn't "key: value": ${JSON.stringify(line.length > 60 ? `${line.slice(0, 60)}…` : line)}.`;
  }
  return null;
}

export function pageFacts(path: string, content: string, changed: string | null, by?: string | null): PageNote {
  const problem = frontmatterProblem(content);
  const fm = problem ? null : readFrontmatter(content);
  const data = fm?.data ?? {};
  const format = FORMAT_KEYS.some((k) => k in data);
  const aliasValue = data.aliases ?? data.alias;
  const aliases = (Array.isArray(aliasValue) ? aliasValue : [aliasValue]).filter(text).map((a) => a.trim());
  const found = pageLinks(fm ? fm.body : problem ? content.replace(/^﻿?---.*$/m, "") : content);
  const total = found.wiki.length + found.markdown.length;
  const wiki = found.wiki.slice(0, MAX_NOTE_LINKS);
  const links = found.markdown.slice(0, MAX_NOTE_LINKS - wiki.length);
  return {
    kind: "page",
    v: NOTE_VERSION,
    changed,
    ...(by !== undefined ? { by } : {}),
    bytes: utf8Length(content),
    title: titleOf(path, content).title,
    frontmatter: problem ? "bad" : fm ? "ok" : "none",
    ...(problem ? { why: problem } : {}),
    format,
    missing: format ? REQUIRED_KEYS.filter((k) => !filled(data[k])) : [],
    description: text(data.description) ? [...data.description.trim()].length : 0,
    aliases,
    sources: citedSources(content),
    wiki,
    links,
    dropped: total - wiki.length - links.length,
    replacedBy: text(data.replaced_by) ? data.replaced_by.trim() : null,
    name: text(data.name) && data.name.trim().length <= 200 ? data.name.trim() : null,
  };
}

export const rawFacts = (changed: string | null): RawNote => ({ kind: "raw", v: NOTE_VERSION, changed });

/** The note for a file core is writing, or null for a file that gets none (index and log). */
export function noteFor(path: string, content: string, changed: string | null, by?: string | null): string | null {
  if (isPage(path)) return JSON.stringify(pageFacts(path, content, changed, by));
  if (isRaw(path)) return JSON.stringify(rawFacts(changed));
  return null;
}

export function readNote(note: string): FileFacts | null {
  try {
    const f = JSON.parse(note) as FileFacts;
    return f && f.v === NOTE_VERSION && (f.kind === "page" || f.kind === "raw") ? f : null;
  } catch {
    return null;
  }
}

/**
 * The time each file's note carries, from the bundle's history: when a
 * page last changed, and when a source was first filed. A source in raw/
 * never changes; removing it and undoing that brings back the same text,
 * so it keeps its first time. (A different file filed later under a
 * removed source's name keeps the first time too: rare, and accepted.)
 */
export async function changeTimes(storage: Storage, ctx: CallContext, bundle: BundleId): Promise<Map<string, string>> {
  return new Map([...(await changeFacts(storage, ctx, bundle))].map(([path, f]) => [path, f.time]));
}

/** As changeTimes, with who made each file's change (D178): the last one for a page, the first for a source. */
export async function changeFacts(storage: Storage, ctx: CallContext, bundle: BundleId): Promise<Map<string, { time: string; by: string }>> {
  const facts = new Map<string, { time: string; by: string }>();
  let cursor: string | undefined;
  do {
    const page = await storage.listChanges(ctx, bundle, { limit: 200, ...(cursor ? { cursor } : {}) });
    for (const c of page.changes) for (const p of c.paths) if (!isRaw(p) || !facts.has(p)) facts.set(p, { time: c.meta.time, by: c.meta.actor }); // oldest first
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return facts;
}

/** Pages read at once from storage (D177). */
const READ_BATCH = 20;

/**
 * Every page's content and every file's note, read from storage: for a
 * rebuild of the index, and for a report where search keeps no notes.
 */
export async function filesFromStorage(storage: Storage, ctx: CallContext, bundle: BundleId): Promise<{ pages: { path: string; content: string }[]; notes: { path: string; note: string }[] }> {
  const [refs, raws, times] = await Promise.all([storage.list(ctx, bundle, "memory/"), storage.list(ctx, bundle, "raw/"), changeFacts(storage, ctx, bundle)]);
  const paths = refs.map((r) => r.path).filter(isPage);
  const pages: { path: string; content: string }[] = [];
  for (let i = 0; i < paths.length; i += READ_BATCH) {
    const batch = await Promise.all(paths.slice(i, i + READ_BATCH).map((path) => storage.read(ctx, bundle, path)));
    for (const page of batch) if (page) pages.push({ path: page.path, content: page.content });
  }
  const notes = [
    ...pages.map((p) => ({ path: p.path, note: JSON.stringify(pageFacts(p.path, p.content, times.get(p.path)?.time ?? null, times.get(p.path)?.by ?? null)) })),
    ...raws.filter((r) => isRaw(r.path)).map((r) => ({ path: r.path, note: JSON.stringify(rawFacts(times.get(r.path)?.time ?? null)) })),
  ];
  return { pages, notes };
}
