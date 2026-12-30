import { describe, expect, it } from "vitest";
import { appendLog, renderIndex, splitPage } from "@10x-wiki/core";
import type { Node as PMNode } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import { load, md, save, schema } from "./source";

// ── A corpus: pages as the AI writes them, generated pages, and hostile ones ──

const AI_PAGE = `---
type: decision
title: "Pricing 2027"
description: "What we charge from January, and why."
sources:
  - raw/2026-12-04-board.md
origin: sync
generated: { by: "/sync", at: "2026-12-04" }
---

# Pricing 2027

We agreed on **three tiers** at the [board call](../raw/2026-12-04-board.md "Board call") and in [the memo][memo].
See <https://example.com/pricing_2027> and https://example.com/raw_file too, or write to ana@example.com.

* Starter — $10
* Team: $40
    * annual only
* Company: [ask us][]

1) first
2) second

| Tier | Price |
|:-----|------:|
| Starter | $10 |
| Team | [$40](team.md) |

> Quoted _emphasis_ and __strong__ and ~~gone~~ and \`code\`.
> Second line of the quote.

\`\`\`ts
const tiers = 3;  // two spaces
\`\`\`

    indented code

Setext heading
--------------

[memo]: https://example.com/memo "The memo"
[ask us]: mailto:sales@example.com

Last line with trailing spaces
and a hard break, then a\\
backslash break.

***

![Chart of tiers](https://example.com/chart.png "Chart")
`;

const SAVE_PAGE = `---
type: note
title: "Hiring plan"
description: "Roles we hire for in 2027."
sources:
  - session:2026-12-05
origin: save
generated: { by: "/save", at: "2026-12-05" }
---

Agreed in the leadership meeting on 5 December 2026.

## Roles

- Two engineers (see [Engineering](people/engineering.md)).
- One designer, *part time*.

## Open questions

1. Budget sign-off.
2. Start dates.
`;

const indexEntries = new Map([
  ["memory/pricing.md", { title: "Pricing [draft]", description: "About *pricing*." }],
  ["memory/people/ana.md", { title: "Ana_B", description: null }],
]);
const INDEX = renderIndex("Leadership", indexEntries);
const LOG = appendLog(
  appendLog(null, "Leadership", { kind: "sync", summary: "sync: board call", who: "ana", time: "2026-12-04T10:00:00Z", created: 2, changed: 1, deleted: 0, source: "raw/2026-12-04-board.md" }),
  "Leadership",
  { kind: "members", summary: "members: bo@example.com is now Viewer", who: "ana", time: "2026-12-05T09:00:00Z", created: 0, changed: 0, deleted: 0, detail: "membership changed" },
);

const HOSTILE = [
  "<script>alert(1)</script>",
  "",
  "<div onclick=x>hi</div>",
  "",
  "[click](javascript:alert(1)) [data](data:text/html,x) ![img](https://evil.example/p.png) [up](../../../etc/passwd)",
  "",
  "Text with \\*escaped\\* and a_b_c and 2*3*4 and <b>bold</b> &amp; &nbsp; &#x41;\r",
  "CRLF line\r",
  "\r",
  "- [ ] task",
  "- [x] done",
  "",
  "[x]: <https://a.example/(b)>",
  "​",
  "Line separator and \u0000 null and lone\rcarriage return",
  "",
  ">>>>> deeply > nested",
  "",
  "```",
  "unclosed fence",
  "",
].join("\n");

const NO_TRAILING_NEWLINE = "First paragraph.\n\nLast paragraph with no line break";
const DOUBLE_GAPS = "\n\n\nOne.\n\n\n\nTwo.\n\n[d]: https://example.com\n\n\nThree with [d].\n\n\n";
const CRLF_PAGE = "\r\nOne line.\r\nSame paragraph.\r\n\r\n- a\r\n- b\r\n";

