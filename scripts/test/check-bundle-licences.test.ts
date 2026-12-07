import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script, no types
import { decide, exceptionsFrom, parseSpdx, renderNotice } from "../check-bundle-licences.mjs";

const repoRoot = join(import.meta.dirname, "..", "..");
const none = new Set<string>();

function verdict(expression: string, exceptions = none) {
  const tree = parseSpdx(expression);
  expect(tree, expression).not.toBeNull();
  return decide(tree, exceptions).ok as boolean;
}

describe("bundle licence allowlist", () => {
  it.each(["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD", "BlueOak-1.0.0", "CC0-1.0", "Unlicense"])(
    "allows %s",
    (id) => {
      expect(verdict(id)).toBe(true);
    },
  );

  it("accepts an OR when one side is allowed", () => {
    expect(verdict("MIT OR GPL-3.0-only")).toBe(true);
    expect(verdict("(Apache-2.0 OR MIT)")).toBe(true);
  });

  it("rejects an AND unless every side is allowed", () => {
    expect(verdict("MIT AND Apache-2.0")).toBe(true);
    expect(verdict("MIT AND GPL-3.0-only")).toBe(false);
  });

  it.each(["GPL-3.0-only", "LGPL-2.1", "AGPL-3.0-only", "SSPL-1.0", "BUSL-1.1", "Elastic-2.0", "PolyForm-Noncommercial-1.0.0", "CC-BY-NC-4.0"])(
    "denies %s even with an exception row",
    (id) => {
      expect(verdict(id, new Set([id]))).toBe(false);
    },
  );

  it("allows MPL-2.0 only when this package has an exception", () => {
    expect(verdict("MPL-2.0")).toBe(false);
    expect(verdict("MPL-2.0", new Set(["MPL-2.0"]))).toBe(true);
  });

  it("rejects a missing expression and a WITH clause", () => {
    expect(parseSpdx("")).toBeNull();
    expect(parseSpdx("SEE LICENSE IN LICENSE")).toBeNull();
    expect(verdict("Apache-2.0 WITH LLVM-exception")).toBe(false);
  });

  it("reads exception rows and ignores the empty one", () => {
    const text = readFileSync(join(repoRoot, "docs/LICENCE-EXCEPTIONS.md"), "utf8");
    expect(exceptionsFrom(text)).toEqual([]);
    const filled = text.replace(
      "| — | — | — | — | No exceptions. |",
      "| some-pkg | 1.2.3 | MPL-2.0 | Shahed | Filed licence. |",
    );
    expect(exceptionsFrom(filled)).toEqual([{ package: "some-pkg", version: "1.2.3", licence: "MPL-2.0", approver: "Shahed" }]);
  });

  it("renders packages in name order, then the fonts", () => {
    const notice = renderNotice([
      { name: "zod", version: "4.0.0", licence: "MIT", copyright: "Copyright Zod" },
      { name: "agents", version: "0.1.0", licence: "ISC", copyright: "Copyright Agents" },
    ]);
    expect(notice.indexOf("### agents")).toBeLessThan(notice.indexOf("### zod"));
    expect(notice).toContain("## Fonts");
    expect(notice).toContain("OFL-1.1");
    expect(notice).toContain("Bitstream-Vera");
    expect(notice).toContain("open source (AGPLv3)");
  });
});

describe("licence files", () => {
  it("passes the file, hash, manifest and wording check", () => {
    const out = execFileSync(process.execPath, ["scripts/check-licensing.mjs"], { cwd: repoRoot, encoding: "utf8" });
    expect(out).toContain("Licensing check passed");
  });
});
