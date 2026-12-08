#!/usr/bin/env node
// Scans the packages that wrangler actually bundles (esbuild metafile),
// checks each licence against the allowlist, and writes NOTICE.
//
// Usage:
//   node scripts/check-bundle-licences.mjs           writes NOTICE
//   node scripts/check-bundle-licences.mjs --check   fails if NOTICE differs
//
// @10x-wiki/* packages are the product, not third-party dependencies.
// Fonts are static assets, attributed in NOTICE, and are not allowlist rows.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export const ALLOWED = new Set([
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "Unlicense",
]);

// A third-party copyleft or source-available licence would block offering
// the same code under a commercial licence. An exception row cannot allow these.
const DENIED = /^(?:AGPL|LGPL|GPL|SSPL|BUSL|Elastic|PolyForm|CC-BY-NC)(?:-|$)/;

const FONTS = [
  {
    name: "Inter",
    licence: "OFL-1.1",
    copyright: "Copyright 2016 The Inter Project Authors",
    files: [
      "apps/worker/public/assets/fonts/inter-latin-wght-normal.woff2",
      "apps/worker/public/assets/fonts/LICENSE-Inter.txt",
    ],
  },
  {
    name: "DejaVu Serif",
    licence: "Bitstream-Vera",
    copyright: "Copyright (c) 2003 Bitstream, Inc.",
    files: [
      "apps/worker/public/assets/fonts/dejavu-serif-400.woff2",
      "apps/worker/public/assets/fonts/dejavu-serif-700.woff2",
      "apps/worker/public/assets/fonts/LICENSE-DejaVu.txt",
    ],
  },
];

/** SPDX expression, or null when the text is not one. AND binds tighter than OR. */
export function parseSpdx(input) {
  const src = String(input ?? "");
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\t" || ch === "\n") {
      i += 1;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push(ch);
      i += 1;
      continue;
    }
    const word = /^(?:AND|OR|WITH)\b|^[0-9A-Za-z][0-9A-Za-z.+-]*/.exec(src.slice(i));
    if (!word) return null;
    tokens.push(word[0]);
    i += word[0].length;
  }
  if (tokens.length === 0) return null;

  let at = 0;
  const peek = () => tokens[at];
  const eat = (token) => {
    if (tokens[at] !== token) return false;
    at += 1;
    return true;
  };
  function factor() {
    if (eat("(")) {
      const inner = expr();
      if (!eat(")")) throw new Error("unbalanced");
      return inner;
    }
    const id = tokens[at];
    if (!id || id === "AND" || id === "OR" || id === "WITH" || id === "(" || id === ")") throw new Error("expected id");
    at += 1;
    if (eat("WITH")) {
      const exception = tokens[at];
      if (!exception || exception === "AND" || exception === "OR" || exception === "WITH") throw new Error("expected exception");
      at += 1;
      return { op: "ID", id: `${id} WITH ${exception}` };
    }
    return { op: "ID", id };
  }
  function term() {
    let left = factor();
    while (eat("AND")) left = { op: "AND", parts: [left, term()] };
    return left;
  }
  function expr() {
    let left = term();
    while (eat("OR")) left = { op: "OR", parts: [left, expr()] };
    return left;
  }
  try {
    const tree = expr();
    if (at !== tokens.length) return null;
    return tree;
  } catch {
    return null;
  }
}

/**
 * An OR passes when one side is fully allowed, because a dual-licensed
 * package can be used under that side. An AND passes only when every side is.
 * `exceptions` is the set of SPDX ids named for this package in
 * docs/LICENCE-EXCEPTIONS.md, with a named approver.
 */
export function decide(tree, exceptions) {
  if (tree.op === "OR") {
    const results = tree.parts.map((part) => decide(part, exceptions));
    if (results.some((result) => result.ok)) return { ok: true };
    return { ok: false, reason: results.map((result) => result.reason).filter(Boolean).join("; ") };
  }
  if (tree.op === "AND") {
    const results = tree.parts.map((part) => decide(part, exceptions));
    const bad = results.filter((result) => !result.ok);
    if (bad.length === 0) return { ok: true };
    return { ok: false, reason: bad.map((result) => result.reason).join("; ") };
  }
  if (DENIED.test(tree.id)) return { ok: false, reason: `${tree.id} is denied` };
  if (ALLOWED.has(tree.id)) return { ok: true };
  if (exceptions.has(tree.id)) return { ok: true };
  return { ok: false, reason: `${tree.id} is not on the allowlist` };
}

