/**
 * Cloudflare's "Import a repository" runs `npx wrangler deploy` at the repo
 * root by default. So the Worker's config lives at the root, and its build
 * command does all the preparation a deploy needs (docs/archive/QUICK-INSTALL.md Q1).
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

  it("the Worker package runs wrangler dev and deploy from the repo root, where the build command's paths resolve", () => {
    // Wrangler runs build.command in the directory it was started in, not the config's. Started in apps/worker
    // (as `-c ../../wrangler.jsonc` did), it looked for apps/worker/scripts/ and every dev and deploy failed.
    const scripts = (JSON.parse(readFileSync(join(root, "apps", "worker", "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
    expect(scripts.dev).toBe("cd ../.. && wrangler dev");
    expect(scripts.deploy).toBe("cd ../.. && wrangler deploy");
    // The build command's paths are the repo root's.
    for (const path of config.build.command.match(/scripts\/[\w-]+\.mjs/g)!) expect(existsSync(join(root, path))).toBe(true);
  });

  it("its build command does every preparation step, so a plain deploy needs nothing else", () => {
    for (const step of ["scripts/worker-name.mjs check", "scripts/write-build-info.mjs", "scripts/sync-brand-assets.mjs", "scripts/build-assets.mjs", "scripts/build-guide.mjs"]) {
      expect(config.build.command).toContain(step);
      expect(existsSync(join(root, step.split(" ")[0]!))).toBe(true);
    }
    // The guide's pages use the asset version build-assets writes (D162).
    expect(config.build.command.indexOf("build-guide.mjs")).toBeGreaterThan(config.build.command.indexOf("build-assets.mjs"));
  });
});
