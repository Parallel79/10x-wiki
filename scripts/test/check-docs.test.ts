/**
 * The user guide stays current (D161): llms.txt and llms-full.txt match the
 * pages, links work, releases name the pages they changed, and a pull request
 * that changes what people or AIs see changes the guide or says why not.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error: plain .mjs build scripts, no type declarations
import { GUIDE, buildLlmsFull, guidePages, listedPages } from "../build-guide-llms.mjs";
import {
  addedDecisions,
  anchors,
  decisions,
  docsLine,
  guidePaths,
  indexProblems,
  linkProblems,
  links,
  pullRequestProblems,
  releaseProblems,
  slug,
  suggestedLine,
  userFacing,
  // @ts-expect-error: a plain .mjs build script, no type declarations
} from "../check-docs.mjs";

const root = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(GUIDE, p), "utf8");
type Decision = { id: string; title: string; text: string };
const decision = (text: string, id = "D900"): Decision => ({ id, title: "Something (2026-12-20)", text });

describe("the guide as it stands", () => {
  const pages: string[] = guidePages();
  const files = new Map(pages.map((p) => [p, read(p)]));
  files.set("llms.txt", read("llms.txt"));

  it("has no working notes among its pages", () => {
    expect(pages.filter((p) => /(^|\/)[A-Z0-9-]+\.md$/.test(p))).toEqual([]);
  });

  it("lists every page in llms.txt, and nothing else (check 2)", () => {
    expect(indexProblems(pages, listedPages(read("llms.txt")))).toEqual([]);
  });

  it("has a current llms-full.txt (check 1)", () => {
    expect(read("llms-full.txt")).toBe(buildLlmsFull().text);
  });

  it("has no broken links (check 3)", () => {
    expect(linkProblems(files, new Set(["llms-full.txt"]))).toEqual([]);
  });
});

describe("check 2: llms.txt and the pages agree", () => {
  it("names a page llms.txt leaves out, and one it lists that's gone", () => {
    const found = indexProblems(["index.md", "web/new.md"], ["index.md", "web/gone.md"]);
    expect(found).toEqual([expect.stringContaining("web/new.md isn't in llms.txt"), expect.stringContaining("llms.txt lists web/gone.md, which doesn't exist")]);
  });
});

describe("check 3: links", () => {
  it("makes GitHub's anchors from headings, and reads <a id>", () => {
    expect(slug("1. Ask two things before giving steps")).toBe("1-ask-two-things-before-giving-steps");
    expect(slug("Change what it may reach")).toBe("change-what-it-may-reach");
    expect(slug("Search sources with `search_sources`")).toBe("search-sources-with-search_sources");
    expect(slug("Admin → Health")).toBe("admin--health");
    const a = anchors('<a id="not-a-member"></a>\n## Steps\n## Steps\n```\n## Not a heading\n```\n');
    expect([...a].sort()).toEqual(["not-a-member", "steps", "steps-1"]);
  });

  it("skips links inside code", () => {
    expect(links("See `[x](nope.md)` and\n```\n[y](nope.md)\n```\n[z](yes.md)").map((l: { target: string }) => l.target)).toEqual(["yes.md"]);
  });

  const files = new Map([
    ["index.md", "# Home\n[Edit](web/edit.md#steps) [Out](https://example.com) [Mail](mailto:a@example.com) [Here](#home)\n"],
    ["web/edit.md", "# Edit\n## Steps\n![The editor](../images/editor.png)\n"],
    ["llms.txt", "[Home](index.md) [All](llms-full.txt)\n"],
  ]);
  const others = new Set(["images/editor.png", "llms-full.txt"]);

  it("passes good links, anchors and images", () => {
    expect(linkProblems(files, others)).toEqual([]);
  });

  it.each([
    ["a missing page", "[x](web/gone.md)", "web/gone.md doesn't exist"],
    ["a missing anchor", "[x](web/edit.md#nowhere)", "web/edit.md has no anchor #nowhere"],
    ["a missing anchor on the same page", "[x](#nowhere)", "index.md has no anchor #nowhere"],
    ["a link out of the guide", "[x](../SPEC.md)", "leaves the guide"],
    ["a missing image", "![A picture](images/gone.png)", "images/gone.png doesn't exist"],
    ["an image without alt text", "![](images/editor.png)", "has no alt text"],
    ["a remote image", "![A picture](https://example.com/a.png)", "is remote"],
    ["an <img> without alt text", '<img src="images/editor.png">', "has no alt text"],
    ["a script link", "[x](javascript:alert(1))", "isn't a page, a web address or an email address"],
  ])("fails %s", (_name, link, message) => {
    const broken = new Map(files);
    broken.set("index.md", `${files.get("index.md")}\n${link}\n`);
    const found: string[] = linkProblems(broken, others);
    expect(found).toEqual([expect.stringContaining(message)]);
    expect(found[0]).toMatch(/^index\.md:\d+: /);
  });
});

describe("the decisions log", () => {
  const log = readFileSync(join(root, "docs/DECISIONS.md"), "utf8");

  it("splits into decisions with their text", () => {
    const all: Decision[] = decisions(log);
    expect(all.find((d) => d.id === "D160")?.text).toContain("0.5.0");
    expect(addedDecisions(log, log)).toEqual([]);
  });

  it('reads a "Docs:" line in the forms the log uses', () => {
    expect(docsLine("- **What:** x\n- **Docs:** web/a.md, ai/b.md\n")).toBe("web/a.md, ai/b.md");
    expect(docsLine("Docs: none, because nothing changed\n")).toBe("none, because nothing changed");
    expect(docsLine("- Docs: none\n")).toBe("none");
    expect(docsLine("- **What:** no line here\n")).toBeNull();
    expect(docsLine("")).toBeNull();
  });
});

describe("check 4: a release names the guide pages it changed", () => {
  const versions = { before: "0.5.0", after: "0.6.0" };
  const changed = ["web/edit-a-page.md", "whats-new.md"];

  it("doesn't apply when VERSION is unchanged", () => {
    expect(releaseProblems({ before: "0.5.0", after: "0.5.0" }, [], changed)).toEqual([]);
  });

  it('fails a release with no "Docs:" line', () => {
    expect(releaseProblems(versions, [decision("- **What:** 0.6.0.\n")], changed)).toEqual([expect.stringContaining('no new decision has a "Docs:" line')]);
  });

  it("fails a line that leaves a changed page out", () => {
    expect(releaseProblems(versions, [decision("- **Docs:** web/edit-a-page.md\n")], changed)).toEqual([expect.stringContaining("leaves out guide pages changed since 0.5.0: whats-new.md")]);
  });

  it("fails a line that names a page that didn't change", () => {
    const line = "- **Docs:** web/edit-a-page.md, whats-new.md, faq.md\n";
    expect(releaseProblems(versions, [decision(line)], changed)).toEqual([expect.stringContaining("didn't change since 0.5.0: faq.md")]);
  });

  it('fails "none" when pages changed, and "none" without a reason', () => {
    expect(releaseProblems(versions, [decision("- **Docs:** none, because small\n")], changed)).toEqual([expect.stringContaining('says "Docs: none"')]);
    expect(releaseProblems(versions, [decision("- **Docs:** none\n")], [])).toEqual([expect.stringContaining("needs a reason")]);
  });

  it("passes the right list, with or without docs/guide/ in front", () => {
    expect(releaseProblems(versions, [decision("- **Docs:** web/edit-a-page.md, docs/guide/whats-new.md\n")], changed)).toEqual([]);
    expect(releaseProblems(versions, [decision("- **Docs:** none, because only the build changed\n")], [])).toEqual([]);
  });

  it("counts guide pages only, not the working notes D161 moved out", () => {
    expect(guidePaths(["docs/guide/VERIFICATION.md", "docs/guide/web/a.md", "docs/guide/llms-full.txt", "docs/SPEC.md", "docs/guide/faq.md"])).toEqual(["faq.md", "web/a.md"]);
  });

  it("suggests the line to paste", () => {
    expect(suggestedLine(changed)).toBe("- **Docs:** web/edit-a-page.md, whats-new.md");
    expect(suggestedLine([])).toBe("- **Docs:** none, because …");
  });
});

describe("check 5: what people and AIs see changes with the guide", () => {
  const code = ["packages/surfaces/web/src/views.ts"];

  it("counts the surfaces, core, the host Worker, the installer and the CLI, not tests or dev-only files", () => {
    expect(userFacing("packages/surfaces/mcp/src/index.ts")).toBe(true);
    expect(userFacing("packages/core/src/guides.ts")).toBe(true);
    expect(userFacing("apps/worker/src/setup.ts")).toBe(true);
    expect(userFacing("apps/installer/src/installer.ts")).toBe(true);
    expect(userFacing("apps/cli/src/main.ts")).toBe(true);
    expect(userFacing("apps/worker/src/web-pages.test.ts")).toBe(false);
    expect(userFacing("apps/worker/src/a2.measure.ts")).toBe(false);
    expect(userFacing("apps/worker/src/dev-screens.ts")).toBe(false);
    expect(userFacing("apps/worker/src/version.ts")).toBe(false);
    expect(userFacing("packages/adapters/artifacts/src/index.ts")).toBe(false);
    expect(userFacing("scripts/check-docs.mjs")).toBe(false);
    expect(userFacing("docs/SPEC.md")).toBe(false);
  });

  it("fails a change to what people see with no guide change and no reason", () => {
    expect(pullRequestProblems(code, [], "")).toEqual([expect.stringContaining("no page in docs/guide")]);
    expect(pullRequestProblems(code, [], "Docs: none")).toEqual([expect.stringContaining("no page in docs/guide")]);
  });

  it("passes with a guide change", () => {
    expect(pullRequestProblems([...code, "docs/guide/web/browse.md"], [], "")).toEqual([]);
  });

  it('passes with "Docs: none, because …" in the description or a new decision', () => {
    expect(pullRequestProblems(code, [], "Fixes a typo.\n\nDocs: none, because the text didn't change.")).toEqual([]);
    expect(pullRequestProblems(code, [decision("- **Docs:** none, because it's a refactor.\n")], "")).toEqual([]);
  });

  it("ignores a change that touches nothing people see", () => {
    expect(pullRequestProblems(["scripts/check-docs.mjs", "apps/worker/src/web.test.ts"], [], "")).toEqual([]);
  });
});
