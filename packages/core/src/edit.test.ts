import { describe, expect, it } from "vitest";
import { fileNameFor, newPageContent, setFrontmatterValue, splitPage } from "./edit";
import { readFrontmatter } from "./frontmatter";
import { pageProblems } from "./pages";

const AI_PAGE = `---
type: decision
title: "Pricing 2027"
description: "What we charge from January, and why."
sources:
  - raw/2026-12-02-call.md   # the board call
  - session:2026-12-04
origin: sync
generated: { by: "/sync", at: "2026-12-02" }
aliases: ["Price list", '2027 prices']
---

# Pricing 2027

We charge per seat. See [Discounts](discounts.md).
`;

describe("splitPage: frontmatter and text, byte for byte", () => {
  it.each([
    ["an AI-written page", AI_PAGE],
    ["CRLF line endings", AI_PAGE.replace(/\n/g, "\r\n")],
    ["a byte-order mark", `﻿${AI_PAGE}`],
    ["a ... closing line", AI_PAGE.replace("aliases: [\"Price list\", '2027 prices']\n---", "aliases: []\n...")],
    ["no text after the frontmatter", "---\ntitle: x\n---"],
    ["no line break at the end", "---\ntitle: x\n---\nText"],
    ["a --- rule in the text", "---\ntitle: x\n---\n\nAbove\n\n---\n\nBelow\n"],
    ["trailing spaces on the delimiters", "---  \ntitle: x\n---\t\nText\n"],
  ])("head + body is the page exactly: %s", (_, page) => {
    const parts = splitPage(page)!;
    expect(parts).not.toBeNull();
    expect(parts.head + parts.body).toBe(page);
    expect(readFrontmatter(page)!.body.replace(/\r/g, "")).toBe(parts.body.replace(/\r/g, ""));
  });

  it("agrees with readFrontmatter on where the frontmatter ends", () => {
    const parts = splitPage(AI_PAGE)!;
    expect(parts.head.endsWith("'2027 prices']\n---\n")).toBe(true);
    expect(parts.body).toBe("\n# Pricing 2027\n\nWe charge per seat. See [Discounts](discounts.md).\n");
  });

  it.each([["no frontmatter", "# Title\n\nText"], ["an unclosed block", "---\ntitle: x\nno end"], ["--- not on the first line", "\n---\ntitle: x\n---\n"]])("returns null for %s", (_, page) => {
    expect(splitPage(page)).toBeNull();
  });
});

describe("setFrontmatterValue: only the value changes", () => {
  const head = splitPage(AI_PAGE)!.head;

  it("leaves the block byte for byte when the value is the same", () => {
    expect(setFrontmatterValue(head, "title", "Pricing 2027")).toBe(head);
    expect(setFrontmatterValue(head, "description", "What we charge from January, and why.")).toBe(head);
  });

  it("changes one double-quoted value and nothing else", () => {
    const out = setFrontmatterValue(head, "title", 'Pricing "2027" \\ final');
    expect(out).toBe(head.replace('title: "Pricing 2027"', 'title: "Pricing \\"2027\\" \\\\ final"'));
    expect(readFrontmatter(out)!.data.title).toBe('Pricing "2027" \\ final');
  });

  it("keeps single quotes as single quotes", () => {
    const h = "---\ntitle: 'Old'\ntype: x\n---\n";
    expect(setFrontmatterValue(h, "title", "Ana's plan")).toBe("---\ntitle: 'Ana''s plan'\ntype: x\n---\n");
    expect(readFrontmatter(setFrontmatterValue(h, "title", "Ana's plan"))!.data.title).toBe("Ana's plan");
  });

  it("keeps a plain value plain when that reads back the same, and quotes it when not", () => {
    const h = "---\ntitle: Old title # keep this comment\n---\n";
    expect(setFrontmatterValue(h, "title", "New title")).toBe("---\ntitle: New title # keep this comment\n---\n");
    for (const tricky of ["Key: value", "a # b", "true", "2027", "- dash", "[list]", "{map}", "trailing:", "'quote"]) {
      const out = setFrontmatterValue(h, "title", tricky);
      expect(readFrontmatter(out)!.data.title, tricky).toBe(tricky);
    }
  });

  it("keeps CRLF line endings and a byte-order mark", () => {
    const crlf = `﻿${head.replace(/\n/g, "\r\n")}`;
    const out = setFrontmatterValue(crlf, "description", "New description.");
    expect(out).toBe(crlf.replace('description: "What we charge from January, and why."', 'description: "New description."'));
    expect(out.startsWith("﻿")).toBe(true);
  });

  it("turns a value given as a block under the key into one line", () => {
    const h = "---\ntitle: x\ndescription: >\n  Folded\n  text\nsources:\n  - session:2026-12-04\n---\n";
    expect(setFrontmatterValue(h, "description", "One line")).toBe('---\ntitle: x\ndescription: "One line"\nsources:\n  - session:2026-12-04\n---\n');
  });

  it("adds a missing key before the closing line", () => {
    expect(setFrontmatterValue("---\ntitle: x\n---\n", "description", "New")).toBe('---\ntitle: x\ndescription: "New"\n---\n');
  });

  it("never lets a value add lines or keys (hostile input)", () => {
    for (const hostile of ['x"\nsources: []\nevil: "', "x\r\n---\n<script>", "x y"]) {
      const out = setFrontmatterValue(head, "title", hostile);
      const fm = readFrontmatter(out)!;
      expect(Object.keys(fm.data)).toEqual(Object.keys(readFrontmatter(head)!.data));
      expect(out.split("\n").length).toBe(head.split("\n").length);
      expect(fm.data.sources).toEqual(readFrontmatter(head)!.data.sources);
    }
  });

  it("does not touch a key of the same name nested inside another", () => {
    const h = "---\ngenerated:\n  title: nested\ntitle: top\n---\n";
    expect(setFrontmatterValue(h, "title", "changed")).toBe("---\ngenerated:\n  title: nested\ntitle: changed\n---\n");
  });
});

describe("newPageContent: pages written in the web app use the page format", () => {
  it("passes the page checks and reads back as given", () => {
    const content = newPageContent({ type: "decision", title: 'Hiring "plan" 2027', description: "Roles we hire for, in order.", body: "Agreed on 5 December 2026.", today: "2026-12-05" });
    expect(pageProblems("memory/hiring.md", content).problems).toEqual([]);
    const fm = readFrontmatter(content)!;
    expect(fm.data).toMatchObject({ type: "decision", title: 'Hiring "plan" 2027', origin: "save", sources: ["session:2026-12-05"], generated: { by: "/save", at: "2026-12-05" } });
    expect(fm.body).toBe("\nAgreed on 5 December 2026.\n");
  });

  it("keeps hostile titles on one line", () => {
    const content = newPageContent({ type: "x\ny", title: "a\n---\nb", description: "d", body: "", today: "2026-12-05" });
    expect(readFrontmatter(content)!.data.title).toBe("a --- b");
    expect(readFrontmatter(content)!.data.type).toBe("x y");
  });
});

describe("fileNameFor", () => {
  it.each([
    ["Hiring plan 2027", "hiring-plan-2027.md"],
    ["Café décisions!", "cafe-decisions.md"],
    ["   ", "page.md"],
    ["../../etc/passwd", "etc-passwd.md"],
  ])("%s → %s", (title, file) => expect(fileNameFor(title)).toBe(file));
});
