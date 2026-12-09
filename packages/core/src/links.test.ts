import { describe, expect, it } from "vitest";
import { hrefTo, pageLinks, parseWikilink, resolvePath, wikilinkPath, wikilinkTo, withoutCode } from "./links";
import { remoteImages } from "./pages";

describe("pageLinks: the links health-check reads (D103)", () => {
  it("finds wikilinks, embeds and ordinary links, in order, as written", () => {
    const body = "See [[Plan]], [[people/Ana Lopez|Ana]] and ![[diagram.png]].\n[Prices](pricing.md) and [ref][r] and [web](https://x.example).\n\n[r]: ../raw/2026-12-01-call.md\n";
    expect(pageLinks(body)).toEqual({
      wiki: ["[[Plan]]", "[[people/Ana Lopez|Ana]]", "![[diagram.png]]"],
      markdown: ["pricing.md", "https://x.example", "../raw/2026-12-01-call.md"],
    });
  });

  it("reads back what it found with the same parser", () => {
    expect(parseWikilink("[[discounts#Volume tiers|tiers]]")).toEqual({ target: "discounts", heading: "Volume tiers", alias: "tiers", embed: false });
    expect(parseWikilink("![[Plan]]")).toEqual({ target: "Plan", heading: null, alias: null, embed: true });
    expect(parseWikilink("[[a [b] c]]")).toBeNull();
  });

  it("ignores links in code and comments, as the web app shows them as text", () => {
    const body = "```\n[[Fenced]] [x](fenced.md)\n```\nInline `[[Code]]` and ``[y](code.md)`` here.\n<!-- [[Hidden]] -->\n~~~~\n[[Tilde]]\n~~~~\n[[Real]] [z](real.md)";
    expect(pageLinks(body)).toEqual({ wiki: ["[[Real]]"], markdown: ["real.md"] });
  });

  it("keeps an unclosed backtick as text, and a fence closed only by the same kind", () => {
    expect(pageLinks("a ` b [[Kept]]").wiki).toEqual(["[[Kept]]"]);
    expect(pageLinks("```\n~~~\n[[Inside]]\n```\n[[After]]").wiki).toEqual(["[[After]]"]);
  });

  it("leaves remote-image detection as it was (F17)", () => {
    const links: string[] = [];
    expect(remoteImages("![a](https://evil.example/x.png) [b](page.md) ![c](local.png)", links)).toEqual(["https://evil.example/x.png"]);
    expect(links).toEqual(["page.md"]);
    expect(remoteImages("![a](https://evil.example/x.png) [b](page.md)")).toEqual(["https://evil.example/x.png"]);
  });

  it("is linear on hostile input (ST1)", () => {
    for (const hostile of ["[[".repeat(50_000), "`".repeat(60_000) + "x", "` `` ".repeat(20_000), "[".repeat(80_000) + "](", "[[a".repeat(40_000) + "]]"]) {
      const start = Date.now();
      pageLinks(hostile);
      withoutCode(hostile);
      expect(Date.now() - start, hostile.slice(0, 10)).toBeLessThan(500);
    }
  });

  it("resolves a wikilink as Obsidian does, quickly on a large bundle", () => {
    const pages = new Set(Array.from({ length: 5000 }, (_, i) => `memory/f${i % 50}/page-${i}.md`).concat(["memory/Plan.md", "memory/sales/discounts.md"]));
    expect(wikilinkPath("discounts", "memory/x.md", pages)).toBe("memory/sales/discounts.md");
    expect(wikilinkPath("f3/page-53", "memory/x.md", pages)).toBe("memory/f3/page-53.md");
    const start = Date.now();
    for (let i = 0; i < 20_000; i++) wikilinkPath(`page-${i % 6000}`, "memory/f1/x.md", pages);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("writes the link that mends a broken one (H2): the shortest name, keeping heading, shown text and #part", () => {
    const pages = new Set(["memory/pricing.md", "memory/sales/discounts.md", "memory/a/plan.md", "memory/b/plan.md", "memory/Opening hours.md"]);
    expect(wikilinkTo("[[Class prices]]", "memory/hub.md", "memory/pricing.md", pages)).toBe("[[pricing|Class prices]]");
    expect(wikilinkTo("[[Old#Weekends|the rates]]", "memory/hub.md", "memory/pricing.md", pages)).toBe("[[pricing#Weekends|the rates]]");
    expect(wikilinkTo("![[Discount]]", "memory/hub.md", "memory/sales/discounts.md", pages)).toBe("![[discounts|Discount]]");
    // Two pages called plan: from elsewhere only the path finds the one meant.
    expect(wikilinkTo("[[Planning]]", "memory/hub.md", "memory/b/plan.md", pages)).toBe("[[b/plan|Planning]]");
    for (const [w, from, to] of [["[[Old]]", "memory/hub.md", "memory/pricing.md"], ["[[Planning]]", "memory/hub.md", "memory/b/plan.md"]] as const) {
      expect(wikilinkPath(parseWikilink(wikilinkTo(w, from, to, pages)!)!.target, from, pages)).toBe(to);
    }
    expect(wikilinkTo("not a link", "memory/hub.md", "memory/pricing.md", pages)).toBeNull();
    expect(hrefTo("../prices.md#weekends", "memory/sales/q1.md", "memory/pricing.md")).toBe("../pricing.md#weekends");
    expect(hrefTo("x.md", "memory/hub.md", "memory/sales/discounts.md")).toBe("sales/discounts.md");
    expect(hrefTo("hours.md", "memory/sales/q1.md", "memory/Opening hours.md")).toBe("../Opening%20hours.md");
    expect(resolvePath("memory/sales/q1.md", "../Opening%20hours.md")).toBe("memory/Opening hours.md");
  });
});