const body = (page: string) => splitPage(page)?.body ?? page;
const CORPUS: [string, string][] = [
  ["an AI-written page (/sync)", body(AI_PAGE)],
  ["a page saved with /save", body(SAVE_PAGE)],
  ["the generated index", INDEX],
  ["the generated log", LOG],
  ["hostile content", HOSTILE],
  ["no line break at the end", NO_TRAILING_NEWLINE],
  ["extra blank lines and definitions between blocks", DOUBLE_GAPS],
  ["CRLF line endings", CRLF_PAGE],
  ["an empty page", ""],
  ["only blank lines", "\n\n"],
];

// ── Helpers that edit the document the way the editor would ──

/** Appends text at the end of the first textblock inside top-level block i. */
function appendTo(doc: PMNode, i: number, text: string): PMNode | null {
  let start = 0;
  for (let k = 0; k < i; k++) start += doc.child(k).nodeSize;
  if (doc.child(i).isTextblock) return new Transform(doc).insert(start + doc.child(i).nodeSize - 1, schema.text(text)).doc;
  let at: number | null = null;
  doc.child(i).descendants((node, pos) => {
    if (at !== null) return false;
    if (node.isTextblock) {
      at = start + 1 + pos + node.nodeSize - 1;
      return false;
    }
    return true;
  });
  return at === null ? null : new Transform(doc).insert(at, schema.text(text)).doc;
}
const replaceChild = (doc: PMNode, i: number, node: PMNode) => doc.copy(doc.content.replaceChild(i, node));
const without = (doc: PMNode, i: number) => {
  const kids: PMNode[] = [];
  doc.forEach((c, _o, k) => k !== i && kids.push(c));
  return schema.node("doc", null, kids.length ? kids : [schema.nodes.paragraph!.create()]);
};
const para = (text: string) => schema.nodes.paragraph!.create(null, text ? schema.text(text) : null);

/** The original text before block i and after it, from the loaded parts. */
function around(l: ReturnType<typeof load>, i: number) {
  let before = "";
  for (let k = 0; k < i; k++) before += l.gaps[k]! + l.blocks[k]!.src;
  before += l.gaps[i]!;
  let after = l.gaps[i + 1]!;
  for (let k = i + 1; k < l.blocks.length; k++) after += l.blocks[k]!.src + l.gaps[k + 1]!;
  return { before, after };
}

const html = (text: string) => md.render(text);

describe("a page that isn't changed comes back byte for byte", () => {
  it.each(CORPUS)("%s", (_, text) => {
    const l = load(text);
    expect(save(l, l.doc)).toBe(text);
    // A copy of the document (as after typing and undoing) goes through block matching, not the shortcut.
    expect(save(l, schema.nodeFromJSON(l.doc.toJSON()))).toBe(text);
  });

  it.each(CORPUS)("%s: every block and the text between them is accounted for", (_, text) => {
    const l = load(text);
    expect(l.gaps.join("") + l.blocks.map((b) => b.src).join("")).toHaveLength(text.length);
    expect(around(l, 0).before + (l.blocks[0]?.src ?? "") + (l.blocks.length ? around(l, 0).after : "")).toBe(l.blocks.length ? text : l.gaps[0]);
  });
});

describe("editing one block changes only that block", () => {
  for (const [name, text] of CORPUS) {
    const l = load(text);
    for (let i = 0; i < l.blocks.length; i++) {
      const node = l.blocks[i]!.node;
      if (node.type.name === "kept") continue;
      it(`${name}: block ${i} (${node.type.name})`, () => {
        const edited = appendTo(l.doc, i, " Added by a person.");
        if (node.type.name === "horizontal_rule") return expect(edited).toBeNull();
        if (!edited) throw new Error("no text to edit");
        const out = save(l, edited);
        const { before, after } = around(l, i);
        expect(out.startsWith(before)).toBe(true);
        expect(out.endsWith(after)).toBe(true);
        const middle = out.slice(before.length, out.length - after.length);
        expect(middle).toContain("Added by a person.");
        // It reads back as what the person sees.
        const again = load(out);
        expect(again.blocks).toHaveLength(l.blocks.length);
        expect(again.doc.child(i).eq(edited.child(i))).toBe(true);
      });
    }
  }
});

