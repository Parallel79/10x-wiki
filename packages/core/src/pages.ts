/**
 * Bundle layout and page format (spec 9; the 10x Brain bundle conventions,
 * served by get_guide("conventions")).
 *
 *   memory/            the wiki pages (markdown with frontmatter)
 *   memory/index.md    generated list of pages: never written by callers
 *   memory/log.md      generated list of changes: never written by callers
 *   raw/               sources as they arrived; read-only once filed
 */
import { readFrontmatter, type Value } from "./frontmatter";

export const INDEX = "memory/index.md";
export const LOG = "memory/log.md";
export const GENERATED: readonly string[] = [INDEX, LOG];

export const MAX_PAGE_BYTES = 256 * 1024;
export const MAX_RAW_BYTES = 5 * 1024 * 1024;
export const MAX_CHANGE_BYTES = 20 * 1024 * 1024;
export const MAX_PAGES_PER_CHANGE = 100;

export const isPage = (path: string) => path.startsWith("memory/") && path.endsWith(".md") && !GENERATED.includes(path);
export const isRaw = (path: string) => path.startsWith("raw/");

/** Why a path is not allowed, or null. */
export function pathProblem(path: string): string | null {
  if (path.length === 0 || path.length > 300) return "A path must be 1 to 300 characters.";
  if (/[\\\u0000-\u001f\u007f]/.test(path)) return "A path may not contain backslashes or control characters.";
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p === "." || p === ".." || p.startsWith("."))) {
    return "A path is folder names and a file name joined by '/', with no empty, '.' or '..' parts, and no hidden files.";
  }
  if (GENERATED.includes(path)) return `${path} is generated after every change. Don't write it.`;
  if (isRaw(path)) return parts.length >= 2 ? null : "A source goes inside raw/, for example raw/2026-12-04-board-call.md.";
  if (path.startsWith("memory/")) return path.endsWith(".md") ? null : "Wiki pages are markdown files ending in .md.";
  return "Pages go under memory/ and sources under raw/.";
}

