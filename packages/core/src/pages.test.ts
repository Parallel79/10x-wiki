import { describe, expect, it } from "vitest";
import { readFrontmatter } from "./frontmatter";
import { appendLog, NOTE, parseIndex, renderIndex } from "./generated";
import { MAX_PAGE_BYTES, MAX_SEARCH_INPUT, pageProblems, pathProblem, plainText, searchText, titleOf, utf8Length } from "./pages";
import { setFrontmatterValue } from "./edit";

const good = `---
type: reference
title: "Class prices"
description: "What each class costs, and since when."
sources:
  - raw/2026-12-03-pricing-call.md
  - session:2026-12-03
origin: sync
generated: { by: "/sync", at: "2026-12-03" }
aliases: ["Rates", 'Fees']
---

# Class prices
`;

describe("frontmatter", () => {
  it("reads the page format", () => {
    expect(readFrontmatter(good)?.data).toEqual({
      type: "reference",
      title: "Class prices",
      description: "What each class costs, and since when.",
      sources: ["raw/2026-12-03-pricing-call.md", "session:2026-12-03"],
      origin: "sync",
      generated: { by: "/sync", at: "2026-12-03" },
      aliases: ["Rates", "Fees"],
    });
  });

  it("reads block maps, escapes, commas inside quotes and CRLF", () => {
    const fm = readFrontmatter('---\r\ntitle: "A, \\"quoted\\" title"\r\ngenerated:\r\n  by: /save\r\n  at: 2026-12-04\r\n---\r\nbody');
    expect(fm?.data).toEqual({ title: 'A, "quoted" title', generated: { by: "/save", at: "2026-12-04" } });
    expect(fm?.body).toBe("body");
  });

  it("returns null without a frontmatter block", () => {
    expect(readFrontmatter("# Just a heading\n")).toBeNull();
    expect(readFrontmatter("---\ntitle: never closed\n")).toBeNull();
  });
});

describe("page format", () => {
  it("accepts a good page and lists the sources to check", () => {
    expect(pageProblems("memory/prices.md", good)).toEqual({ problems: [], sources: ["raw/2026-12-03-pricing-call.md"] });
  });

  it("names every problem", () => {
    const { problems } = pageProblems(
      "memory/x.md",
      `---\ntitle: X\ndescription: "${"d".repeat(201)}"\nsources: []\norigin: query\ngenerated: { by: "/me", at: "today" }\naliases: nope\n---\n`,
    );
    expect(problems).toEqual([
      'memory/x.md: "type" is missing or empty.',
      'memory/x.md: "description" is over 200 characters.',
      'memory/x.md: "sources" needs at least one entry.',
      'memory/x.md: "generated" needs by (/sync, /save or /health-check) and at (YYYY-MM-DD).',
      'memory/x.md: "aliases" must be a list of text.',
    ]);
  });

  it("refuses a filed answer citing anything but memory/ pages, and the generated pages as sources", () => {
    const page = good.replace("origin: sync", "origin: query").replace("session:2026-12-03", "memory/index.md");
    expect(pageProblems("memory/a.md", page).problems).toEqual([
      'memory/a.md: "memory/index.md" is generated and can\'t be a source.',
      "memory/a.md: a filed answer (origin: query) may cite only memory/ pages.",
    ]);
  });

  it.each([
    ["memory/a.md", null],
    ["memory/people/ana.md", null],
    ["raw/2026-12-04-call.md", null],
    ["raw/2026/transcript.txt", null],
    ["memory/index.md", "memory/index.md is generated after every change. Don't write it."],
    ["memory/log.md", "memory/log.md is generated after every change. Don't write it."],
    ["memory/a.txt", "Wiki pages are markdown files ending in .md."],
    ["notes.md", "Pages go under memory/ and sources under raw/."],
    ["raw", "Pages go under memory/ and sources under raw/."],
    ["memory/../raw/x.md", expect.stringContaining("no empty, '.' or '..' parts")],
    ["memory//a.md", expect.stringContaining("no empty")],
    ["memory/.hidden.md", expect.stringContaining("hidden")],
    ["memory\\a.md", "A path may not contain backslashes or control characters."],
  ])("path %s", (path, problem) => {
    expect(pathProblem(path)).toEqual(problem);
  });

  it("takes the title from frontmatter, then the first heading, then the file name", () => {
    expect(titleOf("memory/p.md", good)).toEqual({ title: "Class prices", description: "What each class costs, and since when." });
    expect(titleOf("memory/p.md", "intro\n# Heading\n")).toEqual({ title: "Heading", description: null });
    expect(titleOf("memory/folder/my-page.md", "no heading")).toEqual({ title: "my-page", description: null });
  });

  it("counts UTF-8 bytes", () => {
    expect(utf8Length("aé☕😀")).toBe(1 + 2 + 3 + 4);
  });
});

