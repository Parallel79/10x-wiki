/**
 * The left panel's markup (UI-SPEC 2.2, answer 3), from a bundle index made
 * by hand. Through the whole surface, with core, in apps/worker/src/web-shell.test.ts.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_TERMS, type BundleSummary, type IndexEntry } from "@10x-wiki/core";
import { fillHtml } from "./html";
import { LEVEL_SIZE, leftPanel, levelItems, levelOf, validFolder } from "./shell";

const index = (entries: Record<string, string | null>) => new Map<string, IndexEntry>(Object.entries(entries).map(([path, title]) => [path, { title: title ?? path, description: title ? `About ${title}.` : null }]));
const bundle = (o: Partial<BundleSummary>): BundleSummary => ({ id: "b1", name: "Leadership", description: "", audience: "", owner: "", personal: false, role: "contributor", ...o });

describe("one level of the tree", () => {
  it("lists folders first (A to Z), then pages (A to Z by title)", () => {
    const level = levelOf(index({ "memory/zeta.md": "Alpha", "memory/b/x.md": "X", "memory/a/y.md": "Y", "memory/alpha.md": "Zulu", "memory/a/deep/z.md": "Z" }), "");
    expect(level.folders).toEqual(["a", "b"]);
    expect(level.pages.map((p) => p.title)).toEqual(["Alpha", "Zulu"]);
    expect(levelOf(index({ "memory/a/y.md": "Y", "memory/a/deep/z.md": "Z" }), "a")).toEqual({ folders: ["deep"], pages: [{ path: "memory/a/y.md", title: "Y", description: "About Y." }] });
  });

  it("shows a page with no description (a plain note, D90) like any other, and escapes every title and path", () => {
    const html = levelItems("b1", index({ "memory/plain.md": null, 'memory/<x>"&.md': '<img src=x onerror="alert(1)">' }), "", null).value;
    expect(html).not.toContain("needs fixing");
    expect(html).toContain('data-path="memory/plain.md"');
    expect(html).not.toContain("<img");
    expect(html).toContain("&#60;img src=x onerror=&#34;alert(1)&#34;&#62;");
    expect(html).toContain('data-path="memory/&#60;x&#62;&#34;&#38;.md"');
  });

  it(`sends ${LEVEL_SIZE} items at a time, then "Show more" from where it stopped`, () => {
    const many = index(Object.fromEntries(Array.from({ length: 450 }, (_, i) => [`memory/p${String(i).padStart(3, "0")}.md`, `Page ${String(i).padStart(3, "0")}`])));
    const first = levelItems("b1", many, "", null).value;
    expect(first.match(/role="treeitem"/g)).toHaveLength(LEVEL_SIZE);
    expect(first).toContain('data-after="300">Show 150 more</button>');
    expect(first).toContain('aria-setsize="450"');
    const rest = levelItems("b1", many, "", null, 300).value;
    expect(rest.match(/role="treeitem"/g)).toHaveLength(150);
    expect(rest).toContain('aria-posinset="301"');
    expect(rest).not.toContain("Show");
  });

  it("says so when a bundle has no pages, or a folder has none any more", () => {
    expect(levelItems("b1", null, "", null).value).toContain("No pages yet");
    expect(levelItems("b1", index({}), "gone", null).value).toContain("No pages here");
  });

  it("takes folder paths only: no empty parts, no dots, no backslashes", () => {
    for (const ok of ["", "people", "projects/atlas", "a-b/c_d"]) expect(validFolder(ok)).toBe(true);
    for (const bad of ["/", "a//b", "..", "a/../b", "./a", "a\\b", "a/", "x".repeat(501)]) expect(validFolder(bad)).toBe(false);
  });
});

describe("the panel", () => {
  it("puts the person's own personal bundle first, then the others A to Z", () => {
    const html = leftPanel({
      bundles: [bundle({ id: "z", name: "Zebra" }), bundle({ id: "mine", name: "My notes", personal: true, owner: "me" }), bundle({ id: "a", name: "Alpha", role: "viewer" })],
      me: "me",
      at: null,
    }).value;
    expect([...html.matchAll(/data-kind="bundle" data-bundle="([^"]+)"/g)].map((m) => m[1])).toEqual(["mine", "a", "z"]);
    expect(html).toContain(">Viewer</span>");
    expect(fillHtml(html, DEFAULT_TERMS)).toContain("3 memory banks");
    expect(html).not.toContain('name="b"');
  });

  it("marks Skills on its own screens only (PAR-102)", () => {
    const at = (skills?: "page" | "true" | null) => leftPanel({ bundles: [], me: "me", at: null, ...(skills === undefined ? {} : { skills }) }).value;
    expect(at("page")).toContain('href="/skills" aria-current="page"');
    expect(at("true")).toContain('href="/skills" aria-current="true"');
    for (const none of [undefined, null]) expect(at(none)).toContain('<a class="row skills-row" href="/skills">');
  });

  it("opens the current bundle when its index was read, and leaves it to the browser when not", () => {
    const at = { bundle: "b1", path: "memory/pricing.md", current: true };
    const read = leftPanel({ bundles: [bundle({})], me: "me", at, index: index({ "memory/pricing.md": "Pricing" }) }).value;
    expect(read).toContain('aria-expanded="true" data-kind="bundle"');
    expect(read).toContain('aria-current="page"');
    const unread = leftPanel({ bundles: [bundle({})], me: "me", at }).value;
    expect(unread).toContain('aria-expanded="false" data-kind="bundle"');
    expect(unread).not.toContain("Pricing");
  });
});
