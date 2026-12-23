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
import { W } from "./marks";

export const INDEX = "memory/index.md";
export const LOG = "memory/log.md";
export const GENERATED: readonly string[] = [INDEX, LOG];

export const MAX_PAGE_BYTES = 256 * 1024;
export const MAX_RAW_BYTES = 5 * 1024 * 1024;
export const MAX_CHANGE_BYTES = 20 * 1024 * 1024;
export const MAX_PAGES_PER_CHANGE = 100;

export const isPage = (path: string) => path.startsWith("memory/") && path.endsWith(".md") && !GENERATED.includes(path);
export const isRaw = (path: string) => path.startsWith("raw/");

/**
 * The one file that isn't a page under memory/: an empty `.keep` that keeps
 * a folder with no pages (D174). Git keeps no empty folders. It must sit in
 * a folder, never at memory/ itself, and is never a page: not in the index,
 * search, the brief or Obsidian sync.
 */
export const FOLDER_MARKER = ".keep";
export const isFolderMarker = (path: string) => path.startsWith("memory/") && path.endsWith(`/${FOLDER_MARKER}`) && path.length > "memory/".length + FOLDER_MARKER.length + 1;
/** The folder a marker keeps, as a path under memory/: "clients/acme" for memory/clients/acme/.keep. */
export const markerFolder = (path: string) => path.slice("memory/".length, -(FOLDER_MARKER.length + 1));

/**
 * The shape every path has (security review AZ7). Invisible characters and
 * other spellings of the same name are refused, so a page can't pass for
 * another one in the tree, index or History.
 */
export function shapeProblem(path: string): string | null {
  if (path.length === 0 || path.length > 300) return "A path must be 1 to 300 characters.";
  if (/[\\\u0000-\u001f\u007f]/.test(path)) return "A path may not contain backslashes or control characters.";
  if (/[\p{Cf}\p{Zl}\p{Zp}]|(?! )\p{Zs}/u.test(path)) return "A path may not contain invisible characters, or spaces other than a plain space.";
  if (path.normalize("NFC") !== path) return "A path must be in Unicode NFC form (an accented letter written as one character).";
  const parts = path.split("/");
  if (parts.some((p, i) => p === "" || p === "." || p === ".." || (p.startsWith(".") && !(i === parts.length - 1 && isFolderMarker(path))))) {
    return "A path is folder names and a file name joined by '/', with no empty, '.' or '..' parts, and no hidden files except a folder's .keep.";
  }
  return null;
}

/** Why a path can't be read, or null. The generated pages can be. */
export function readPathProblem(path: string): string | null {
  return shapeProblem(path) ?? (isRaw(path) || path.startsWith("memory/") ? null : "Pages are under memory/ and sources under raw/.");
}

/** Why a path can't be written, or null. */
export function pathProblem(path: string): string | null {
  const bad = shapeProblem(path);
  if (bad) return bad;
  if (GENERATED.includes(path)) return `${path} is generated after every change. Don't write it.`;
  if (isRaw(path)) return path.split("/").length >= 2 ? null : "A source goes inside raw/, for example raw/2026-12-04-board-call.md.";
  if (path.startsWith("memory/")) return path.endsWith(".md") || isFolderMarker(path) ? null : "Wiki pages are markdown files ending in .md.";
  return "Pages go under memory/ and sources under raw/.";
}

/** A frontmatter source naming a file in the bundle: a raw/ path or a memory/ page (the 10x format's `sources`). */
const SOURCE = /^(raw\/.+|memory\/.+\.md)$/;

const text = (v: Value | undefined): v is string => typeof v === "string" && v.trim() !== "";

/** Longest frontmatter line a saved page may have (review ST2: a cap on what any parser meets). */
export const MAX_FRONTMATTER_LINE = 2048;

/** The lines between the frontmatter's --- lines (the caller knows there is a block). */
function frontmatterLines(content: string): string[] {
  const lines = content.split("\n");
  const end = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  return lines.slice(1, end < 0 ? lines.length : end);
}

/** Flag sequences (🏴 + tag letters + cancel tag), the one fair use of tag characters. */
const TAG_FLAG = /\u{1F3F4}[\u{E0020}-\u{E007E}]{1,7}\u{E007F}/gu;
/** Zero-width joiners inside emoji (👩‍💻), and non-joiners between letters (Persian, Indic scripts). */
const JOINER_IN_EMOJI = /(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})/gu;
const NON_JOINER_IN_WORD = /(?<=[\p{L}\p{M}])\u200C(?=[\p{L}\p{M}])/gu;
/** Tag characters, bidi controls and zero-width characters; a byte order mark only at the start. */
const HIDDEN = /[\u{E0000}-\u{E007F}\u202A-\u202E\u2066-\u2069\u200B-\u200D\u2060]|(?<!^)\uFEFF/u;