describe("nested images, brackets and long labels (PAR-117)", () => {
  it.each([
    ["images in images", "![".repeat(35_000) + "a" + "](b)".repeat(35_000)],
    ["brackets in brackets", "[".repeat(125_000) + "a" + "]".repeat(125_000)],
    ["images opened in links", "[![a]".repeat(40_000)],
    ["long labels never closed", ("[" + "x".repeat(20)).repeat(12_000)],
  ])("opens in linear time, and saves exactly: %s", (_, body) => {
    const start = performance.now();
    const l = load(body);
    expect(performance.now() - start).toBeLessThan(2000);
    expect(save(l, l.doc)).toBe(body);
  });
});

describe("rare shapes markdown-it 15.3.0 reads its own way save exactly (D196)", () => {
  it.each([["- a\n-\n\n\n- c\n"], ["1.\n\n\n2. b\n"], ["[a]: /u\n    b\n"], ["[a]: /u\n- \n"], ["> ---\n\t> b\n"], ["https://a.example/x\\.\n"]])("%j", (body) => {
    const l = load(body);
    expect(save(l, l.doc)).toBe(body);
    expect(save(l, schema.nodeFromJSON(l.doc.toJSON()))).toBe(body);
  });
});

describe("links keep their source text", () => {
  const text = body(AI_PAGE);

  it("in an edited paragraph, every kind of link is written as it was", () => {
    const l = load(text);
    const i = l.blocks.findIndex((b) => b.src.startsWith("We agreed"));
    const out = save(l, appendTo(l.doc, i, " Added.")!);
    for (const kept of [
      '[board call](../raw/2026-12-04-board.md "Board call")',
      "[the memo][memo]",
      "<https://example.com/pricing_2027>",
      "https://example.com/raw_file",
      "ana@example.com",
    ])
      expect(out).toContain(kept);
    expect(out).toContain("too, or write to ana@example.com. Added.");
    expect(html(out)).toBe(html(text).replace("ana@example.com</a>.", "ana@example.com</a>. Added."));
  });

  it("a collapsed or shortcut reference stays one unless its text changes, then names its definition", () => {
    const l = load("See [memo][] and [memo] and [Memo] here.\n\n[memo]: https://example.com/memo\n");
    expect(save(l, appendTo(l.doc, 0, " More.")!)).toBe("See [memo][] and [memo] and [Memo] here. More.\n\n[memo]: https://example.com/memo\n");
    const p = l.doc.child(0);
    const link = p.child(1);
    const renamed = replaceChild(l.doc, 0, p.copy(p.content.replaceChild(1, schema.text("the memo", link.marks))));
    expect(save(l, renamed)).toBe("See [the memo][memo] and [memo] and [Memo] here.\n\n[memo]: https://example.com/memo\n");
  });

  it("a bare URL whose text the person changed becomes a normal link to the same place", () => {
    const l = load("Go to https://example.com/a now.\n");
    const p = l.doc.child(0);
    const out = save(l, replaceChild(l.doc, 0, p.copy(p.content.replaceChild(1, schema.text("our site", p.child(1).marks)))));
    expect(out).toBe("Go to [our site](https://example.com/a) now.\n");
  });

  it("reference definitions survive deleting the blocks around them", () => {
    const l = load(DOUBLE_GAPS);
    const out = save(l, without(without(l.doc, 0), 0));
    expect(out).toContain("[d]: https://example.com");
    expect(html(out)).toContain('<a href="https://example.com">d</a>');
  });

  it("hostile links read the same after an edit; ones markdown-it refused stay plain text", () => {
    const l = load(HOSTILE);
    const i = l.blocks.findIndex((b) => b.src.startsWith("[click]"));
    const out = save(l, appendTo(l.doc, i, " x")!);
    expect(out).toContain("[up](../../../etc/passwd) x");
    expect(html(out)).toBe(html(HOSTILE).replace("up</a></p>", "up</a> x</p>"));
    expect(html(out)).not.toMatch(/href="(javascript|data):/);
  });
});

describe("what the editor can't edit is locked and kept", () => {
  it("tables are locked and kept byte for byte when other blocks change", () => {
    const l = load(body(AI_PAGE));
    expect(l.locked).toEqual({ table: 1 });
    const table = l.blocks.find((b) => b.node.type.name === "kept")!;
    expect(table.src).toBe("| Tier | Price |\n|:-----|------:|\n| Starter | $10 |\n| Team | [$40](team.md) |\n");
    const out = save(l, appendTo(l.doc, 0, " (draft)")!);
    expect(out).toContain(table.src);
  });

  it("a multi-line setext heading is locked rather than changed", () => {
    const l = load("Two line\nheading\n===\n\nText.\n");
    expect(l.doc.child(0).type.name).toBe("heading");
    expect(l.doc.child(0).textContent).toBe("Two line heading");
    expect(save(l, appendTo(l.doc, 1, " More.")!)).toBe("Two line\nheading\n===\n\nText. More.\n");
  });
});

describe("new and changed blocks are written as Markdown that reads back the same", () => {
  it("a new page body", () => {
    const l = load("");
    expect(save(l, schema.node("doc", null, [para("Agreed on 5 December.")]))).toBe("Agreed on 5 December.\n");
  });

  it("text that looks like Markdown stays text", () => {
    const l = load("");
    for (const typed of ["# not a heading", "1. not a list", "1) not a list", "- not a bullet", "+ not a bullet", "> not a quote", "=== not a heading underline", "***", "`not code`", "*not em*", "[not](a link)", "    four spaces"]) {
      const out = save(l, schema.node("doc", null, [para("Above"), para(typed)]));
      const again = load(out);
      expect(again.doc.childCount, typed).toBe(2);
      expect(again.doc.child(1).type.name, typed).toBe("paragraph");
      expect(again.doc.child(1).textContent, typed).toBe(typed.trimStart());
    }
  });

  it("underscore emphasis falls back to stars where an underscore would stop working", () => {
    const l = load("Some _emphasis_ here.\n");
    const p = l.doc.child(0);
    const joined = replaceChild(l.doc, 0, p.copy(p.content.replaceChild(2, schema.text("tic here."))));
    expect(save(l, joined)).toBe("Some *emphasis*tic here.\n");
  });

  it("inserting a block keeps the blocks around it and their gaps", () => {
    const l = load("One.\n\n\nTwo.\n");
    const doc = schema.node("doc", null, [l.doc.child(0), para("New."), l.doc.child(1)]);
    expect(save(l, doc)).toBe("One.\n\nNew.\n\nTwo.\n");
  });

  it("deleting a block keeps the others byte for byte", () => {
    const l = load("One.\n\n* a\n* b\n\nThree.  \n");
    expect(save(l, without(l.doc, 1))).toBe("One.\n\nThree.  \n");
  });

  it("deleting everything leaves an empty page", () => {
    const l = load("One.\n\nTwo.\n");
    expect(save(l, schema.node("doc", null, [para("")]))).toBe("");
  });

  it("a changed block in a CRLF page uses CRLF", () => {
    const l = load(CRLF_PAGE);
    const out = save(l, appendTo(l.doc, 0, " More.")!);
    expect(out).toBe("\r\nOne line.\r\nSame paragraph. More.\r\n\r\n- a\r\n- b\r\n");
  });

  it("an edited paragraph keeps its line breaks", () => {
    const l = load("First line\nsecond line.\n");
    expect(save(l, appendTo(l.doc, 0, " Yes.")!)).toBe("First line\nsecond line. Yes.\n");
  });

  it("lists keep their bullet and numbering style", () => {
    const l = load("+ a\n+ b\n\n3) c\n4) d\n");
    expect(save(l, appendTo(appendTo(l.doc, 0, "!")!, 1, "!")!)).toBe("+ a!\n+ b\n\n3) c!\n4) d\n");
  });
});
