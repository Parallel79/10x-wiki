import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = join(import.meta.dirname, "..", "..");
const assets = join(repoRoot, "apps", "worker", "public", "assets");

describe("the web app's scripts (S6, spec 7.1)", () => {
  execFileSync(process.execPath, [join(repoRoot, "scripts", "build-assets.mjs")], { cwd: repoRoot });

  it.each(["editor.js", "copy.js"])("%s is built into the static assets, with no eval and no way to run strings as code", (file) => {
    const js = readFileSync(join(assets, file), "utf8");
    expect(statSync(join(assets, file)).size).toBeGreaterThan(100);
    expect(js).not.toMatch(/\beval\(|new Function\(|setTimeout\(\s*["'`]|document\.write/);
    // No <style> elements or style attributes, which the CSP forbids (CSSOM is allowed).
    expect(js).not.toMatch(/createElement\(\s*["']style["']\)|setAttribute\(\s*["']style["']/);
    expect(js).not.toContain("sourceMappingURL");
  });

  it("keeps the licence notices of what it bundles", () => {
    expect(readFileSync(join(assets, "editor.js"), "utf8")).toMatch(/@license|MIT/);
  });

  it("is what every page loads, never inline", () => {
    const headers = readFileSync(join(repoRoot, "apps", "worker", "public", "_headers"), "utf8");
    expect(headers).toMatch(/\/assets\/\*\n\s+X-Content-Type-Options: nosniff/);
  });
});