/**
 * What hidden characters a text holds, in words, or null (security review
 * AI-M1). People reading the web app can't see them; an AI reading the bytes
 * can, and some models read tag characters as letters. Refused, not
 * stripped, so nothing is changed behind anyone's back and the AI rewrites.
 * Their fair uses are allowed: flag emoji, joiners in emoji and between letters.
 */
export function hiddenText(text: string): string | null {
  const rest = text.replace(TAG_FLAG, "").replace(JOINER_IN_EMOJI, "").replace(NON_JOINER_IN_WORD, "");
  const m = HIDDEN.exec(rest);
  if (!m) return null;
  const code = m[0].codePointAt(0)!;
  const name =
    code >= 0xe0000 ? "invisible tag characters" : code >= 0x202a && code <= 0x2069 && code !== 0x2060 ? "characters that reverse the text direction" : "zero-width characters";
  return `holds ${name} (U+${code.toString(16).toUpperCase().padStart(4, "0")}), which people can't see. Write it again in plain text.`;
}

/** A target outside the bundle: any scheme (https:, data:, file:), or a host (//host, \\\\share). */
const REMOTE = /^([a-z][a-z0-9+.-]*:|[\\/]{2})/i;

/**
 * Image targets in a page that aren't a path in the bundle (security review
 * AI-L2). The web app never loads them, but other Markdown readers do (an AI
 * client echoing the page, a git host's preview of the download), and the
 * address can carry what an AI read. Inline (`![a](t)`), reference
 * (`![a][r]`, `![r]`) and HTML (`<img src>`) images. Linear: each "[" is
 * pushed and popped once, and each line read once (security review ST1).
 *
 * With `links`, the same scan also collects the target of every ordinary
 * link, inline (`[a](t)`) or by reference definition (`[r]: t`), as written
 * (health-check, D103).
 */
export function remoteImages(body: string, links?: string[]): string[] {
  const out: string[] = [];
  const refs = new Set<string>();
  const label = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const open: { at: number; image: boolean }[] = [];
  let escaped = -1; // the last character a backslash escaped
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === "\\") escaped = ++i;
    else if (c === "\n" && body[i + 1] === "\n") open.length = 0; // a link never spans paragraphs
    else if (c === "[") open.push({ at: i, image: body[i - 1] === "!" && escaped !== i - 1 });
    else if (c === "]" && open.length) {
      const { at, image } = open.pop()!;
      if (!image) {
        if (links && body[i + 1] === "(") links.push(inlineTarget(body, i));
        continue;
      }
      if (body[i + 1] === "(") {
        const target = inlineTarget(body, i);
        if (REMOTE.test(target)) out.push(target);
      } else if (body[i + 1] === "[") {
        const name = /^([^\]\n]{0,999})\]/.exec(body.slice(i + 2, i + 1002))?.[1] ?? "";
        refs.add(label(name === "" ? body.slice(at + 1, i) : name));
      } else refs.add(label(body.slice(at + 1, i)));
    }
  }
  if (refs.size || links) {
    for (const m of body.matchAll(/^ {0,3}\[([^\]\n]{1,999})\]:[ \t]*<?([^\s>]*)/gm)) {
      if (refs.has(label(m[1]!)) && REMOTE.test(m[2]!)) out.push(m[2]!);
      else if (links && m[2]) links.push(m[2]);
    }
  }
  const lower = body.toLowerCase();
  for (let at = lower.indexOf("<img"); at >= 0; ) {
    const next = lower.indexOf("<img", at + 4);
    const gt = lower.indexOf(">", at);
    const tag = body.slice(at, Math.min(next < 0 ? body.length : next, gt < 0 ? body.length : gt + 1));
    const src = /\ssrc\s*=\s*["']?\s*([^"'\s>]*)/i.exec(tag)?.[1] ?? "";
    if (REMOTE.test(src)) out.push(src);
    at = next;
  }
  return out;
}

/** The target of the inline link or image whose "]" is at `close`, as written. */
const inlineTarget = (body: string, close: number) => /^[ \t]*\n?[ \t]*<?([^\s)>]*)/.exec(body.slice(close + 2, close + 2 + 2100))![1]!;

const FAIR_OR_HIDDEN = new RegExp(`(${TAG_FLAG.source}|${JOINER_IN_EMOJI.source}|${NON_JOINER_IN_WORD.source})|${HIDDEN.source}`, "gu");

/**
 * The text without the characters hiddenText refuses, keeping their fair uses.
 * For what a person typed in the web app: they can't see these, so they can't
 * take them out, and removing them changes nothing they see.
 */
export const withoutHidden = (text: string): string => text.replace(FAIR_OR_HIDDEN, (m, fair: string | undefined) => (fair ? m : ""));

