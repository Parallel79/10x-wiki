/**
 * The spec moves with the decisions that change it, and decision numbers
 * don't collide between worktrees (D133).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs build script, no type declarations
import { headings, problems, specTarget } from "../check-spec.mjs";

const root = join(import.meta.dirname, "..", "..");
const decisions = readFileSync(join(root, "docs/DECISIONS.md"), "utf8");
const add = (text: string, entry: string) => `${text}\n\n${entry}\n- **What:** something.\n`;

describe("which spec a decision says it changes", () => {
  it("reads the markers the log uses", () => {
    expect(specTarget("brief: one read-only call (2026-12-10) — spec 8 change")).toBe("docs/SPEC.md");
    expect(specTarget("A change's kind is core's (2026-12-07) — spec 2.2 and spec 6 change")).toBe("docs/SPEC.md");
    expect(specTarget("New bundle in the left panel (2026-12-06) — UI-SPEC change, approved by Shahed")).toBe("docs/UI-SPEC.md");
    expect(specTarget("Checks in a new place (2026-12-20) — HEALTH-CHECK.md change")).toBe("docs/HEALTH-CHECK.md");
  });

  it("ignores a title that only mentions the spec", () => {
    expect(specTarget("Package layout follows spec 2.1")).toBeNull();
    expect(specTarget("Interface shapes (spec 2.2, 2.3)")).toBeNull();
    expect(specTarget("Write path details in core (spec 6)")).toBeNull();
  });
});

describe("the real decisions log", () => {
  it("passes as it stands", () => {
    expect(problems(decisions, decisions, [])).toEqual([]);
  });

  it("allows only licensing phase 1's own D1 to D4 twice", () => {
    const ids = headings(decisions).map((h: { id: string }) => h.id);
    const twice = [...new Set(ids.filter((id: string, i: number) => ids.indexOf(id) !== i))];
    expect(twice.sort()).toEqual(["D1", "D2", "D3", "D4"]);
  });
});

describe("a change that adds a decision", () => {
  const next = Math.max(...headings(decisions).map((h: { id: string }) => Number(h.id.slice(1)))) + 1;

  it("needs SPEC.md in the same diff when it says spec change", () => {
    const after = add(decisions, `### D${next}. Something new (2026-12-20) — spec 5 change`);
    expect(problems(decisions, after, ["docs/DECISIONS.md"])).toEqual([
      expect.stringContaining(`D${next} says it changes docs/SPEC.md`),
    ]);
    expect(problems(decisions, after, ["docs/DECISIONS.md", "docs/SPEC.md"])).toEqual([]);
  });

  it("needs the named spec, not SPEC.md, for UI-SPEC", () => {
    const after = add(decisions, `### D${next}. A new panel (2026-12-20) — UI-SPEC change`);
    expect(problems(decisions, after, ["docs/SPEC.md"])).toHaveLength(1);
    expect(problems(decisions, after, ["docs/UI-SPEC.md"])).toEqual([]);
  });

  it("asks for nothing when the decision changes no spec", () => {
    const after = add(decisions, `### D${next}. A test was flaky (2026-12-20)`);
    expect(problems(decisions, after, ["docs/DECISIONS.md"])).toEqual([]);
  });

  it("refuses a number another branch already took", () => {
    const merged = add(decisions, `### D${next}. Merged first (2026-12-20)`);
    const mine = add(merged, `### D${next}. Mine (2026-12-20)`);
    expect(problems(merged, mine, ["docs/DECISIONS.md"])).toEqual([
      expect.stringContaining(`D${next} is used more than once`),
    ]);
  });

  it("doesn't blame an old decision for a new one's number", () => {
    const after = add(decisions, `### D${next}. Fine (2026-12-20)`);
    expect(problems(decisions, after, ["docs/DECISIONS.md"])).toEqual([]);
  });
});