/** Rows of docs/LICENCE-EXCEPTIONS.md. The "No exceptions." row is skipped. */
export function exceptionsFrom(markdown) {
  const rows = [];
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.length < 5) continue;
    const [pkg, version, licence, approver] = cells;
    if (!pkg || pkg === "Package" || pkg.startsWith("-") || pkg === "—") continue;
    if (!licence || licence === "—") continue;
    if (!approver || approver === "—") continue;
    rows.push({ package: pkg, version, licence, approver });
  }
  return rows;
}

export function licenceOf(pkg) {
  if (typeof pkg.license === "string") return pkg.license.trim();
  if (pkg.license && typeof pkg.license.type === "string") return pkg.license.type.trim();
  if (Array.isArray(pkg.licenses)) {
    const types = pkg.licenses.map((entry) => entry?.type).filter((type) => typeof type === "string");
    if (types.length) return types.join(" OR ");
  }
  return "";
}

function copyrightOf(dir, pkg) {
  const names = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE-MIT.txt", "LICENCE", "LICENCE.md", "COPYING", "COPYING.txt"];
  for (const name of names) {
    const path = join(dir, name);
    if (!existsSync(path)) continue;
    const lines = [];
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const trimmed = line.trim().replace(/^\*\s?/, "").replace(/^[#/]+\s*/, "");
      if (trimmed.length >= 240) continue;
      // A notice: "Copyright (c) …", "Copyright 2016 …" or "Copyright Name".
      // The Apache text's "copyright notice that is included…" is not one.
      if (/^Copyright\s*(?:\(c\)|©|\d{4}\b|[A-Z])/.test(trimmed)) lines.push(trimmed);
      else {
        const at = trimmed.search(/Copyright\s*(?:\(c\)|©|\d{4}\b)/);
        if (at > 0) lines.push(trimmed.slice(at));
      }
      if (lines.length === 2) break;
    }
    if (lines.length) return lines.join(" ");
  }
  if (typeof pkg.author === "string" && pkg.author.trim()) return pkg.author.trim();
  if (pkg.author && typeof pkg.author.name === "string") return pkg.author.name;
  return "No copyright line in the package";
}

/** The package directory that owns a bundled file, when it lives in node_modules. */
export function packageDir(file) {
  let dir = dirname(resolve(file));
  while (true) {
    if (existsSync(join(dir, "package.json"))) {
      const parent = basename(dirname(dir));
      const grand = basename(dirname(dirname(dir)));
      if (parent === "node_modules" || grand === "node_modules") return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function findInputs(value, seen = new Set()) {
  if (!value || typeof value !== "object" || seen.has(value)) return null;
  seen.add(value);
  if (value.inputs && typeof value.inputs === "object" && !Array.isArray(value.inputs)) {
    const sample = Object.values(value.inputs)[0];
    if (sample && typeof sample === "object" && "bytes" in sample) return value.inputs;
  }
  for (const child of Object.values(value)) {
    const found = findInputs(child, seen);
    if (found) return found;
  }
  return null;
}

export function packagesIn(inputs, basedir) {
  const found = new Map();
  for (const rel of Object.keys(inputs)) {
    const file = resolve(basedir, rel);
    const dir = packageDir(file);
    if (!dir) continue;
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    if (typeof pkg.name !== "string" || pkg.name.startsWith("@10x-wiki/")) continue;
    const key = `${pkg.name}@${pkg.version ?? ""}`;
    if (!found.has(key)) {
      found.set(key, {
        name: pkg.name,
        version: String(pkg.version ?? ""),
        licence: licenceOf(pkg),
        copyright: copyrightOf(dir, pkg),
      });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

export function renderNotice(packages) {
  const ordered = [...packages].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  const blocks = ordered.map(
    (pkg) =>
      `### ${pkg.name}\n- Version: ${pkg.version}\n- Licence: ${pkg.licence || "(none declared)"}\n- Copyright: ${pkg.copyright}`,
  );
  const fonts = FONTS.map(
    (font) => `### ${font.name}\n- Licence: ${font.licence}\n- Copyright: ${font.copyright}\n- Files: ${font.files.join(", ")}`,
  );
  return `10x Wiki Community Edition
Copyright (c) 2026 1617289 B.C. Ltd.

The public build is open source (AGPLv3), licence AGPL-3.0-only.
This file lists third-party software shipped with that build.
Generated by scripts/check-bundle-licences.mjs. Do not edit it by hand.

## Packages in the worker bundle

${blocks.join("\n\n")}

## Fonts

These files are static assets. They are not npm packages in the worker bundle, so they are not rows in docs/LICENCE-EXCEPTIONS.md.

${fonts.join("\n\n")}
`;
}

function exceptionsFor(rows, pkg) {
  const ids = new Set();
  for (const row of rows) {
    if (row.package !== pkg.name) continue;
    if (row.version !== "—" && row.version !== "*" && row.version !== pkg.version) continue;
    ids.add(row.licence);
  }
  return ids;
}

function bundleMetafile() {
  const buildInfo = spawnSync(process.execPath, [join(root, "scripts/write-build-info.mjs")], { cwd: root, encoding: "utf8" });
  if (buildInfo.status !== 0) {
    throw new Error(buildInfo.stderr || buildInfo.stdout || "write-build-info failed");
  }
  const out = mkdtempSync(join(tmpdir(), "10x-wiki-bundle-"));
  const meta = join(out, "meta.json");
  const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
  const result = spawnSync(
    process.execPath,
    [wrangler, "deploy", "--dry-run", "--outdir", out, "--metafile", meta],
    {
      cwd: join(root, "apps/worker"),
      encoding: "utf8",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
    },
  );
  if (result.status !== 0 || !existsSync(meta)) {
    const detail = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim();
    rmSync(out, { recursive: true, force: true });
    throw new Error(detail || "wrangler dry-run produced no metafile");
  }
  const json = JSON.parse(readFileSync(meta, "utf8"));
  rmSync(out, { recursive: true, force: true });
  const inputs = findInputs(json);
  if (!inputs) throw new Error("metafile has no esbuild inputs");
  return inputs;
}

function main() {
  const check = process.argv.includes("--check");
  const rows = exceptionsFrom(readFileSync(join(root, "docs/LICENCE-EXCEPTIONS.md"), "utf8"));
  const inputs = bundleMetafile();
  const packages = packagesIn(inputs, join(root, "apps/worker"));
  if (packages.length === 0) {
    console.error("Bundle scan found no third-party packages. The metafile was not the worker bundle.");
    process.exit(1);
  }
  const failures = [];
  for (const pkg of packages) {
    const tree = parseSpdx(pkg.licence);
    if (!tree) {
      failures.push(`${pkg.name}@${pkg.version}: licence ${JSON.stringify(pkg.licence)} is missing or not an SPDX expression`);
      continue;
    }
    const decision = decide(tree, exceptionsFor(rows, pkg));
    if (!decision.ok) failures.push(`${pkg.name}@${pkg.version}: ${decision.reason} (${pkg.licence})`);
  }
  if (failures.length) {
    console.error(`Bundle licence scan failed, ${failures.length} problem(s):`);
    for (const failure of failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  const notice = renderNotice(packages);
  const noticePath = join(root, "NOTICE");
  if (check) {
    const current = existsSync(noticePath) ? readFileSync(noticePath, "utf8") : "";
    if (current !== notice) {
      console.error("NOTICE is out of date. Run: node scripts/check-bundle-licences.mjs");
      process.exit(1);
    }
    console.log(`Bundle licence scan passed: ${packages.length} packages, NOTICE matches.`);
    return;
  }
  writeFileSync(noticePath, notice);
  console.log(`Bundle licence scan passed: ${packages.length} packages. Wrote NOTICE.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
