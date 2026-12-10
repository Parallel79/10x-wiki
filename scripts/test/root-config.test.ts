/**
 * Cloudflare's "Import a repository" runs `npx wrangler deploy` at the repo
 * root by default. So the Worker's config lives at the root, and its build
 * command does all the preparation a deploy needs (docs/QUICK-INSTALL.md Q1).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..");
/** JSONC: drop line comments that start a line or follow whitespace (not "//" inside URLs). */
const config = JSON.parse(readFileSync(join(root, "wrangler.jsonc"), "utf8").replace(/(^|\s)\/\/.*$/gm, "$1")) as {
  main: string;
  assets: { directory: string };
  build: { command: string };
};

describe("the Worker's Wrangler config is at the repo root (Q1)", () => {
  it("is the only one: apps/worker has none of its own", () => {
    for (const name of ["wrangler.jsonc", "wrangler.json", "wrangler.toml", "wrangler.screens.jsonc"]) {
      expect(existsSync(join(root, "apps", "worker", name))).toBe(false);
    }
  });

  it("points into apps/worker for the entry and the static assets", () => {
    expect(config.main).toBe("apps/worker/src/index.ts");
    expect(existsSync(join(root, config.main))).toBe(true);
    expect(existsSync(join(root, config.assets.directory, "_headers"))).toBe(true);
  });

  it("its build command does every preparation step, so a plain deploy needs nothing else", () => {
    for (const step of ["scripts/worker-name.mjs check", "scripts/write-build-info.mjs", "scripts/sync-brand-assets.mjs", "scripts/build-assets.mjs"]) {
      expect(config.build.command).toContain(step);
      expect(existsSync(join(root, step.split(" ")[0]!))).toBe(true);
    }
  });
});
