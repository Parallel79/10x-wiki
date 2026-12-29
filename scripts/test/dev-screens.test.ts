/**
 * The screenshot entry (apps/worker/src/dev-screens.ts) has a fake sign-in.
 * It must never reach a deployed Worker: the deploy entry never imports it,
 * the deploy config never names it, and its own config has no public URL.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..");
const worker = join(root, "apps", "worker");
const read = (p: string) => readFileSync(join(worker, p), "utf8");
/** The Wrangler configs live at the repo root (docs/archive/QUICK-INSTALL.md Q1). */
const readRoot = (p: string) => readFileSync(join(root, p), "utf8");
/** JSONC: drop line comments that start a line or follow whitespace (not "//" inside URLs). */
const jsonc = (p: string) => JSON.parse(readRoot(p).replace(/(^|\s)\/\/.*$/gm, "$1")) as Record<string, unknown>;

/** Every file the deploy entry reaches through relative imports. Packages never import apps/. */
function reached(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?:import|export)[^"';]*?from\s*["'](\.[^"']+)["']|import\(\s*["'](\.[^"']+)["']\s*\)/g)) {
      const spec = m[1] ?? m[2]!;
      const base = resolve(dirname(file), spec);
      const found = [base, `${base}.ts`, join(base, "index.ts")].find((f) => existsSync(f) && f.endsWith(".ts"));
      if (found) visit(found);
    }
  };
  visit(join(worker, entry));
  return seen;
}

describe("the dev-only screenshot entry stays out of the deploy", () => {
  const deploy = jsonc("wrangler.jsonc");
  const screens = jsonc("wrangler.screens.jsonc");

  it("the deploy config's entry is apps/worker/src/index.ts and never names the dev entry", () => {
    expect(deploy.main).toBe("apps/worker/src/index.ts");
    expect(readRoot("wrangler.jsonc")).not.toMatch(/dev-screens|__dev/);
  });

  it("the deploy entry never imports the dev entry, directly or through another file", () => {
    const files = [...reached("src/index.ts")];
    expect(files.some((f) => f.endsWith("worker.ts"))).toBe(true); // the walk works
    expect(files.filter((f) => /dev-screens/.test(f))).toEqual([]);
    for (const f of files) expect(readFileSync(f, "utf8")).not.toContain("/__dev/");
  });

  it("the dev config has no public address and a different name", () => {
    expect(screens.main).toBe("apps/worker/src/dev-screens.ts");
    expect(screens.name).not.toBe(deploy.name);
    expect(screens.workers_dev).toBe(false);
    expect(screens.preview_urls).toBe(false);
    for (const key of ["route", "routes", "triggers"]) expect(screens).not.toHaveProperty(key);
  });

  it("the dev entry answers on localhost only", () => {
    const src = read("src/dev-screens.ts");
    expect(src).toMatch(/const LOCAL = new Set\(\["localhost", "127\.0\.0\.1", "\[::1\]"\]\)/);
    expect(src).toMatch(/if \(!LOCAL\.has\(url\.hostname\)\) return new Response\("Not found", \{ status: 404 \}\);/);
  });

  it("no npm script deploys with the dev config", () => {
    for (const pkg of ["package.json", join("..", "..", "package.json")]) {
      const scripts = (JSON.parse(read(pkg)) as { scripts?: Record<string, string> }).scripts ?? {};
      for (const cmd of Object.values(scripts)) if (/deploy/.test(cmd)) expect(cmd).not.toMatch(/screens/);
    }
  });
});

describe("each Worker config has its own Artifacts namespace and no preview addresses (review ST12, ID)", () => {
  it.each(["wrangler.jsonc", "wrangler.screens.jsonc"])("%s: the namespace is the Worker's name, and preview_urls is off", (file) => {
    const config = jsonc(file) as { name: string; preview_urls?: boolean; artifacts: { namespace: string }[] };
    expect(config.artifacts.map((a) => a.namespace)).toEqual([config.name]);
    expect(config.preview_urls).toBe(false);
  });
});
