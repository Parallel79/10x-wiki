/**
 * Links in a page: Obsidian's [[wikilinks]] and ordinary relative links.
 * One parser for the whole server (D103): the web app renders with it
 * (D94) and health-check reads links with it.
 *
 * Every function here is linear in its input (security review ST1).
 */
import { remoteImages, withoutComments } from "./pages";

export interface Wikilink {
  /** The page or file named, without heading or alias; "" for [[#heading]]. */
  readonly target: string;
  readonly heading: string | null;
  readonly alias: string | null;
  /** ![[…]]: Obsidian shows the note or file inside the page. */
  readonly embed: boolean;
}

/** Longest [[…]] read: a link is one line of a page, never more. */
export const MAX_WIKILINK = 1000;

/**
 * Where a left-to-right scan has looked so far. Reuse one per text: it keeps
 * the next "]]" and line break found, so scanning a text is linear.
 */
export interface WikilinkScan {
  src: string;
  from: number;
  close: number;
  nl: number;
}

export const newScan = (src: string): WikilinkScan => ({ src, from: 0, close: -2, nl: -2 });

/**
 * The [[target#heading|alias]] or ![[embed]] that starts at `start`, ending
 * at or before `max`, on one line, or null. `end` is just after the "]]".
 * Valid while calls move forward; a call further back starts the scan again.
 */
export function wikilinkAt(src: string, start: number, max: number, scan: WikilinkScan): { link: Wikilink; end: number } | null {
  const embed = src.charCodeAt(start) === 0x21; /* ! */
  const open = embed ? start + 1 : start;
  if (src.charCodeAt(open) !== 0x5b || src.charCodeAt(open + 1) !== 0x5b) return null;
  const from = open + 2;
  if (scan.src !== src || from < scan.from) Object.assign(scan, { src, close: -2, nl: -2 });
  scan.from = from;
  if (scan.close !== -1 && scan.close < from) scan.close = src.indexOf("]]", from);
  if (scan.nl !== -1 && scan.nl < from) scan.nl = src.indexOf("\n", from);
  const close = scan.close;
  if (close < 0 || close > max - 2 || (scan.nl >= 0 && scan.nl < close) || close - from > MAX_WIKILINK) return null;
  const inner = src.slice(from, close);
  if (inner.trim() === "" || inner.includes("[")) return null;
  const bar = inner.indexOf("|");
  const ref = bar < 0 ? inner : inner.slice(0, bar);
  const hash = ref.indexOf("#");
  return {
    link: {
      target: (hash < 0 ? ref : ref.slice(0, hash)).trim(),
      heading: hash < 0 ? null : ref.slice(hash + 1).trim() || null,
      alias: bar < 0 ? null : inner.slice(bar + 1).trim() || null,
      embed,
    },
    end: close + 2,
  };
}

/** A page's name as Obsidian matches it: the file name without .md, in lower case. */
export const nameOf = (path: string) => path.split("/").pop()!.replace(/\.md$/i, "").normalize("NFC").toLowerCase();

/** A target with an extension that isn't .md: an attachment, which never syncs and is never loaded. */
export const isAttachment = (target: string) => /\.[A-Za-z0-9]{1,8}$/.test(target) && !/\.md$/i.test(target);

const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");
const byPlace = (a: string, b: string) => a.split("/").length - b.split("/").length || a.length - b.length || (a < b ? -1 : 1);
const byLength = (a: string, b: string) => a.length - b.length || (a < b ? -1 : 1);

interface Resolver {
  readonly pages: ReadonlySet<string>;
  /** Lower-case "/a/b.md" endings of each path, at every "/", to the paths with that ending, shortest first. */
  readonly endings: Map<string, string[]>;
  /** nameOf to the paths with that name, nearest the top first. */
  readonly names: Map<string, string[]>;
}

/** Built once per page list, so resolving each link is quick on a large bundle. */
const resolvers = new WeakMap<ReadonlySet<string>, Resolver>();

function resolverFor(pages: ReadonlySet<string>): Resolver {
  let r = resolvers.get(pages);
  if (r) return r;
  const endings = new Map<string, string[]>();
  const names = new Map<string, string[]>();
  for (const p of pages) {
    const lower = p.toLowerCase();
    for (let i = lower.indexOf("/"); i >= 0; i = lower.indexOf("/", i + 1)) {
      const key = lower.slice(i);
      endings.set(key, [...(endings.get(key) ?? []), p]);
    }
    const name = nameOf(p);
    names.set(name, [...(names.get(name) ?? []), p]);
  }
  for (const list of endings.values()) list.sort(byLength);
  for (const list of names.values()) list.sort(byPlace);
  r = { pages, endings, names };
  resolvers.set(pages, r);
  return r;
}

/**
 * The page a [[target]] in the page at `from` names, or null: a path from
 * the top of memory/ if that page exists, else a page with that file name
 * (in this page's folder first, then the shortest path), as Obsidian finds
 * it. Without the page list, the path beside this page, or from the top if
 * it names a folder.
 */
export function wikilinkPath(target: string, from: string, pages?: ReadonlySet<string>): string | null {
  const t = target.normalize("NFC").replace(/^\/+/, "");
  if (t === "" || /[\\\u0000-\u001f\u007f]/.test(t) || t.split("/").some((seg) => seg === ".." || seg === ".")) return null;
  const file = /\.md$/i.test(t) ? t : `${t}.md`;
  const folder = folderOf(from);
  if (!pages) return t.includes("/") || !folder.startsWith("memory") ? `memory/${file}` : `${folder}/${file}`;
  if (pages.has(`memory/${file}`)) return `memory/${file}`;
  const r = resolverFor(pages);
  if (t.includes("/")) return r.endings.get(`/${file}`.toLowerCase())?.[0] ?? null;
  const same = r.names.get(nameOf(file)) ?? [];
  return same.find((p) => folderOf(p) === folder) ?? same[0] ?? null;
}

