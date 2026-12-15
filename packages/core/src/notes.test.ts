import { describe, expect, it } from "vitest";
import { frontmatterProblem, pageFacts } from "./notes";

describe("frontmatter that doesn't parse (bad-frontmatter)", () => {
  it("is an unclosed block or a top-level line that isn't key: value", () => {
    expect(frontmatterProblem("---\ntitle: x\n")).toMatch(/no closing ---/);
    expect(frontmatterProblem("---\ntitle: x\nthis is prose\n---\n")).toMatch(/^Line 3 .*"this is prose"/);
    expect(frontmatterProblem("---\nkey:value\n---\n")).toMatch(/Line 2/);
  });

  it("accepts YAML our reader doesn't follow, and notes without frontmatter", () => {
    expect(frontmatterProblem('---\ntitle: x\ndescription: >\n  long\n  text\ntags:\n  - a\n# comment\n"quoted key": 1\nmy key: v\nurl: https://x.example\n---\n')).toBeNull();
    expect(frontmatterProblem("# Just a note\n")).toBeNull();
  });
});

describe("what a note keeps about a page (D103)", () => {
  it("holds only pages that use the 10x keys to the format (H-D4)", () => {
    expect(pageFacts("memory/a.md", "---\ntags: [x]\naliases: [A]\n---\nText", null)).toMatchObject({ frontmatter: "ok", format: false, missing: [], aliases: ["A"] });
    expect(pageFacts("memory/a.md", "---\ntype: note\n---\nText", null)).toMatchObject({ format: true, missing: ["title", "description", "sources"] });
  });

  it("keeps links as written, sources, size and title", () => {
    const content = '---\ntype: reference\ntitle: "Prices"\ndescription: "What things cost."\nsources:\n  - raw/2026-12-01-call.md\n  - session:2026-12-01\nalias: Rates\n---\n\nSee [[Plan|the plan]] and [discounts](discounts.md).\n';
    expect(pageFacts("memory/prices.md", content, "2026-12-01T10:00:00.000Z")).toEqual({
      kind: "page",
      v: 1,
      changed: "2026-12-01T10:00:00.000Z",
      bytes: content.length,
      title: "Prices",
      frontmatter: "ok",
      format: true,
      missing: [],
      description: 17,
      aliases: ["Rates"],
      sources: ["raw/2026-12-01-call.md"],
      wiki: ["[[Plan|the plan]]"],
      links: ["discounts.md"],
      dropped: 0,
      replacedBy: null,
      name: null,
    });
    expect(pageFacts("memory/old.md", '---\ntitle: "Old"\nreplaced_by: memory/new.md\n---\nMoved.', null).replacedBy).toBe("memory/new.md"); // H-Q1
    expect(pageFacts("memory/dana.md", "---\nname: contact-dana\ndescription: Dana.\n---\nDana.", null).name).toBe("contact-dana"); // H5
  });

  it("keeps at most 500 links and counts the rest", () => {
    const f = pageFacts("memory/a.md", Array.from({ length: 600 }, (_, i) => `[[p${i}]]`).join(" "), null);
    expect([f.wiki.length, f.links.length, f.dropped]).toEqual([500, 0, 100]);
  });
});
