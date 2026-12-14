/**
 * What the source search keeps of a raw/ file (RAW-SEARCH.md 6.1, D123):
 * passages, marks for hidden characters, the caps, and linear time on a
 * hostile 5 MB source (RS10, RS13; review ST1, ST2).
 */
import { describe, expect, it } from "vitest";
import { MAX_RAW_BYTES } from "./pages";
import { MAX_PASSAGE, MAX_SOURCE_CHARS, MAX_SOURCE_SNIPPET, MAX_SOURCE_TITLE, passages, snippetOf, sourceText } from "./sources";

const HIDDEN = /[\u{E0000}-\u{E007F}\u202A-\u202E\u2066-\u2069\u200B-\u200D\u2060\uFEFF]/u;

describe("passages", () => {
  it("keeps every character, in order, in passages of at most MAX_PASSAGE", () => {
    const text = Array.from({ length: 400 }, (_, i) => `Line ${i}: ${"word ".repeat(i % 17)}`).join("\n");
    const parts = passages(text);
    expect(parts.join("")).toBe(text);
    expect(parts.every((p) => p.length <= MAX_PASSAGE)).toBe(true);
    expect(parts.length).toBeGreaterThan(1);
  });

  it("ends a passage after a blank line, else a line break, in its second half", () => {
    const para = "a".repeat(1200);
    expect(passages(`${para}\n\n${para}\n\n${para}`)[0]).toBe(`${para}\n\n`);
    expect(passages(`${para}\n${para}`)[0]).toBe(`${para}\n`);
    // A break in the first half is too early: the passage runs to the cap.
    expect(passages(`${"a".repeat(500)}\n${"b".repeat(3000)}`)[0]).toHaveLength(MAX_PASSAGE);
  });

  it("never splits a surrogate pair, and leaves out passages of only white space", () => {
    const text = `${"a".repeat(MAX_PASSAGE - 1)}😀${"b".repeat(10)}`;
    const parts = passages(text);
    expect(parts[0]).toHaveLength(MAX_PASSAGE - 1);
    expect(parts[1]!.startsWith("😀")).toBe(true);
    expect(passages(`${"x".repeat(1500)}\n${" ".repeat(1900)}\n`)).toEqual([`${"x".repeat(1500)}\n`]);
    expect(passages("")).toEqual([]);
  });
});

describe("sourceText", () => {
  it("marks hidden characters as the web source view does, keeping their fair uses (RS10)", () => {
    const content = "# Call\n\nPri\u200Bcing is \u202Eten\u202C. 👩\u200D💻 \u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} زیبا\u200Cترین \u{E0041}";
    const t = sourceText("raw/a.md", content);
    const all = t.passages.join("");
    expect(all).toContain("Pri⟨U+200B⟩cing");
    expect(all).toContain("⟨U+202E⟩ten⟨U+202C⟩");
    expect(all).toContain("⟨U+E0041⟩");
    expect(all).toContain("👩\u200D💻"); // fair uses kept
    expect(all).toContain("\u{1F3F4}\u{E0067}");
    expect(all).toContain("زیبا\u200Cترین");
    expect(all.replace(/👩\u200D💻|\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}|\u200C(?=ت)/gu, "")).not.toMatch(HIDDEN);
  });

  it("reads the title as pages do, on one line, marked and capped", () => {
    expect(sourceText("raw/2026-12-03-call.md", "---\ntitle: \"Pricing call\"\n---\nText").title).toBe("Pricing call");
    expect(sourceText("raw/x.md", "# Board\u200B notes\n\nText").title).toBe("Board⟨U+200B⟩ notes");
    expect(sourceText("raw/2026-12-03-call.txt", "no heading").title).toBe("2026-12-03-call.txt");
    const long = sourceText("raw/x.md", `# ${"t".repeat(500)}`).title;
    expect(long).toHaveLength(MAX_SOURCE_TITLE);
    expect(long.endsWith("…")).toBe(true);
  });

  it("gives the file's size in UTF-8 bytes", () => {
    expect(sourceText("raw/a.md", "é😀").bytes).toBe(6);
  });

  it("keeps the whole source up to the cap, counted after marking, and says when it cut", () => {
    const whole = sourceText("raw/a.md", "a".repeat(MAX_SOURCE_CHARS));
    expect(whole.truncated).toBe(false);
    expect(whole.passages.join("")).toHaveLength(MAX_SOURCE_CHARS);
    const over = sourceText("raw/a.md", `${"a".repeat(MAX_SOURCE_CHARS)}tail`);
    expect(over.truncated).toBe(true);
    expect(over.passages.join("")).toHaveLength(MAX_SOURCE_CHARS);
    // A file of zero-width characters swells tenfold when marked: still capped.
    const hidden = sourceText("raw/a.md", "\u200B".repeat(MAX_RAW_BYTES / 3));
    expect(hidden.truncated).toBe(true);
    expect(hidden.passages.join("").length).toBeLessThanOrEqual(MAX_SOURCE_CHARS);
    expect(hidden.passages.join("")).not.toMatch(HIDDEN);
  });
});