/**
 * The [[wikilink]] that points the page at `from` to the page `to`, made
 * from one as written: it keeps the heading, the shown text (or shows the
 * old target, so the page reads the same) and an embed's "!". The shortest
 * name that finds `to` as Obsidian does; null if none does.
 */
export function wikilinkTo(written: string, from: string, to: string, pages: ReadonlySet<string>): string | null {
  const l = parseWikilink(written);
  if (!l || !/^memory\/.+\.md$/i.test(to)) return null;
  const rel = to.slice("memory/".length).replace(/\.md$/i, "");
  const target = [rel.split("/").pop()!, rel].find((t) => !/[[\]|#^]/.test(t) && wikilinkPath(t, from, pages) === to);
  if (!target) return null;
  const shown = l.alias ?? (l.target === target ? null : l.target);
  return `${l.embed ? "!" : ""}[[${target}${l.heading ? `#${l.heading}` : ""}${shown ? `|${shown}` : ""}]]`;
}

/**
 * The relative link target that points the page at `from` to the file `to`,
 * keeping the #part of the one written. Spaces and the few characters that
 * would end a Markdown link are %-encoded. Null if it wouldn't resolve back.
 */
export function hrefTo(written: string, from: string, to: string): string | null {
  const here = from.split("/").slice(0, -1);
  const there = to.split("/");
  let same = 0;
  while (same < here.length && same < there.length - 1 && here[same] === there[same]) same++;
  const rel = [...Array<string>(here.length - same).fill(".."), ...there.slice(same)].join("/");
  const href = rel.replace(/[%\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`) + (/#.*$/.exec(written)?.[0] ?? "");
  return resolvePath(from, href) === to ? href : null;
}

/** A relative link from `from`, as a path in the bundle, or null if it leaves memory/ and raw/. */
export function resolvePath(from: string, href: string): string | null {
  const bare = href.replace(/[?#].*$/, "");
  let decoded: string;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    return null;
  }
  if (decoded === "" || /[\\\u0000-\u001f\u007f]/.test(decoded)) return null;
  const parts = decoded.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const seg of decoded.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  const path = parts.join("/");
  return /^(memory|raw)\/./.test(path) ? path : null;
}

/**
 * The text with code and comments taken out, so what looks like a link
 * inside them isn't read as one (they render as text). Fenced blocks
 * (``` or ~~~), inline code spans on one line, and <!-- comments -->.
 * Indented code blocks are not recognised: in lists they can't be told
 * apart without a full Markdown parser.
 */
export function withoutCode(markdown: string): string {
  const lines = withoutComments(markdown).split("\n");
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const marker = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = null;
      lines[i] = "";
    } else if (marker) {
      fence = marker;
      lines[i] = "";
    } else if (line.includes("`")) lines[i] = withoutSpans(line);
  }
  return lines.join("\n");
}

/** One line without its `code spans`: a run of backticks up to the next run of the same length. Linear. */
function withoutSpans(line: string): string {
  const runs: { at: number; n: number }[] = [];
  for (let i = 0; i < line.length; ) {
    if (line[i] !== "`") {
      i++;
      continue;
    }
    let j = i;
    while (line[j] === "`") j++;
    runs.push({ at: i, n: j - i });
    i = j;
  }
  // The next run of the same length, found from the right in one pass.
  const next = new Array<number>(runs.length).fill(-1);
  const seen = new Map<number, number>();
  for (let k = runs.length - 1; k >= 0; k--) {
    next[k] = seen.get(runs[k]!.n) ?? -1;
    seen.set(runs[k]!.n, k);
  }
  let out = "";
  let pos = 0;
  for (let k = 0; k < runs.length; k++) {
    const close = next[k]!;
    if (close < 0) continue;
    out += line.slice(pos, runs[k]!.at) + " ";
    pos = runs[close]!.at + runs[close]!.n;
    k = close;
  }
  return out + line.slice(pos);
}

export interface PageLinks {
  /** Each [[wikilink]] or ![[embed]] as written, such as "[[Plan|the plan]]". */
  readonly wiki: string[];
  /** The target of each ordinary link, inline or by reference definition, as written. */
  readonly markdown: string[];
}

/** Links in a page's text (frontmatter already removed), outside code and comments, in order. */
export function pageLinks(body: string): PageLinks {
  const text = withoutCode(body);
  const wiki: string[] = [];
  const scan = newScan(text);
  for (let i = text.indexOf("[["); i >= 0; ) {
    const start = i > 0 && text[i - 1] === "!" ? i - 1 : i;
    const found = wikilinkAt(text, start, text.length, scan);
    if (found) {
      wiki.push(text.slice(start, found.end));
      i = text.indexOf("[[", found.end);
    } else i = text.indexOf("[[", i + 1);
  }
  const markdown: string[] = [];
  remoteImages(text, markdown);
  return { wiki, markdown };
}

/** Reads back a wikilink pageLinks gave, with the same parser. */
export function parseWikilink(written: string): Wikilink | null {
  return wikilinkAt(written, 0, written.length, newScan(written))?.link ?? null;
}