describe("generated index", () => {
  it("renders the 10x Brain format, sorted, and reads its own output back exactly", () => {
    const entries = new Map([
      ["memory/zeta.md", { title: "Zeta [draft]", description: "Last *one*." }],
      ["memory/people/ana silva.md", { title: "Ana", description: null }],
      ["memory/alpha.md", { title: "Alpha", description: "First." }],
    ]);
    const text = renderIndex("Leadership", entries);
    expect(text).toBe(
      [
        "# Leadership: index",
        NOTE,
        "- [Alpha](alpha.md): First.",
        "- [Ana](people/ana%20silva.md): This page needs fixing.",
        "- [Zeta \\[draft\\]](zeta.md): Last \\*one\\*.",
        "",
      ].join("\n"),
    );
    expect(parseIndex(text)).toEqual(entries);
  });

  it("does not trust an index it did not write", () => {
    expect(parseIndex("# Someone's index\n- [A](a.md): x\n")).toBeNull();
  });
});

describe("generated log", () => {
  const entry = { kind: "save" as const, summary: "Staff shoe rental", who: "ana", time: "2026-12-04T10:00:00Z", created: 1, changed: 0, deleted: 0 };

  it("starts a log, newest first, grouped by day", () => {
    const one = appendLog(null, "Leadership", entry);
    expect(one).toBe(["# Leadership: log", NOTE, "", "## 2026-12-04", "- **save** Staff shoe rental: 1 page created (ana)", ""].join("\n"));
    const two = appendLog(one, "Leadership", { ...entry, kind: "sync", summary: "Board call", created: 2, changed: 1, source: "raw/2026-12-04-board.md" });
    const three = appendLog(two, "Leadership", { ...entry, kind: "undo", summary: "Board call", time: "2026-12-05T08:00:00Z", created: 0, deleted: 2 });
    expect(three).toBe(
      [
        "# Leadership: log",
        NOTE,
        "",
        "## 2026-12-05",
        "- **undo** Board call: 2 pages deleted (ana)",
        "",
        "## 2026-12-04",
        "- **sync** [Board call](../raw/2026-12-04-board.md): 2 pages created, 1 changed (ana)",
        "- **save** Staff shoe rental: 1 page created (ana)",
        "",
      ].join("\n"),
    );
  });
});

describe("searchText", () => {
  it("is the description, the page text without markdown marks, then the aliases; no frontmatter", () => {
    const text = searchText(`${good}\nWe charge **per seat** since [June](other.md).\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n<!-- note -->\n`);
    expect(text).toBe("What each class costs, and since when.\n\nClass prices\n\nWe charge per seat since June.\n\none\ntwo\n\na b\n1 2\n\nRates, Fees");
    expect(text).not.toMatch(/type:|origin|generated|raw\/|session:/);
  });

  it("uses the text as it is when there is no frontmatter (the generated index and log)", () => {
    expect(searchText("# Index\n\n- [A](a.md): about a")).toBe("Index\n\nA: about a");
  });

  it("keeps words with underscores and code", () => {
    expect(plainText("Use `snake_case` and my_var, *em* and _em_.")).toBe("Use snake_case and my_var, em and em.");
  });
});

describe("searchText limits", () => {
  it("reads at most MAX_SEARCH_INPUT of a page, and never splits a character", () => {
    expect(searchText("a".repeat(MAX_SEARCH_INPUT + 10))).toHaveLength(MAX_SEARCH_INPUT);
    const text = searchText("a".repeat(MAX_SEARCH_INPUT - 1) + "😀b");
    expect(text).toHaveLength(MAX_SEARCH_INPUT - 1);
  });

  it("keeps a reference definition to its own line", () => {
    expect(plainText("[a]: \nnext line")).toBe("[a]:\nnext line");
    expect(plainText("[a]: https://x.example\nnext line")).toBe("next line");
  });

  it("drops a table rule with spaces after the leading pipe", () => {
    expect(plainText("| a | b |\n| --- | :---: |\n| 1 | 2 |")).toBe("a b\n1 2");
  });
});

