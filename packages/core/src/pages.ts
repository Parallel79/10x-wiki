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

/**
 * Problems with a wiki page's frontmatter (the conventions' "checks"), and
 * the sources it cites under raw/ or memory/, for the caller to check exist.
 */
export function pageProblems(path: string, content: string): { problems: string[]; sources: string[] } {
  const fm = readFrontmatter(content);
  if (!fm) return { problems: [`${path}: starts with no frontmatter (a block between --- lines).`], sources: [] };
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

/** Bytes the text takes as UTF-8. (Core is runtime-neutral: no TextEncoder.) */
export function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}