/** A character written so people can see it: ⟨U+200B⟩. */
const codeOf = (c: string) => `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟩`;

/**
 * The text with each character hiddenText refuses written as ⟨U+200B⟩,
 * keeping their fair uses. For showing a source as it was filed (FIX-PLAN
 * D-L): the file keeps them, and the person sees what an AI reads.
 */
export const showHidden = (text: string): string => text.replace(FAIR_OR_HIDDEN, (m, fair: string | undefined) => (fair ? m : codeOf(m)));

const PATH_HIDDEN = /[\u0000-\u001f\u007f\p{Cf}\p{Zl}\p{Zp}]|(?! )\p{Zs}/gu;

/** A path with what shapeProblem refuses made visible: invisible characters as ⟨U+200B⟩, and the marks of another Unicode spelling. */
export function shownPath(path: string): string {
  const marked = path.replace(PATH_HIDDEN, codeOf);
  if (marked.normalize("NFC") === marked) return marked;
  const marks = marked.replace(/\p{M}/gu, codeOf);
  return marks === marked ? `${marked} (another Unicode spelling)` : marks;
}

/**
 * A file saved before the path checks whose path they now refuse (FIX-PLAN
 * D-L). Nobody can open it by that path, so a bundle admin may delete it
 * from the web app (deleteStuck).
 */
export const isStuck = (path: string): boolean => (isRaw(path) || path.startsWith("memory/")) && !GENERATED.includes(path) && shapeProblem(path) !== null;

/** Keys whose value people read in one line: a YAML block (`>` or `|`) would hide the lines below it. */
const ONE_LINE_KEYS = /^(type|title|description):[ \t]+[>|]/;

/**
 * Why a text isn't text we can keep byte for byte, or null: a lone UTF-16
 * surrogate (it can't be written as UTF-8, so it would come back as U+FFFD)
 * or a NUL (a binary file, not a note).
 */
export function encodingProblem(text: string): string | null {
  if (text.includes("\u0000")) return "holds a NUL character: it is a binary file, not a text note.";
  if (/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(text)) return "isn't valid Unicode text (a lone surrogate): it can't be saved as UTF-8 unchanged.";
  return null;
}

/**
 * Problems with a wiki page's content (D90, Q1 of the Obsidian plugin spec).
 * Any markdown note is a page: frontmatter is optional and, when present,
 * kept byte for byte. A save is checked for path, size and encoding only,
 * plus the security checks that apply to any page: nothing people can't see
 * in the web app (F7: hidden characters, a YAML block on title, description
 * or type), no remote images (F17), and a cap on frontmatter lines (ST2).
 */
export function pageProblems(path: string, content: string): { problems: string[] } {
  const problems: string[] = [];
  const encoding = encodingProblem(content);
  if (encoding) return { problems: [`${path}: ${encoding}`] };
  const hidden = hiddenText(content);
  if (hidden) problems.push(`${path}: ${hidden}`);
  const fm = readFrontmatter(content);
  if (fm) {
    const lines = frontmatterLines(content);
    if (lines.some((line) => line.length > MAX_FRONTMATTER_LINE)) {
      return { problems: [`${path}: a frontmatter line is over ${MAX_FRONTMATTER_LINE} characters. Put long lists one item per line.`] };
    }
    const block = lines.find((line) => ONE_LINE_KEYS.test(line));
    if (block) problems.push(`${path}: "${block.slice(0, block.indexOf(":"))}" must be one line of text, not a YAML block (> or |): the lines below it don't show.`);
  }
  const images = remoteImages(fm ? fm.body : content);
  if (images.length) {
    const first = images[0]!.length > 80 ? `${images[0]!.slice(0, 80)}…` : images[0]!;
    problems.push(`${path}: images must be files in this ${W.one}, not web addresses (${first}${images.length > 1 ? ` and ${images.length - 1} more` : ""}). Link to the page instead: [what it shows](https://…).`);
  }
  return { problems };
}

/**
 * The files in the bundle a page names in its frontmatter `sources` (the 10x
 * format): raw/ paths and memory/ pages. Not checked on save any more (D90);
 * used to show which pages cite a source before it is removed, and by a restore.
 */
export function citedSources(content: string): string[] {
  const fm = readFrontmatter(content);
  if (!fm) return [];
  const d = fm.data.sources;
  const sources = Array.isArray(d) ? d : text(d) ? [d] : [];
  return sources.filter(text).filter((s) => SOURCE.test(s) && !GENERATED.includes(s));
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
 * 2 had no input cap; 3 kept no notes for health-check (D103); 4 could hold
 * deleted pages, left by a rebuild that overran its lock (D177). Change it too
 * when NOTE_VERSION changes.
 */
export const SEARCH_FORMAT = 5;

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
export function withoutComments(s: string): string {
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
