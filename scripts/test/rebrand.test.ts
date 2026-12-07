import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { views, type LicenceNotice } from "../../packages/surfaces/web/src/index.ts";

const repoRoot = join(import.meta.dirname, "..", "..");

/** Host chrome a fork should not have to edit. The product name comes from the brand package. */
const CLEAN = [
  "apps/worker/src/pages.ts",
  "apps/worker/src/worker.ts",
  "apps/worker/src/web.ts",
];

/**
 * Known "10x Wiki" leftovers, counted so a new one fails the test.
 * views.ts: the title and footer when the host passes no licence, and the not-set-up sentence.
 * index.ts: the leave-page fallback for the same case.
 * mcp: the words note (D75). Tests match that sentence, and a rebrand does not change it.
 */
const LEFTOVER: Record<string, number> = {
  "packages/surfaces/web/src/views.ts": 3,
  "packages/surfaces/web/src/index.ts": 1,
  "packages/surfaces/mcp/src/index.ts": 2,
};

describe("rebrand", () => {
  it("changes the rendered app when the brand package is replaced", async () => {
    const dir = mkdtempSync(join(tmpdir(), "brand-"));
    try {
      cpSync(join(repoRoot, "packages/brand"), dir, { recursive: true });
      const index = join(dir, "src/index.ts");
      const source = readFileSync(index, "utf8")
        .replaceAll("10x Wiki", "Northwind Notes")
        .replaceAll('"10x"', '"North"')
        .replaceAll('"Wiki"', '"wind"');
      writeFileSync(index, source);
      const runner = join(dir, "run.mjs");
      writeFileSync(
        runner,
        `import { licenceNotice } from ${JSON.stringify(pathToFileURL(index).href)};\nprocess.stdout.write(JSON.stringify(licenceNotice("1.0.0", "abc123")));\n`,
      );
      const notice = JSON.parse(execFileSync(process.execPath, ["--experimental-strip-types", runner], { encoding: "utf8" })) as LicenceNotice;
      expect(notice.productName).toBe("Northwind Notes");
      expect(notice.editionName).toBe("Northwind Notes Community Edition");
      const html = views.documentHtml("Home", views.signIn("/sign-in/start", notice), { version: "1.0.0", licence: notice });
      expect(html).toContain("Northwind Notes");
      expect(html).toContain(">North<");
      expect(html).not.toContain("10x Wiki");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not hardcode the product name in the host chrome", () => {
    for (const rel of CLEAN) {
      expect(readFileSync(join(repoRoot, rel), "utf8"), rel).not.toContain("10x Wiki");
    }
    for (const [rel, count] of Object.entries(LEFTOVER)) {
      const found = readFileSync(join(repoRoot, rel), "utf8").match(/10x Wiki/g)?.length ?? 0;
      expect(found, rel).toBe(count);
    }
  });

  it("ships the brand favicon", () => {
    const logo = readFileSync(join(repoRoot, "packages/brand/assets/favicon.svg"));
    const shipped = readFileSync(join(repoRoot, "apps/worker/public/assets/icons/favicon.svg"));
    expect(Buffer.compare(logo, shipped)).toBe(0);
  });
});

describe("brand assets stay in sync", () => {
  it("copies the logo from the brand package", () => {
    execFileSync(process.execPath, ["scripts/sync-brand-assets.mjs"], { cwd: repoRoot });
    const logo = readFileSync(join(repoRoot, "packages/brand/assets/favicon.svg"));
    const shipped = readFileSync(join(repoRoot, "apps/worker/public/assets/icons/favicon.svg"));
    expect(Buffer.compare(logo, shipped)).toBe(0);
  });
});
