import { describe, expect, it } from "vitest";
import { checkTerms, DEFAULT_TERMS, fillTerms, parseTerms, termWord, W } from "./terms";
import { Refused } from "./errors";

describe("what an install calls a bundle (D75)", () => {
  it("defaults to memory bank", () => {
    expect(DEFAULT_TERMS).toEqual({ one: "memory bank", many: "memory banks" });
  });

  it("gives every form: mid-sentence, sentence start, and with a or an", () => {
    const t = { one: "archive", many: "archives" };
    expect(["one", "many", "One", "Many", "aOne", "AOne"].map((k) => termWord(k as never, t))).toEqual(["archive", "archives", "Archive", "Archives", "an archive", "An archive"]);
    expect(termWord("aOne", DEFAULT_TERMS)).toBe("a memory bank");
  });

  it("fills markers, escaping each word for where it goes, and leaves other text alone", () => {
    expect(fillTerms(`${W.AOne} needs an admin. Your ${W.many}.`, DEFAULT_TERMS)).toBe("A memory bank needs an admin. Your memory banks.");
    expect(fillTerms(`${W.one}`, { one: "team space", many: "team spaces" }, (s) => `[${s}]`)).toBe("[team space]");
    expect(fillTerms("no markers, a bundle stays", DEFAULT_TERMS)).toBe("no markers, a bundle stays");
  });

  it("reads a stored choice, and falls back to the default for anything it can't use", () => {
    expect(parseTerms('{"one":"notebook","many":"notebooks"}')).toEqual({ one: "notebook", many: "notebooks" });
    for (const bad of [undefined, "", "not json", '{"one":"x"}', '{"one":"<b>","many":"<b>s"}', JSON.stringify({ one: "a".repeat(31), many: "b" })]) {
      expect(parseTerms(bad)).toEqual(DEFAULT_TERMS);
    }
  });

  it("checks a choice: tidies spaces, and refuses short, long or odd words with every problem at once", () => {
    expect(checkTerms({ one: "  team   space ", many: "team spaces" })).toEqual({ one: "team space", many: "team spaces" });
    expect(checkTerms({ one: "Wissensspeicher", many: "Wissensspeicher" })).toEqual({ one: "Wissensspeicher", many: "Wissensspeicher" });
    let error: unknown;
    try {
      checkTerms({ one: "x", many: "<script>" });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Refused);
    expect((error as Refused).code).toBe("bad_format");
    expect((error as Refused).message).toContain("The name for one needs 2 to 30 characters.");
    expect((error as Refused).message).toContain("The name for more than one can have letters, digits, spaces and hyphens");
  });
});