const ORIGINS = ["sync", "save", "query"];
const GENERATORS = ["/sync", "/save", "/health-check"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SOURCE = /^(raw\/.+|memory\/.+\.md|session:\d{4}-\d{2}-\d{2})$/;

const text = (v: Value | undefined): v is string => typeof v === "string" && v.trim() !== "";

/** Longest frontmatter line a saved page may have (review ST2: a cap on what any parser meets). */
export const MAX_FRONTMATTER_LINE = 2048;

/** The lines between the frontmatter's --- lines (the caller knows there is a block). */
function frontmatterLines(content: string): string[] {
  const lines = content.split("\n");
  const end = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  return lines.slice(1, end < 0 ? lines.length : end);
}

/**
 * Problems with a wiki page's frontmatter (the conventions' "checks"), and
 * the sources it cites under raw/ or memory/, for the caller to check exist.
 */
export function pageProblems(path: string, content: string): { problems: string[]; sources: string[] } {
  const fm = readFrontmatter(content);
  if (!fm) return { problems: [`${path}: starts with no frontmatter (a block between --- lines).`], sources: [] };
  if (frontmatterLines(content).some((line) => line.length > MAX_FRONTMATTER_LINE)) {
    return { problems: [`${path}: a frontmatter line is over ${MAX_FRONTMATTER_LINE} characters. Put long lists one item per line.`], sources: [] };
  }
  const d = fm.data;
  const problems: string[] = [];
  for (const key of ["type", "title", "description"]) if (!text(d[key])) problems.push(`${path}: "${key}" is missing or empty.`);
  if (text(d.description) && d.description.length > 200) problems.push(`${path}: "description" is over 200 characters.`);

  const sources = Array.isArray(d.sources) ? d.sources : text(d.sources) ? [d.sources] : [];
  if (sources.length === 0) problems.push(`${path}: "sources" needs at least one entry.`);
  for (const s of sources) {
    if (!text(s) || !SOURCE.test(s)) problems.push(`${path}: source "${String(s)}" must be a raw/ path, a memory/ page or session:YYYY-MM-DD.`);
    else if (GENERATED.includes(s)) problems.push(`${path}: "${s}" is generated and can't be a source.`);
  }
  if (!text(d.origin) || !ORIGINS.includes(d.origin)) problems.push(`${path}: "origin" must be sync, save or query.`);
  else if (d.origin === "query" && sources.some((s) => !text(s) || !s.startsWith("memory/"))) {
    problems.push(`${path}: a filed answer (origin: query) may cite only memory/ pages.`);
  }
  const g = d.generated;
  if (!g || typeof g !== "object" || Array.isArray(g) || !text(g.by) || !GENERATORS.includes(g.by) || !text(g.at) || !DATE.test(g.at)) {
    problems.push(`${path}: "generated" needs by (/sync, /save or /health-check) and at (YYYY-MM-DD).`);
  }
  if (d.aliases !== undefined && !(Array.isArray(d.aliases) && d.aliases.every(text))) problems.push(`${path}: "aliases" must be a list of text.`);
  return { problems, sources: sources.filter(text).filter((s) => !s.startsWith("session:")) };
}

/** Title and description for the index and search: frontmatter, else the first heading, else the file name. */
export function titleOf(path: string, content: string): { title: string; description: string | null } {
  const fm = readFrontmatter(content);
  const title = fm && text(fm.data.title) ? fm.data.title.trim() : /^#\s+(.+)$/m.exec(fm?.body ?? content)?.[1]?.trim();
  const description = fm && text(fm.data.description) ? fm.data.description.trim() : null;
  return { title: title || path.split("/").pop()!.replace(/\.md$/, ""), description };
}

/**
 * The version of searchText. Change it whenever searchText or titleOf
 * changes what gets indexed: every index built with another version is
 * rebuilt at its next search (D43). 1 was the whole file, frontmatter included;
 * 2 had no input cap.
 */
export const SEARCH_FORMAT = 3;

/**
 * searchText reads at most this much of a page (review ST1, defence in depth:
 * the parsers are linear, this bounds what any future one can cost). 3 added it.
 */
export const MAX_SEARCH_INPUT = 64 * 1024;

/**
 * The text search indexes and quotes snippets from: the description, the
 * page text with markdown marks taken out, then the aliases. Never the
 * frontmatter block, so a snippet is something a person wrote. Generated
 * pages and pages with no frontmatter use their text as it is.
 */
export function searchText(page: string): string {
  let cut = Math.min(page.length, MAX_SEARCH_INPUT);
  if (cut < page.length && /[\ud800-\udbff]/.test(page[cut - 1]!)) cut--; // don't split a surrogate pair
  const content = page.slice(0, cut);
  const fm = readFrontmatter(content);
  const body = plainText(fm ? fm.body : content);
  if (!fm) return body;
  const d = fm.data;
  const description = text(d.description) ? d.description.trim() : "";
  const aliases = Array.isArray(d.aliases) ? d.aliases.filter(text).join(", ") : "";
  return [description, body, aliases].filter(Boolean).join("\n\n");
}

/**
 * Markdown to the words a reader sees. Not a renderer: good enough for search and snippets.
 *
 * Every step runs in linear time: pages are written from untrusted sources, and
 * one regex that backtracks over a long run (of spaces, "[" or "<!--") costs
 * minutes of CPU on a 256 KB page (security review ST1). A pattern here may
 * only scan to a delimiter it then consumes, or be anchored to a line start
 * with nothing ambiguous after it. pages.test.ts times each one on hostile input.
 */
export function plainText(markdown: string): string {
  let s = withoutComments(markdown).replace(/^[ \t]*(```|~~~).*$/gm, "");
  s = unwrap(unwrap(unwrap(s, "![", "(", ")"), "[", "(", ")"), "[", "[", "]");
  s = s
    .replace(/^[ \t]*\[[^\]\n]+\]:[ \t]+\S.*$/gm, "")
    .replace(/^[ \t]{0,3}#{1,6}\s+/gm, "")
    .replace(/^[ \t]{0,3}>\s?/gm, "")
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "");
  s = s
    .split("\n")
    .filter((line) => !TABLE_RULE.test(trimSpaces(line)))
    .join("\n");
  return s
    .replaceAll("|", " ")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/(^|[^\w*])[*_](?=\S)([^*_\n]*\S)[*_](?=[^\w*]|$)/g, "$1$2")
    .replace(/\\([\\`*_{}\[\]()#+\-.!|<>~])/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A table's delimiter row, already trimmed: |---|:--:| and the like. */
const TABLE_RULE = /^\|?[ \t]*:?-{3,}:?(?:[ \t]*\|[ \t]*:?-{3,}:?)*[ \t]*\|?$/;

function trimSpaces(line: string): string {
  let a = 0;
  let b = line.length;
  while (a < b && (line[a] === " " || line[a] === "\t")) a++;
  while (b > a && (line[b - 1] === " " || line[b - 1] === "\t")) b--;
  return line.slice(a, b);
}

/** Replaces each <!-- comment --> with a space. An unclosed one stays. */
function withoutComments(s: string): string {
  let out = "";
  let pos = 0;
  for (;;) {
    const i = s.indexOf("<!--", pos);
    if (i < 0) break;
    const j = s.indexOf("-->", i + 4);
    if (j < 0) break;
    out += s.slice(pos, i) + " ";
    pos = j + 3;
  }
  return out + s.slice(pos);
}

/**
 * `<lead>text]<open>…<close>` becomes `text`, left to right, exactly as
 * /<lead>([^\]]*)\]<open>[^<close>]*<close>/g would, but in linear time: the
 * next "]" and the next close are remembered rather than searched for again
 * from every "[" (a run of "[" made that regex quadratic).
 */
function unwrap(s: string, lead: string, open: string, close: string): string {
  let out = "";
  let pos = 0;
  let i = 0;
  let bracket = -2; // the first "]" at or after the last place looked; -1 when there is none
  let closer = -2;
  for (;;) {
    i = s.indexOf(lead, i);
    if (i < 0) break;
    const text = i + lead.length;
    if (bracket < text && bracket !== -1) bracket = s.indexOf("]", text);
    if (bracket === -1) break;
    if (s[bracket + 1] !== open) {
      i++;
      continue;
    }
    if (closer < bracket + 2 && closer !== -1) closer = s.indexOf(close, bracket + 2);
    if (closer === -1) break;
    out += s.slice(pos, i) + s.slice(text, bracket);
    pos = i = closer + 1;
  }
  return out + s.slice(pos);
}

/** Bytes the text takes as UTF-8. (Core is runtime-neutral: no TextEncoder.) */
export function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}
