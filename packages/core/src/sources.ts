/**
 * The text of a raw/ source as the source search keeps it (docs/RAW-SEARCH.md
 * 6.1, D123). Core prepares it; search stores what it is given and never
 * parses or cleans anything (spec 2.2).
 *
 * Hidden characters are marked (⟨U+200B⟩, as the web source view shows them,
 * D88) before anything is indexed, so no passage, snippet or title can carry
 * one. The whole source is kept, up to the 5 MB source cap counted in marked
 * characters, cut into passages: every word of a query must match within one
 * passage, so a long transcript doesn't match everything.
 *
 * Every step is linear in the text (security review ST1, ST2): sources are
 * untrusted, and up to 5 MB each.
 */
import type { BundleId, Revision, Search } from "@10x-wiki/interfaces";
import { isRaw, MAX_RAW_BYTES, showHidden, titleOf, utf8Length } from "./pages";

/**
 * The version of sourceText. Change it whenever what gets indexed changes:
 * a source index built with another version is cleared, then filled again
 * by the catch-up at its next search.
 */
export const SOURCE_FORMAT = 1;

/** The most of a source indexed, in characters after marking (D123: the 5 MB cap). */
export const MAX_SOURCE_CHARS = MAX_RAW_BYTES;
/** Longest passage, in characters. A passage ends at a blank line or line end in its second half when it can. */
export const MAX_PASSAGE = 2000;
/** Longest title kept for a source. */
export const MAX_SOURCE_TITLE = 120;
/** The title is read from at most this much of the start of a source. */
const TITLE_INPUT = 64 * 1024;

/** Results (D123): 10 by default, at most 20, at most 3 passages from one source; snippets at most 400 characters. */
export const SOURCE_RESULTS = 10;
export const MAX_SOURCE_RESULTS = 20;
export const PER_SOURCE = 3;
export const MAX_SOURCE_SNIPPET = 400;

export interface SourceText {
  readonly title: string;
  readonly passages: string[];
  /** The file's size in UTF-8 bytes. */
  readonly bytes: number;
  /** True if only the first MAX_SOURCE_CHARS (marked) were kept. */
  readonly truncated: boolean;
}

/** Text on one line, without control characters, at most n characters, ending in … when cut. */
export function oneLineOf(s: string, n: number): string {
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  let cut = n - 1;
  if (/[\ud800-\udbff]/.test(t[cut - 1]!)) cut--; // don't split a surrogate pair
  return `${t.slice(0, cut).trimEnd()}…`;
}

/** What the source search keeps of a file in raw/. */
export function sourceText(path: string, content: string): SourceText {
  const { marked, truncated } = markedStart(content);
  const kept = cutAt(marked, MAX_SOURCE_CHARS);
  const title = oneLineOf(showHidden(titleOf(path, cutAt(content, TITLE_INPUT)).title), MAX_SOURCE_TITLE);
  return { title, passages: passages(kept), bytes: utf8Length(content), truncated };
}

/** Characters marked per step: a mark is at most ten times what it marks, so a step adds at most 640 K characters. */
const MARK_STEP = 64 * 1024;

/**
 * The start of the text with hidden characters marked, until it reaches
 * MAX_SOURCE_CHARS. Marked a slice at a time, so a file of nothing but
 * zero-width characters never becomes a string ten times its size. A slice
 * ends at a line break in its second half when there is one: a flag or a
 * joiner (the fair uses showHidden keeps) never spans a line.
 */
function markedStart(content: string): { marked: string; truncated: boolean } {
  const out: string[] = [];
  let length = 0;
  let at = 0;
  while (at < content.length && length <= MAX_SOURCE_CHARS) {
    let end = Math.min(at + MARK_STEP, content.length);
    if (end < content.length) {
      const line = content.slice(at + MARK_STEP / 2, end).lastIndexOf("\n");
      if (line >= 0) end = at + MARK_STEP / 2 + line + 1;
      else if (/[\ud800-\udbff]/.test(content[end - 1]!)) end--;
    }
    const piece = showHidden(content.slice(at, end));
    out.push(piece);
    length += piece.length;
    at = end;
  }
  return { marked: out.join(""), truncated: at < content.length || length > MAX_SOURCE_CHARS };
}

/** The first n characters, or one fewer so a surrogate pair isn't split. */
function cutAt(text: string, n: number): string {
  if (text.length <= n) return text;
  return text.slice(0, /[\ud800-\udbff]/.test(text[n - 1]!) ? n - 1 : n);
}

/**
 * The text cut into passages of at most MAX_PASSAGE characters. A passage
 * ends after the last blank line in its second half, else after the last
 * line break there, else at MAX_PASSAGE (never inside a surrogate pair).
 * Only that second half is ever searched for a break, so the whole cut is
 * linear. Passages with nothing but white space are left out.
 */
export function passages(text: string): string[] {
  const out: string[] = [];
  const half = MAX_PASSAGE / 2;
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + MAX_PASSAGE, text.length);
    if (end < text.length) {
      const tail = text.slice(start + half, end);
      const blank = tail.lastIndexOf("\n\n");
      const line = blank >= 0 ? blank : tail.lastIndexOf("\n");
      if (line >= 0) end = start + half + line + (blank >= 0 ? 2 : 1);
      else if (/[\ud800-\udbff]/.test(text[end - 1]!)) end--;
    }
    const passage = text.slice(start, end);
    if (/\S/.test(passage)) out.push(passage);
    start = end;
  }
  return out;
}

/** A snippet as results give it: white space folded, at most MAX_SOURCE_SNIPPET characters. */
export const snippetOf = (snippet: string): string => oneLineOf(snippet, MAX_SOURCE_SNIPPET);

/**
 * Brings the source index in step with a change just applied (RAW-SEARCH.md
 * 6.4): raw/ files it wrote are indexed, raw/ files it deleted are dropped.
 * Never fails the change: whatever this misses, the catch-up at the next
 * source search repairs, and its filter keeps a removed source out of
 * results meanwhile (6.5). An index of another format is left to the
 * catch-up, which clears and refills it.
 */
export async function updateSources(
  search: Search,
  bundle: BundleId,
  files: readonly { path: string; content: string | null }[],
  revisions: Readonly<Record<string, Revision | null>>,
): Promise<void> {
  const sources = search.sources;
  const raw = files.filter((f) => isRaw(f.path));
  if (!sources || raw.length === 0) return;
  try {
    if ((await sources.format(bundle)) !== SOURCE_FORMAT) return;
    const upserts = raw.flatMap((f) => {
      const revision = revisions[f.path];
      return f.content !== null && revision ? [{ path: f.path, revision, ...sourceText(f.path, f.content) }] : [];
    });
    const deletes = raw.filter((f) => f.content === null).map((f) => f.path);
    await sources.index({ bundle, upserts, deletes });
  } catch {
    // Repaired by the catch-up at the next source search.
  }
}

/** Empties a bundle's source index at the current format: the catch-up fills it from storage (a restore, 6.4). */
export async function clearSources(search: Search, bundle: BundleId): Promise<void> {
  await search.sources?.index({ bundle, upserts: [], deletes: [], replace: true, format: SOURCE_FORMAT }).catch(() => undefined);
}
