#!/usr/bin/env node
// Keeps docs/SPEC.md current (D133). Two checks on the decisions a change adds:
//
// 1. A decision whose heading says it changes a spec ("— spec 2.2 change",
//    "— UI-SPEC change", "— HEALTH-CHECK.md change") must change that file in
//    the same diff.
// 2. A decision number a change adds must not be in the file already. Work
//    happens in several worktrees at once, and each picks "the next number";
//    whichever merges second is told to renumber.
//
// Usage: node scripts/check-spec.mjs [base-ref]
// The base is the commit to compare with: the pull request's base, or the
// commit before a push. With none, or an all-zero one (a new branch), it is
// the merge base with origin/main.

import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DECISIONS = "docs/DECISIONS.md";

// Licensing phase 1 numbered its own decisions D1 to D4 (see its section).
// They are the only numbers allowed twice.
const KNOWN_REPEATS = new Set(["D1", "D2", "D3", "D4"]);

const HEADING = /^### (D\d+)\.\s*(.*)$/;

/** Decision headings in markdown text: [{ id, title }]. */
export function headings(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = HEADING.exec(line);
    if (m) out.push({ id: m[1], title: m[2] });
  }
  return out;
}

/** Which spec file a decision's heading says it changes, or null. */
export function specTarget(title) {
  // Only the words after the title's last dash, or in brackets, count:
  // "Package layout follows spec 2.1" doesn't claim a change.
  const named = /\b([A-Z][A-Z0-9-]*\.md)\b[^—]*\bchange\b/.exec(title);
  if (named) return `docs/${named[1]}`;
  if (/\bUI-SPEC\b[^—]*\bchange\b/i.test(title)) return "docs/UI-SPEC.md";
  if (/\bspec\b[^—]*\bchange\b/i.test(title)) return "docs/SPEC.md";
  return null;
}

/**
 * The problems with a change.
 * before: DECISIONS.md at the base ("" if new); after: DECISIONS.md now;
 * changed: paths the diff touches.
 */
export function problems(before, after, changed) {
  const found = [];
  const old = new Set(headings(before).map((h) => `${h.id}. ${h.title}`));
  const added = headings(after).filter((h) => !old.has(`${h.id}. ${h.title}`));
  const touched = new Set(changed);

  for (const h of added) {
    const target = specTarget(h.title);
    if (target && !touched.has(target)) {
      found.push(`${h.id} says it changes ${target}, but this change doesn't edit ${target}. Edit it in the same pull request (D133).`);
    }
  }

  const count = new Map();
  for (const h of headings(after)) count.set(h.id, (count.get(h.id) ?? 0) + 1);
  for (const h of added) {
    if (count.get(h.id) > 1 && !KNOWN_REPEATS.has(h.id)) {
      found.push(`${h.id} is used more than once in ${DECISIONS}. Another branch took that number first: renumber yours to the next free one (D133).`);
    }
  }
  return [...new Set(found)];
}

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function baseOf(arg, cwd) {
  if (arg && !/^0+$/.test(arg)) return arg;
  return git(["merge-base", "HEAD", "origin/main"], cwd).trim();
}

const main = process.argv[1] !== undefined && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
if (main) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const base = baseOf(process.argv[2], root);
  const changed = git(["diff", "--name-only", base, "HEAD"], root).split("\n").filter(Boolean);
  let before = "";
  try {
    before = git(["show", `${base}:${DECISIONS}`], root);
  } catch {
    // No decisions file at the base: everything is new.
  }
  const after = readFileSync(join(root, DECISIONS), "utf8");
  const found = problems(before, after, changed);
  if (found.length) {
    for (const p of found) console.error(`check-spec: ${p}`);
    process.exit(1);
  }
  console.log(`check-spec: ok (compared with ${/^[0-9a-f]{40}$/.test(base) ? base.slice(0, 12) : base})`);
}
