/**
 * Editing pages from the web app without disturbing them (S6 decision 2).
 *
 * The frontmatter never goes to the browser. The web app sends a title, a
 * description and the text below the frontmatter; core puts the page back
 * together from the stored bytes. The frontmatter is kept byte for byte,
 * except the value on the title or description line when the person
 * changed it, written in the same quoting style.
 */
import { readFrontmatter } from "./frontmatter";

export interface PageParts {
  /** The frontmatter block: BOM if any, both delimiter lines, and the line break after the closing one. */
  readonly head: string;
  /** Everything after it, exactly. */
  readonly body: string;
}

/**
 * Splits a page into frontmatter and text so that head + body === content.
 * Null when the page has no frontmatter. Uses the same rules as
 * readFrontmatter: an opening "---" line and a closing "---" or "..." line.
 */
export function splitPage(content: string): PageParts | null {
  const bom = content.startsWith("﻿") ? "﻿" : "";
  const text = content.slice(bom.length);
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  if (lines[0]?.replace(/\r?\n$/, "").trim() !== "---") return null;
  let at = lines[0].length;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    at += line.length;
    const bare = line.replace(/\r?\n$/, "").trim();
    if (bare === "---" || bare === "...") return { head: bom + text.slice(0, at), body: text.slice(at) };
  }
  return null;
}

/** Line breaks of every kind (including U+2028, which a regex "." does not match) become spaces. Linear: one pass over each run of whitespace. */
const oneLine = (value: string) => value.replace(/[\s\u0085]+/g, (run) => (/[\r\n\u0085\u2028\u2029]/.test(run) ? " " : run));

/** A YAML plain scalar that our reader and common YAML readers both read back as this exact text. */
function safePlain(value: string): boolean {
  if (value === "" || value !== value.trim()) return false;
  if (/^[-?:,\[\]{}#&*!|>'"%@`]/.test(value)) return false;
  if (/: |\s#|:$/.test(value)) return false;
  if (/^(true|false|yes|no|on|off|null|~|[-+]?[\d._]+(e[-+]?\d+)?|0x[\da-f]+)$/i.test(value)) return false;
  return true;
}

const quoteLike = (raw: string, value: string): string => {
  if (raw.startsWith("'")) return `'${value.replace(/'/g, "''")}'`;
  if (raw.startsWith('"')) return JSON.stringify(value);
  return safePlain(value) ? value : JSON.stringify(value);
};

/** Index just past a quoted scalar's closing quote, or the end. */
function afterQuoted(raw: string): number {
  const q = raw[0]!;
  for (let i = 1; i < raw.length; i++) {
    if (q === '"' && raw[i] === "\\") i++;
    else if (raw[i] === q) {
      if (q === "'" && raw[i + 1] === "'") i++;
      else return i + 1;
    }
  }
  return raw.length;
}

/**
 * Sets one top-level text field in a frontmatter block (from splitPage).
 * Returns the block unchanged when the field already reads as `value`.
 * Otherwise only that field's value changes: other lines, their order,
 * comments and line endings stay byte for byte. A value given as a block
 * under the key becomes one line. A missing key is added before the
 * closing line. Line breaks in `value` become spaces.
 */
export function setFrontmatterValue(head: string, key: string, value: string): string {
  const single = oneLine(value);
  const current = readFrontmatter(head)?.data[key];
  if (current === single) return head;
  if (!/^[A-Za-z_][\w-]*$/.test(key)) throw new TypeError("bad frontmatter key");

  const eol = head.includes("\r\n") ? "\r\n" : "\n";
  const lines = head.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const closing = lines.length - 1;
  const keyLine = new RegExp(`^${key}:(?:([ \\t]+)(.*?))?(\\r?\\n)?$`);
  for (let i = 1; i < closing; i++) {
    const m = keyLine.exec(lines[i]!);
    if (!m) continue;
    const gap = m[1] ?? " ";
    const raw = m[2] ?? "";
    const end = m[3] ?? eol;
    if (raw === "" || raw.startsWith("#") || raw === "|" || raw === ">" || /^[|>][-+]?\d*$/.test(raw)) {
      // A block (or block scalar) under the key: replace it and its indented lines.
      let j = i + 1;
      while (j < closing && (/^\s+\S/.test(lines[j]!) || /^-\s/.test(lines[j]!) || /^\s*\r?\n$/.test(lines[j]!))) j++;
      lines.splice(i, j - i, `${key}: ${JSON.stringify(single)}${end}`);
      return lines.join("");
    }
    if (raw.startsWith('"') || raw.startsWith("'")) {
      const stop = afterQuoted(raw);
      lines[i] = `${key}:${gap}${quoteLike(raw, single)}${raw.slice(stop)}${end}`;
    } else {
      const comment = /\s+#.*$/.exec(raw)?.[0] ?? "";
      lines[i] = `${key}:${gap}${quoteLike(raw, single)}${comment}${end}`;
    }
    return lines.join("");
  }
  lines.splice(closing, 0, `${key}: ${JSON.stringify(single)}${eol}`);
  return lines.join("");
}

export interface NewPage {
  readonly type: string;
  readonly title: string;
  readonly description: string;
  readonly body: string;
  /** YYYY-MM-DD. */
  readonly today: string;
}

/**
 * A page written in the web app, in the existing page format (S6 decision 4):
 * origin save, generated by /save today, a session source for today.
 */
export function newPageContent(p: NewPage): string {
  const one = (s: string) => oneLine(s).trim();
  const type = one(p.type);
  const body = p.body.endsWith("\n") || p.body === "" ? p.body : `${p.body}\n`;
  return [
    "---",
    `type: ${safePlain(type) ? type : JSON.stringify(type)}`,
    `title: ${JSON.stringify(one(p.title))}`,
    `description: ${JSON.stringify(one(p.description))}`,
    "sources:",
    `  - session:${p.today}`,
    "origin: save",
    `generated: { by: "/save", at: "${p.today}" }`,
    "---",
    "",
    body,
  ].join("\n");
}

/** A file name for a new page from its title: "Hiring plan 2027" → "hiring-plan-2027.md". */
export function fileNameFor(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return `${slug || "page"}.md`;
}
