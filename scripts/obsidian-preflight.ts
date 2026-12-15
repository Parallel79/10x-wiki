/**
 * Obsidian sync preflight (stage O7, T9): which notes in a real Obsidian
 * vault would 10x Wiki accept, and which would it refuse and why, before
 * anything is paired. It runs the server's own save checks (core's path
 * rules, size cap and page checks) on every note, locally. Nothing is sent
 * anywhere, and note text is never printed: only paths, counts and reasons.
 *
 * It picks notes the way the plugin does: Markdown files outside hidden
 * folders (`.obsidian`, `.trash`), names in Unicode NFC, minus "Don't sync"
 * patterns. Other files are counted as attachments, which never sync.
 *
 * Usage:
 *   D=$(mktemp -d)
 *   npx esbuild scripts/obsidian-preflight.ts --bundle --platform=node --format=esm --outfile=$D/preflight.mjs
 *   node $D/preflight.mjs "<vault>" [--folder <folder>] [--exclude "<pattern>"]... [--json <report.json>]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { notePathProblem } from "../packages/core/src/sync";
import { MAX_PAGE_BYTES, pageProblems, utf8Length } from "../packages/core/src/pages";

/** The plugin's upload batch: 20 notes or 1 MB (10x-wiki-obsidian engine.ts). */
const BATCH_NOTES = 20;
const BATCH_BYTES = 1024 * 1024;

function args(argv: string[]) {
  const out = { vault: "", folder: "", exclude: [] as string[], json: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--folder") out.folder = (argv[++i] ?? "").replace(/^\/+|\/+$/g, "");
    else if (a === "--exclude") out.exclude.push(argv[++i] ?? "");
    else if (a === "--json") out.json = argv[++i] ?? "";
    else out.vault = a;
  }
  if (!out.vault) throw new Error("Give the vault's folder.");
  return out;
}

/** The plugin's exclusion patterns (10x-wiki-obsidian paths.ts excluder). */
function excluder(patterns: readonly string[]): (note: string) => boolean {
  const tests = patterns
    .map((p) => p.trim())
    .filter((p) => p !== "" && !p.startsWith("#"))
    .map((p) => {
      const pattern = p.replace(/^\/+/, "").replace(/\/$/, "/**");
      let re = "";
      for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i]!;
        if (c === "*" && pattern[i + 1] === "*") {
          re += pattern[i + 2] === "/" ? "(?:.*/)?" : ".*";
          i += pattern[i + 2] === "/" ? 2 : 1;
        } else if (c === "*") re += "[^/]*";
        else if (c === "?") re += "[^/]";
        else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
      }
      return new RegExp(pattern.includes("/") ? `^${re}$` : `(?:^|/)${re}$`, "u");
    });
  return (note) => tests.some((t) => t.test(note));
}

/** Files the vault shows: hidden folders and files skipped, as Obsidian does. */
function* walk(dir: string, root: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full, root);
    else if (entry.isFile()) yield relative(root, full).split(sep).join("/");
  }
}

/** A reason without the note's own path in front, and without quoted note text, so like reasons group. */
function reasonOf(problem: string, path: string): string {
  return problem
    .replace(`memory/${path}: `, "")
    .replace(/\(https?:[^)]*\)/g, "(…)")
    .replace(/"[^"]*" must be one line/, '"<key>" must be one line')
    .replace(/\(\d+ KB\)/, "(over the limit)");
}

const o = args(process.argv.slice(2));
const root = o.folder ? join(o.vault, o.folder) : o.vault;
const skip = excluder(o.exclude);

let attachments = 0;
let excluded = 0;
const accepted: { note: string; bytes: number }[] = [];
const refused = new Map<string, string[]>();
const refuse = (reason: string, note: string) => refused.set(reason, [...(refused.get(reason) ?? []), note]);
const lower = new Map<string, string>();
const caseClashes: [string, string][] = [];

for (const local of walk(root, root)) {
  const note = local.normalize("NFC");
  if (!note.toLowerCase().endsWith(".md")) {
    attachments++;
    continue;
  }
  if (skip(note)) {
    excluded++;
    continue;
  }
  const pathBad = notePathProblem(note);
  if (pathBad) {
    refuse(pathBad, note);
    continue;
  }
  const other = lower.get(note.toLowerCase());
  if (other) caseClashes.push([other, note]);
  else lower.set(note.toLowerCase(), note);

  const bytes = readFileSync(join(root, local));
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    refuse("it isn't UTF-8 text", note);
    continue;
  }
  const size = utf8Length(content);
  if (size > MAX_PAGE_BYTES) {
    refuse(`larger than ${MAX_PAGE_BYTES / 1024} KB`, note);
    continue;
  }
  const { problems } = pageProblems(`memory/${note}`, content);
  if (problems.length) {
    for (const p of new Set(problems.map((p) => reasonOf(p, note)))) refuse(p, note);
    continue;
  }
  accepted.push({ note, bytes: size });
}

let batches = 0;
for (let i = 0, n = 0, b = 0; i < accepted.length; i++) {
  if (n === 0) batches++;
  n++;
  b += accepted[i]!.bytes;
  if (n === BATCH_NOTES || b >= BATCH_BYTES) [n, b] = [0, 0];
}
const refusedNotes = new Set([...refused.values()].flat());
const totalBytes = accepted.reduce((s, a) => s + a.bytes, 0);
const largest = [...accepted].sort((a, b) => b.bytes - a.bytes).slice(0, 5);

const lines = [
  `Folder: ${o.folder || "(whole vault)"}${o.exclude.length ? `; don't sync: ${o.exclude.join(", ")}` : ""}`,
  `Notes that would upload: ${accepted.length} (${(totalBytes / (1024 * 1024)).toFixed(1)} MB), in about ${batches} saves`,
  `Notes 10x Wiki would refuse: ${refusedNotes.size}`,
  `Excluded by your list: ${excluded}`,
  `Attachments and other files (never synced): ${attachments}`,
  `Names that differ only in capitals: ${caseClashes.length}`,
  "",
  "Largest notes that would upload:",
  ...largest.map((l) => `  ${(l.bytes / 1024).toFixed(0)} KB  ${l.note}`),
];
if (refused.size) {
  lines.push("", "Refused, by reason (up to 5 examples each):");
  for (const [reason, notes] of [...refused].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(`  ${notes.length} × ${reason}`, ...notes.slice(0, 5).map((n) => `      ${n}`));
  }
}
if (caseClashes.length) lines.push("", "Capital-letter clashes:", ...caseClashes.slice(0, 10).map(([a, b]) => `  ${a}  /  ${b}`));
console.log(lines.join("\n"));

if (o.json) {
  writeFileSync(o.json, JSON.stringify({ folder: o.folder, exclude: o.exclude, accepted: accepted.length, bytes: totalBytes, saves: batches, excluded, attachments, refused: Object.fromEntries(refused), caseClashes }, null, 2));
  console.log(`\nFull report: ${o.json} (${statSync(o.json).size} bytes)`);
}