describe("snippetOf", () => {
  it("folds white space onto one line and caps at MAX_SOURCE_SNIPPET", () => {
    expect(snippetOf("a\n\n  b\tc")).toBe("a b c");
    const long = snippetOf("word ".repeat(200));
    expect(long.length).toBeLessThanOrEqual(MAX_SOURCE_SNIPPET);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("sourceText runs in linear time on a hostile 5 MB source (RS13)", () => {
  // The patterns of pages.test.ts (review ST1, ST2), at the source cap, plus hidden characters.
  const size = MAX_RAW_BYTES;
  const fill = (unit: string, prefix = "", suffix = "x") => prefix + unit.repeat(Math.floor((size - prefix.length - suffix.length) / unit.length)) + suffix;
  const sources: Record<string, string> = {
    spaces: fill(" "),
    tabs: fill("\t"),
    "space newline": fill(" \n"),
    "open brackets": fill("["),
    "image targets": fill("![a]("),
    "img tags": fill("<img src="),
    joiners: fill("\u200D"),
    "non-joiners": fill("a\u200C"),
    "zero-width spaces": fill("\u200B"),
    "bidi controls": fill("\u202E"),
    "tag characters": fill("\u{E0041}"),
    "flag starts": fill("\u{1F3F4}\u{E0067}"),
    "emoji joiners": fill("👩\u200D"),
    "comment opens": fill("<!--"),
    pipes: fill("| "),
    "table rules": fill("|---"),
    hashes: fill("#"),
    "heading lines": fill("#\n"),
    backslashes: fill("\\"),
    newlines: fill("\n"),
    "blank lines": fill("\n\n"),
    "no line breaks": fill("abcdefghij"),
    "padded frontmatter": `---\na: x${" ".repeat(size - 20)}y\n---\n`,
    "frontmatter lines": `---\n${"a: b\n".repeat(size / 5 - 2)}---\n`,
  };
  // Linear code takes a few hundred ms on 5 MB; a quadratic step takes hours.
  const LIMIT_MS = 3000;
  const best = (fn: () => unknown) => {
    let ms = Infinity;
    for (let run = 0; run < 3; run++) {
      const start = performance.now();
      fn();
      ms = Math.min(ms, performance.now() - start);
      if (ms < LIMIT_MS / 10 || ms > LIMIT_MS * 5) break;
    }
    return ms;
  };

  it.each(Object.entries(sources))("%s", (_, content) => {
    let text: ReturnType<typeof sourceText> | null = null;
    expect(best(() => (text = sourceText("raw/hostile.md", content)))).toBeLessThan(LIMIT_MS);
    expect(text!.passages.every((p) => p.length <= MAX_PASSAGE)).toBe(true);
    expect(text!.passages.join("").length).toBeLessThanOrEqual(MAX_SOURCE_CHARS);
  });
});
