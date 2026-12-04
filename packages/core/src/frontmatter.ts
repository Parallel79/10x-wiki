/**
 * Reads a page's YAML frontmatter: the subset the page format uses (spec 9,
 * the bundle conventions). Core may not import a YAML library (spec 2.1).
 *
 * Supported: `key: value` lines with plain, "double" or 'single' quoted
 * scalars, inline lists `[a, "b"]`, inline maps `{ by: "/save", at: 2026-12-04 }`,
 * and block lists (`- item`) or block maps (`  key: value`) under a key.
 * Anything else is kept as plain text. Never throws on content; returns null
 * when there is no frontmatter block.
 */

export type Value = string | Value[] | { [key: string]: Value };

export interface Frontmatter {
  readonly data: Record<string, Value>;
  /** The text after the closing `---`. */
  readonly body: string;
}

export function readFrontmatter(content: string): Frontmatter | null {
  const text = content.startsWith("﻿") ? content.slice(1) : content;
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  const end = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  if (end < 0) return null;

  const data: Record<string, Value> = {};
  let i = 1;
  while (i < end) {
    const line = lines[i]!;
    const m = /^([A-Za-z_][\w-]*):(?:\s+(.*?))?\s*$/.exec(line);
    i++;
    if (!m) continue; // comments, blank lines, things we do not read
    const key = m[1]!;
    const raw = m[2] ?? "";
    if (raw !== "" && !raw.startsWith("#")) {
      data[key] = scalarOrInline(raw);
      continue;
    }
    // A block under the key: list items or nested key/values, indented.
    const items: Value[] = [];
    const map: Record<string, Value> = {};
    while (i < end && (/^\s+\S/.test(lines[i]!) || /^-\s/.test(lines[i]!))) {
      const inner = lines[i]!.trim();
      i++;
      if (inner.startsWith("- ") || inner === "-") items.push(scalarOrInline(inner.slice(1).trim()));
      else {
        const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(inner);
        if (kv) map[kv[1]!] = scalarOrInline(kv[2]!);
      }
    }
    data[key] = items.length ? items : Object.keys(map).length ? map : "";
  }
  return { data, body: lines.slice(end + 1).join("\n") };
}

function scalarOrInline(raw: string): Value {
  const s = raw.trim();
  if (s.startsWith("[") && s.endsWith("]")) return splitInline(s.slice(1, -1)).map(scalarOrInline);
  if (s.startsWith("{") && s.endsWith("}")) {
    const out: Record<string, Value> = {};
    for (const part of splitInline(s.slice(1, -1))) {
      const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(part.trim());
      if (kv) out[kv[1]!] = scalarOrInline(kv[2]!);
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
  return s.replace(/\s+#.*$/, "");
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
