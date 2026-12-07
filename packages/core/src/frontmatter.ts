/**
 * Reads a page's YAML frontmatter: the subset the page format uses (spec 9,
 * the bundle conventions). Core may not import a YAML library (spec 2.1).
 *
 * Supported: `key: value` lines with plain, "double" or 'single' quoted
 * scalars, inline lists `[a, "b"]`, inline maps `{ by: "/save", at: 2026-12-04 }`,
 * and block lists (`- item`) or block maps (`  key: value`) under a key.
 * Anything else is kept as plain text. Never throws on content; returns null
 * when there is no frontmatter block.
 *
 * Lines it doesn't read (comments, YAML blocks, other syntax) and lines with a
 * trailing comment come back in `unread`, so the web app can show them: an AI
 * reading the file sees them (security review AI-M1).
 */

export type Value = string | Value[] | { [key: string]: Value };

export interface Frontmatter {
  readonly data: Record<string, Value>;
  /** The text after the closing `---`. */
  readonly body: string;
  /** Lines of the block not read, or read without a trailing comment, as written. */
  readonly unread: readonly string[];
}

export function readFrontmatter(content: string): Frontmatter | null {
  const text = content.startsWith("﻿") ? content.slice(1) : content;
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  const end = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  if (end < 0) return null;

  const data: Record<string, Value> = {};
  const unread: string[] = [];
  let i = 1;
  while (i < end) {
    const line = lines[i]!;
    const kv = keyAndRest(line);
    i++;
    // Comments, blank lines, things we do not read, and `key:value` with no space.
    if (!kv || (kv.rest !== "" && !/^\s/.test(kv.rest))) {
      if (line.trim() !== "") unread.push(line);
      continue;
    }
    const key = kv.key;
    const raw = kv.rest.trim();
    if (raw !== "" && !raw.startsWith("#")) {
      data[key] = scalarOrInline(raw);
      if (dropsText(raw)) unread.push(line);
      continue;
    }
    if (raw !== "") unread.push(line);
    // A block under the key: list items or nested key/values, indented.
    const items: Value[] = [];
    const map: Record<string, Value> = {};
    while (i < end && (/^\s+\S/.test(lines[i]!) || /^-\s/.test(lines[i]!))) {
      const line = lines[i]!;
      const inner = line.trim();
      i++;
      if (inner.startsWith("- ") || inner === "-") {
        items.push(scalarOrInline(inner.slice(1).trim()));
        if (dropsText(inner.slice(1).trim())) unread.push(line);
      } else {
        const kv = keyAndRest(inner);
        if (kv) map[kv.key] = scalarOrInline(kv.rest);
        if (!kv || dropsText(kv.rest.trim())) unread.push(line);
      }
    }
    data[key] = items.length ? items : Object.keys(map).length ? map : "";
  }
  return { data, body: lines.slice(end + 1).join("\n"), unread };
}

/** Whether reading this value leaves text out: a trailing comment, or text after a closing quote. */
function dropsText(raw: string): boolean {
  const s = raw.trim();
  if (s.startsWith('"') || s.startsWith("'")) return s.slice(closingQuote(s, s[0]!) + 1).trim() !== "";
  if ((s.startsWith("[") && s.endsWith("]")) || (s.startsWith("{") && s.endsWith("}"))) return false;
  return s.search(/\s#/) >= 0;
}

function scalarOrInline(raw: string): Value {
  const s = raw.trim();
  if (s.startsWith("[") && s.endsWith("]")) return splitInline(s.slice(1, -1)).map(scalarOrInline);
  if (s.startsWith("{") && s.endsWith("}")) {
    const out: Record<string, Value> = {};
    for (const part of splitInline(s.slice(1, -1))) {
      const kv = keyAndRest(part.trim(), true);
      if (kv) out[kv.key] = scalarOrInline(kv.rest);
    }
    return out;
  }
  return scalar(s);
}

function scalar(s: string): string {
  if (s.startsWith('"')) {
    const end = closingQuote(s, '"');
    try {
      return JSON.parse(s.slice(0, end + 1)) as string;
    } catch {
      return s.slice(1, end);
    }
  }
  if (s.startsWith("'")) return s.slice(1, closingQuote(s, "'")).replace(/''/g, "'");
  // A comment starts at whitespace then "#". Found with one linear search,
  // since /\s+#.*$/ backtracks over every run of spaces (review ST2).
  const comment = s.search(/\s#/);
  return comment < 0 ? s : s.slice(0, comment).trimEnd();
}

/**
 * `key: rest` split by hand: a regex ending in `\s*(.*)$` backtracks over a
 * long run of spaces (review ST2). Rest is untrimmed. Null if there is no key,
 * or a line break inside the value (a regex "." stops there, so we never read those).
 */
function keyAndRest(line: string, spaceBeforeColon = false): { key: string; rest: string } | null {
  const m = (spaceBeforeColon ? /^([A-Za-z_][\w-]*)\s*:/ : /^([A-Za-z_][\w-]*):/).exec(line);
  if (!m) return null;
  const rest = line.slice(m[0].length);
  return /[\r\u2028\u2029]/.test(rest.trim()) ? null : { key: m[1]!, rest };
}

function closingQuote(s: string, q: string): number {
  for (let i = 1; i < s.length; i++) {
    if (q === '"' && s[i] === "\\") i++;
    else if (s[i] === q) {
      if (q === "'" && s[i + 1] === "'") i++;
      else return i;
    }
  }
  return s.length;
}

/** Splits on commas that are not inside quotes or brackets. */
function splitInline(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quote) {
      if (c === "\\" && quote === '"') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      parts.push(s.slice(start, i));
      start = i + 1;
    }
  }
  const last = s.slice(start);
  if (last.trim() || parts.length) parts.push(last);
  return parts.map((p) => p.trim()).filter((p) => p !== "");
}
