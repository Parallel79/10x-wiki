/**
 * CI's test parts take about the same time each, and no file is missed or run
 * twice (D194).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs script, no type declarations
import { parts, SECONDS } from "../test-parts.mjs";

const root = join(import.meta.dirname, "..", "..");
const slow = Object.keys(SECONDS as Record<string, number>);
const share = (paths: string[], count: number) => parts(paths, count) as { seconds: number; paths: string[] }[];

describe("the test files in CI's parts", () => {
  it("every file is in exactly one part, listed or not, for any number of parts", () => {
    const all = [...slow, "packages/new/src/a.test.ts", "packages/new/src/b.test.ts"];
    for (const count of [1, 2, 3, 4, 7, 40]) {
      const out = share(all, count);
      expect(out).toHaveLength(count);
      expect(out.flatMap((p) => p.paths).sort()).toEqual([...all].sort());
    }
  });

  it("the parts are the same whatever order the files are found in: each runner works them out alone", () => {
    expect(share([...slow].reverse(), 4)).toEqual(share(slow, 4));
  });

  it("CI's parts are within a tenth of each other", () => {
    const list = /part: \[([^\]]+)\]/.exec(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"))![1]!;
    const seconds = share(slow, list.split(",").length).map((p) => p.seconds);
    expect(Math.max(...seconds)).toBeLessThan(Math.min(...seconds) * 1.1);
  });

  it("every listed file exists: after a rename or a split, its times move too", () => {
    expect(slow.filter((path) => !existsSync(join(root, path)))).toEqual([]);
  });
});
