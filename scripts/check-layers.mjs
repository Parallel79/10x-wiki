#!/usr/bin/env node
// Enforces the layer rules in spec 2.1 (see layers.json).
//
// Every restricted package may import only: its own files (relative paths that
// stay inside the package), the bare specifiers on its allow-list, and, in
// test files, the test runner. Anything else fails, including `cloudflare:*`,
// `node:*`, vendor SDKs, other workspace packages and relative paths that
// escape the package. Packages marked allowVendor may also import any package
// that is not one of ours. A layer's packageAllow adds libraries for one named
// package only (D38). The same rules apply to package.json dependencies.
//
// Allow-listing (not deny-listing) means a new vendor SDK cannot slip in
// under a name nobody thought to block.
//
// Usage: node scripts/check-layers.mjs [repoRoot]   exit 1 on any violation.

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve, relative, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const OURS = "@10x-wiki/";

export function checkLayers(root) {
  const config = JSON.parse(readFileSync(join(root, "layers.json"), "utf8"));
  const violations = [];
  const seen = new Set();

  for (const [layer, rule] of Object.entries(config.layers)) {
    for (const pkgDir of expand(root, rule.packages)) {
      seen.add(pkgDir);
      const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
      const where = relative(root, pkgDir);
      const extra = rule.packageAllow?.[where.split(sep).join("/")] ?? [];

      for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
        for (const dep of Object.keys(pkg[field] ?? {})) {
          if (!allowed(dep, rule, false, config, extra))
            violations.push(`${where}/package.json: ${layer} may not depend on "${dep}" (${field})`);
        }
      }

      for (const file of sourceFiles(pkgDir)) {
        const isTest = TEST_FILE.test(file);
        const rel = relative(root, file);
        for (const { spec, line } of importsOf(readFileSync(file, "utf8"))) {
          if (spec === null) {
            violations.push(`${rel}:${line}: non-literal dynamic import or require cannot be checked`);
          } else if (spec.startsWith(".") || spec.startsWith("/")) {
            const target = resolve(dirname(file), spec);
            if (target !== pkgDir && !target.startsWith(pkgDir + sep))
              violations.push(`${rel}:${line}: relative import "${spec}" leaves the package`);
          } else if (!allowed(spec, rule, isTest, config, extra)) {
            violations.push(`${rel}:${line}: ${layer} may not import "${spec}"`);
          }
        }
      }
    }
  }

  // Every workspace package must be classified, so a new one cannot dodge the check.
  const unchecked = new Set(expand(root, config.unchecked ?? []));
  for (const pkgDir of workspacePackages(root)) {
    if (!seen.has(pkgDir) && !unchecked.has(pkgDir))
      violations.push(`${relative(root, pkgDir)}: package is not assigned to a layer in layers.json`);
  }
  return violations;
}

function allowed(spec, rule, isTest, config, extra = []) {
  const name = packageName(spec);
  if (rule.allow.includes(name)) return true;
  if (extra.includes(name)) return true; // packageAllow: this one package only
  if (isTest && config.testOnlyImports.includes(name)) return true;
  if (rule.allowVendor && !name.startsWith(OURS)) return true;
  return false;
}

function packageName(spec) {
  if (spec.includes(":")) return spec; // node:fs, cloudflare:workers, ...
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

// Returns [{ spec, line }]; spec is null for a non-literal dynamic import/require.
// Comments are dropped and string literals are swapped for numbered
// placeholders first, so text inside comments or strings is never mistaken
// for an import.
export function importsOf(source) {
  const { code, strings } = mask(source);
  const out = [];
  const lineAt = (i) => code.slice(0, i).split("\n").length;
  const S = String.raw`(["'])\u0000(\d+)\1`; // a masked plain string literal
  const statics = [
    // import x from "y"; import { a } from "y"; import type T from "y"; export * from "y"; export { a } from "y"
    new RegExp(String.raw`\b(?:import|export)\s+(?:type\s+)?[^"'\u0060;()]*?\bfrom\s*` + S, "g"),
    // import "y";
    new RegExp(String.raw`\bimport\s*` + S, "g"),
  ];
  for (const re of statics)
    for (const m of code.matchAll(re)) out.push({ spec: strings[Number(m[2])], line: lineAt(m.index) });

  // import("y"), require("y"), import x = require("y"), and non-literal forms
  for (const m of code.matchAll(/(?<![\w$.])(import|require)\s*\(/g)) {
    const rest = code.slice(m.index + m[0].length);
    const lit = rest.match(new RegExp(String.raw`^\s*(["'\u0060])\u0000(\d+)\1\s*[,)]`));
    const text = lit ? strings[Number(lit[2])] : undefined;
    out.push({ spec: text !== undefined && !text.includes("${") ? text : null, line: lineAt(m.index) });
  }
  return out;
}

// Drops comments (keeping newlines) and replaces each string or template
// literal with its quote, a NUL and an index into `strings`. A heuristic, not
// a parser: code inside a template's ${...} is masked too, which only matters
// for a dynamic import written inside a template string.
function mask(src) {
  let code = "";
  const strings = [];
  for (let i = 0; i < src.length; ) {
    const c = src[i], n = src[i + 1];
    if (c === "/" && n === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      code += src.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      const body = src.slice(i + 1, j);
      strings.push(body);
      code += c + "\u0000" + (strings.length - 1) + c + body.replace(/[^\n]/g, ""); // keep line numbers
      i = j + 1;
    } else {
      code += c;
      i++;
    }
  }
  return { code, strings };
}

function sourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".wrangler"].includes(entry.name) || entry.name.startsWith(".")) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(p));
    else if (SOURCE_EXT.test(entry.name) && !entry.name.endsWith(".d.ts")) files.push(p);
  }
  return files;
}

// Supports "dir" and "dir/*" patterns, which is all the workspace uses.
function expand(root, patterns) {
  const dirs = [];
  for (const pattern of patterns) {
    if (pattern.endsWith("/*")) {
      const base = join(root, pattern.slice(0, -2));
      if (!existsSync(base)) continue;
      for (const name of readdirSync(base)) {
        const p = join(base, name);
        if (statSync(p).isDirectory() && existsSync(join(p, "package.json"))) dirs.push(p);
      }
    } else if (existsSync(join(root, pattern, "package.json"))) {
      dirs.push(join(root, pattern));
    }
  }
  return dirs;
}

function workspacePackages(root) {
  const { workspaces = [] } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  return expand(root, workspaces);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), ".."));
  const violations = checkLayers(root);
  if (violations.length) {
    console.error(`Layer check failed (spec 2.1), ${violations.length} violation(s):`);
    for (const v of violations) console.error(`  ${v}`);
    process.exit(1);
  }
  console.log("Layer check passed: core imports no vendor SDK; all layers within spec 2.1.");
}