describe("frontmatter limits", () => {
  it("refuses a frontmatter line over 2 KB", () => {
    const page = good.replace("origin: sync", `origin: sync\nnote: ${"x".repeat(2048)}`);
    expect(pageProblems("memory/a.md", page).problems).toEqual(["memory/a.md: a frontmatter line is over 2048 characters. Put long lists one item per line."]);
  });

  it("skips a key with no space after the colon, and a value broken by a lone line break, as before", () => {
    expect(readFrontmatter("---\na:b\nc: d\re\nf: g\r\n---\n")?.data).toEqual({ f: "g" });
  });
});

/**
 * Security review ST1, ST2: every parser that reads page text runs in linear
 * time. Each input is a full-size page built to make a backtracking regex
 * quadratic; the old parsers took seconds to minutes on these. A new regex
 * that backtracks over a run fails here rather than in production.
 */
describe("parsers run in linear time on hostile pages", () => {
  const size = MAX_PAGE_BYTES;
  const fill = (unit: string, prefix = "", suffix = "x") => prefix + unit.repeat(Math.floor((size - prefix.length - suffix.length) / unit.length)) + suffix;
  const bodies: Record<string, string> = {
    spaces: fill(" "),
    tabs: fill("\t"),
    "spaces then newline": fill(" ", "", "x\n"),
    "space newline": fill(" \n"),
    "open brackets": fill("["),
    "bracket lines": fill("[a\n"),
    "image opens": fill("!["),
    "link opens": fill("[a]("),
    "reference link opens": fill("[a]["),
    "reference definitions": fill("[a]: "),
    "comment opens": fill("<!--"),
    pipes: fill("| "),
    "table rules": fill("|---"),
    "table rule spaces": fill("| --- "),
    "dash spaces": fill("- "),
    "dash tabs": fill("-\t"),
    underscores: fill("_a"),
    "space underscores": fill(" _a"),
    "space stars": fill(" *a"),
    stars: fill("*"),
    backslashes: fill("\\"),
    hashes: fill("#"),
    backticks: fill("`"),
    newlines: fill("\n"),
  };
  const frontmatters: Record<string, string> = {
    "padded value": `---\na: x${" ".repeat(size)}y\n---\n`,
    "padded value with no comment": `---\na: x ${" \t".repeat(size / 2)}y\n---\n`,
    "padded block map": `---\ng:\n  by:${" ".repeat(size)}\r x\n---\n`,
    "padded inline map": `---\ng: { by${" ".repeat(size)}x }\n---\n`,
    "long key": `---\na${"-".repeat(size)}\n---\n`,
    "many lines": `---\n${"a: b\n".repeat(size / 5)}---\n`,
  };
  const budget = (fn: () => unknown) => {
    const start = performance.now();
    fn();
    return performance.now() - start;
  };

  it.each(Object.entries(bodies))("plainText, searchText and titleOf: %s", (_, body) => {
    expect(budget(() => plainText(body))).toBeLessThan(200);
    expect(budget(() => searchText(body))).toBeLessThan(200);
    expect(budget(() => titleOf("memory/a.md", body))).toBeLessThan(200);
    expect(budget(() => searchText(`${good}${body}`))).toBeLessThan(200);
  });

  it.each(Object.entries(frontmatters))("readFrontmatter and pageProblems: %s", (_, page) => {
    expect(budget(() => readFrontmatter(page))).toBeLessThan(200);
    expect(budget(() => pageProblems("memory/a.md", page))).toBeLessThan(200);
    expect(budget(() => titleOf("memory/a.md", page))).toBeLessThan(200);
  });

  it("setFrontmatterValue on a value padded with whitespace", () => {
    expect(budget(() => setFrontmatterValue(good, "title", `a${" ".repeat(size)}b`))).toBeLessThan(200);
  });
});
