/**
 * S7: the zips "Download everything" makes open in ordinary tools, not only
 * in our own reader: Info-ZIP's unzip and Python's zipfile check every
 * entry's checksum and list the same files.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { zipStream } from "../../packages/surfaces/web/src/zip";

const dir = mkdtempSync(join(tmpdir(), "zip-compat-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function* entries() {
  yield { path: "README.txt", content: "hello\n" };
  yield { path: "manifest.json", content: JSON.stringify({ format: "10x-wiki-export" }) };
  yield { path: "bundles/leadership/memory/plan.md", content: "---\ntitle: Plan\n---\n\n" + "A plan. ".repeat(500) };
  yield { path: "bundles/leadership/raw/é-call.md", content: "Unicode ✓" };
  yield { path: "bundles/leadership/memory/empty.md", content: "" };
}

describe("zip compatibility", () => {
  it("unzip -t and Python's zipfile accept it and list the same files", async () => {
    const file = join(dir, "everything.zip");
    writeFileSync(file, new Uint8Array(await new Response(zipStream(entries(), new Date("2026-12-05T10:00:00Z"))).arrayBuffer()));
    const tested = execFileSync("unzip", ["-t", file], { encoding: "utf8" });
    expect(tested).toMatch(/No errors detected/);
    const listed = execFileSync("python3", ["-I", "-c", "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print('\\n'.join(z.namelist()))", file], { encoding: "utf8" });
    expect(listed.trim().split("\n")).toEqual(["README.txt", "manifest.json", "bundles/leadership/memory/plan.md", "bundles/leadership/raw/é-call.md", "bundles/leadership/memory/empty.md"]);
  });
});
