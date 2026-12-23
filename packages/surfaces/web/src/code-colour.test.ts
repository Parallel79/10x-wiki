/** D176: a skill's files shown as text are coloured, escaped, and in linear time. */
import { describe, expect, it } from "vitest";
import { colourFile, colourLine, startState } from "./code-colour";

const SKILL = ['---', 'name: meeting-minutes', 'description: "Turns a meeting into minutes."', 'metadata:', '  reads: "Atlas"', '  draft: true', '---', '', '# Meeting minutes', '', 'Follow `get_guide("meeting")` and see [the guide](https://example.com/g).', '- **Ask** first', '> A quote', '```', '# not a heading', '```'].join("\n");

describe("colourFile", () => {
  const out = colourFile(SKILL).value;

  it("colours front matter keys, strings and literals", () => {
    expect(out).toContain('<span class="t-key">name</span><span class="t-punct">:</span><span class="t-val"> meeting-minutes</span>');
    expect(out).toContain('<span class="t-str"> &#34;Turns a meeting into minutes.&#34;</span>');
    expect(out).toContain('  <span class="t-key">draft</span><span class="t-punct">:</span><span class="t-lit"> true</span>');
  });

  it("colours headings, inline code, links, lists and quotes", () => {
    expect(out).toContain('<span class="t-heading"># Meeting minutes</span>');
    expect(out).toContain('<span class="t-code">`get_guide(&#34;meeting&#34;)`</span>');
    expect(out).toContain('<span class="t-link">[the guide](https://example.com/g)</span>');
    expect(out).toContain('<span class="t-marker">-</span> <span class="t-strong">**Ask**</span> first');
    expect(out).toContain('<span class="t-marker">&#62; </span><span class="t-quote">A quote</span>');
  });

  it("treats a fenced line as code, not a heading", () => {
    expect(out).toContain('<span class="t-code"># not a heading</span>');
    expect(out).not.toContain('<span class="t-heading"># not a heading');
  });

  it("keeps the text exactly, once the markup is taken out", () => {
    const text = out.replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
    expect(text).toBe(SKILL);
  });

  it("escapes hostile text: the only tags are its own spans", () => {
    const hostile = colourFile('---\nname: "<script>alert(1)</script>"\n---\n# <img src=x onerror=alert(1)>\n[x](javascript:alert(1)) `<b>`').value;
    expect(hostile.replace(/<\/?span( class="t-[a-z]+")?>/g, "")).not.toMatch(/[<>]/);
  });

  it("only treats --- on the first line as front matter", () => {
    expect(colourFile("text\n---\nname: x").value).not.toContain("t-key");
  });
});

describe("colourLine", () => {
  it("carries the front matter and fence state between lines", () => {
    const s = startState();
    colourLine("---", s);
    expect(s.front).toBe(true);
    colourLine("---", s);
    expect(s.front).toBe(false);
    colourLine("~~~~", s);
    expect(s.fence).toBe("~~~~");
    colourLine("~~~", s);
    expect(s.fence).toBe("~~~~");
    colourLine("~~~~", s);
    expect(s.fence).toBeNull();
  });

  it("runs in linear time on hostile lines", () => {
    const lines = ["[".repeat(200_000), "`".repeat(200_000), "*".repeat(200_000), "[[" + "]".repeat(200_000), "- ".repeat(100_000), "a: ".repeat(70_000)];
    const start = Date.now();
    for (const line of lines) colourLine(line, startState());
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
