/**
 * The Artifacts namespace follows the Worker's name in a Cloudflare Git
 * build, and no deploy runs on a namespace that isn't its own
 * (docs/archive/QUICK-INSTALL.md Q2, review ST12, F22).
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs build script, no type declarations
import { ciName, configNames, mismatch, renamed } from "../worker-name.mjs";

const root = join(import.meta.dirname, "..", "..");
const config = readFileSync(join(root, "wrangler.jsonc"), "utf8");
const strip = (text: string) => JSON.parse(text.replace(/(^|\s)\/\/.*$/gm, "$1")) as { name: string; artifacts: { namespace: string }[] };

describe("the storage name follows the Worker's name (Q2)", () => {
  it("reads the name and namespace from the real config", () => {
    expect(configNames(config)).toEqual({ name: "10x-wiki", namespace: "10x-wiki" });
  });

  it("renames both, keeping every comment and every other setting", () => {
    const out = renamed(config, "wiki-two");
    const before = strip(config);
    const after = strip(out);
    expect(after.name).toBe("wiki-two");
    expect(after.artifacts.map((a) => a.namespace)).toEqual(["wiki-two"]);
    expect({ ...after, name: before.name, artifacts: before.artifacts }).toEqual(before);
    expect(out.match(/\/\/.*$/gm)).toEqual(config.match(/\/\/.*$/gm));
  });

  it("refuses a name that isn't a Worker name", () => {
    for (const bad of ["Wiki", "wiki two", "-wiki", "wiki-", "a".repeat(64), 'x", "main": "evil']) {
      expect(() => renamed(config, bad)).toThrow(/isn't a Worker name/);
    }
  });

  it("takes the Git build's name only when Cloudflare sets one", () => {
    expect(ciName({})).toBeNull();
    expect(ciName({ WRANGLER_CI_OVERRIDE_NAME: "  " })).toBeNull();
    expect(ciName({ WRANGLER_CI_OVERRIDE_NAME: "wiki-two" })).toBe("wiki-two");
  });

  it("stops a deploy whose storage isn't its own, and says how to fix it", () => {
    expect(mismatch(config, {})).toBeNull();
    expect(mismatch(config, { WRANGLER_CI_OVERRIDE_NAME: "10x-wiki" })).toBeNull();
    expect(mismatch(renamed(config, "wiki-two"), { WRANGLER_CI_OVERRIDE_NAME: "wiki-two" })).toBeNull();

    const git = mismatch(config, { WRANGLER_CI_OVERRIDE_NAME: "wiki-two" });
    expect(git).toContain('deployed as "wiki-two", but its storage (the Artifacts namespace) is "10x-wiki"');
    expect(git).toContain("Set the Build command to: npm run build");

    const local = mismatch(config.replace('"namespace": "10x-wiki"', '"namespace": "other"'), {});
    expect(local).toContain('deployed as "10x-wiki", but its storage (the Artifacts namespace) is "other"');
  });
});

describe("the commands, run as Cloudflare runs them", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  /** A copy of the script and the real config, so the repo's file is never touched. */
  const sandbox = () => {
    dir = mkdtempSync(join(tmpdir(), "worker-name-"));
    mkdirSync(join(dir, "scripts"));
    cpSync(join(root, "scripts", "worker-name.mjs"), join(dir, "scripts", "worker-name.mjs"));
    writeFileSync(join(dir, "wrangler.jsonc"), config);
    return dir;
  };
  const run = (at: string, command: string, env: Record<string, string>) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "WRANGLER_CI_OVERRIDE_NAME"));
    return spawnSync(process.execPath, [join(at, "scripts", "worker-name.mjs"), command], { env: { ...clean, ...env }, encoding: "utf8" });
  };

  it("follow, then check: a Git build named wiki-two deploys on storage wiki-two", () => {
    const at = sandbox();
    const follow = run(at, "follow", { WRANGLER_CI_OVERRIDE_NAME: "wiki-two" });
    expect(follow.status).toBe(0);
    expect(configNames(readFileSync(join(at, "wrangler.jsonc"), "utf8"))).toEqual({ name: "wiki-two", namespace: "wiki-two" });
    expect(run(at, "check", { WRANGLER_CI_OVERRIDE_NAME: "wiki-two" }).status).toBe(0);
  });

  it("check alone (the build command was cleared): the deploy stops", () => {
    const at = sandbox();
    const check = run(at, "check", { WRANGLER_CI_OVERRIDE_NAME: "wiki-two" });
    expect(check.status).toBe(1);
    expect(check.stderr).toContain("Set the Build command to: npm run build");
  });

  it("outside a Git build, follow changes nothing", () => {
    const at = sandbox();
    expect(run(at, "follow", {}).status).toBe(0);
    expect(readFileSync(join(at, "wrangler.jsonc"), "utf8")).toBe(config);
    expect(run(at, "check", {}).status).toBe(0);
  });
});
