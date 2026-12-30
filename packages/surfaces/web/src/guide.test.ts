/**
 * The user guide as static pages (D162): rendered under the pages' rules
 * (spec 7.1), links rewritten to the served routes, GitHub's anchors, the
 * version on every page, and nothing about the install.
 */
import { describe, expect, it } from "vitest";
import { buildGuide, guideHref, navFromLlms, relativeRoute, renderGuidePage, sanitizeGuide, slug } from "./guide";
import type { LicenceNotice } from "./views";

const licence: LicenceNotice = {
  markLead: "10x",
  markRest: "Wiki",
  productName: "10x Wiki",
  editionName: "10x Wiki Community Edition",
  copyright: "© Parallel79",
  licenseId: "AGPL-3.0-only",
  licenseUrl: "https://example.com/LICENSE",
  noticeUrl: "https://example.com/NOTICE",
  sourceUrl: "https://example.com/source",
  commercialUrl: "https://example.com/COMMERCIAL-LICENSE.md",
};
const frame = { version: "9.8.7", assetVersion: "abc123", licence };

const LLMS = `# 10x Wiki user guide

> The guide.

## Get started

- [Home](index.md): what it is.

### 1. The words

- [Concepts](concepts.md): the words.

## Use 10x Wiki

### Use the web app

- [Edit a page](web/edit-a-page.md): change a page.
- [Troubleshooting](troubleshooting/index.md): when it goes wrong.
- [Every page in one file](llms-full.txt): all of it.

## Empty
`;
const FULL = "# 10x Wiki user guide: everything\n\nAll of it.\n";

describe("guideHref", () => {
  it("serves .md links as their extensionless routes", () => {
    expect(guideHref("web/edit-a-page.md")).toEqual({ href: "web/edit-a-page", external: false });
    expect(guideHref("../concepts.md#reach")).toEqual({ href: "../concepts#reach", external: false });
    expect(guideHref("index.md")).toEqual({ href: "./", external: false });
    expect(guideHref("troubleshooting/index.md#sign-in")).toEqual({ href: "troubleshooting/#sign-in", external: false });
    expect(guideHref("#steps")).toEqual({ href: "#steps", external: false });
    expect(guideHref("llms.txt")).toEqual({ href: "llms.txt", external: false });
  });

  it("keeps web links and drops anything else", () => {
    expect(guideHref("https://example.com/x")).toEqual({ href: "https://example.com/x", external: true });
    expect(guideHref("mailto:a@example.com")).toEqual({ href: "mailto:a@example.com", external: true });
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "//evil.example", "/b/secret", "notes.docx"]) expect(guideHref(bad)).toBeNull();
  });
});

describe("relativeRoute", () => {
  it("climbs out of folders", () => {
    expect(relativeRoute("index.md", "web/edit-a-page.md")).toBe("web/edit-a-page");
    expect(relativeRoute("web/edit-a-page.md", "index.md")).toBe("../");
    expect(relativeRoute("web/edit-a-page.md", "troubleshooting/index.md")).toBe("../troubleshooting/");
    expect(relativeRoute("index.md", "index.md")).toBe("./");
  });
});

describe("renderGuidePage", () => {
  it("takes the first # heading as the title and gives headings GitHub's anchors", () => {
    const page = renderGuidePage("# Edit a page\n\n## Before you start\n\n## Steps\n\n## Steps\n", "web/edit-a-page.md");
    expect(page.title).toBe("Edit a page");
    expect(page.body).not.toContain("<h1");
    expect(page.body).toContain('<h2 id="before-you-start">');
    expect(page.body).toContain('<h2 id="steps">');
    expect(page.body).toContain('<h2 id="steps-1">');
    expect(page.problems).toEqual([]);
    expect(slug("What's `brief` for?")).toBe("whats-brief-for");
  });

  it("keeps the guide's own anchors, alone on a line or inline", () => {
    const page = renderGuidePage('# T\n\n<a id="reach"></a>\n## Reach\n\nText <a id="here"></a>more.\n', "concepts.md");
    expect(page.body).toContain('<a id="reach"></a>');
    expect(page.body).toContain('<a id="here"></a>');
    expect(page.problems).toEqual([]);
  });

  it("rewrites links and marks web links", () => {
    const page = renderGuidePage("# T\n\nSee [edit](web/edit-a-page.md#steps) and [site](https://example.com).\n", "index.md");
    expect(page.body).toContain('<a href="web/edit-a-page#steps">edit</a>');
    expect(page.body).toContain('<a class="ext" href="https://example.com" rel="noopener noreferrer">site</a>');
  });

  it("refuses raw HTML, comments, script links and remote images as build problems", () => {
    const page = renderGuidePage(
      '# T\n\n<script>alert(1)</script>\n\n<!-- hidden -->\n\n<b onclick="x">bold</b>\n\n[x](javascript:alert(1))\n\n[y](/b/secret)\n\n![a](https://evil.example/p.png)\n\n![](images/ok.png)\n',
      "bad.md",
    );
    // What isn't allowed shows as text, never as a tag or an attribute.
    expect(page.body).not.toMatch(/<script|<b[\s>]|<!--|hidden/i);
    expect(page.body).not.toMatch(/<[^>]*(onclick|javascript:|evil\.example)/i);
    expect(page.body).toContain("&#60;script&#62;");
    expect(page.body).toContain("<p>y</p>");
    expect(page.problems.join("\n")).toMatch(/raw HTML/);
    expect(page.problems.join("\n")).toMatch(/HTML comment/);
    expect(page.problems.join("\n")).toMatch(/can't serve/);
    expect(page.problems.join("\n")).toMatch(/isn't a file of the guide/);
    expect(page.problems.join("\n")).toMatch(/no alt text/);
  });

  it("wraps tables so they scroll on a phone, with alignment only", () => {
    const page = renderGuidePage("# T\n\n| A | B |\n|:--|--:|\n| 1 | 2 |\n", "t.md");
    expect(page.body).toContain('<div class="table-wrap"><table>');
    expect(page.body).toContain('<th style="text-align:left">');
  });
});

describe("sanitizeGuide", () => {
  it("drops unknown tags and attributes and closes what's open", () => {
    expect(sanitizeGuide('<p style="color:red" onclick="x">hi<iframe src="x"></iframe>')).toBe("<p>hi</p>");
    expect(sanitizeGuide('<a href="javascript:x" id="ok">l</a>')).toBe('<a id="ok">l</a>');
    expect(sanitizeGuide('<div class="evil">x</div>')).toBe("<div>x</div>");
    expect(sanitizeGuide("a < b > c")).toBe("a &#60; b &#62; c");
  });
});

describe("navFromLlms", () => {
  it("reads llms.txt's groups, their own pages and their sections, in order; only .md pages, no empty group", () => {
    expect(navFromLlms(LLMS)).toEqual([
      { name: "Get started", pages: [{ title: "Home", path: "index.md" }], sections: [{ name: "1. The words", pages: [{ title: "Concepts", path: "concepts.md" }] }] },
      { name: "Use 10x Wiki", pages: [], sections: [{ name: "Use the web app", pages: [{ title: "Edit a page", path: "web/edit-a-page.md" }, { title: "Troubleshooting", path: "troubleshooting/index.md" }] }] },
    ]);
  });
});

describe("buildGuide", () => {
  const pages = new Map([
    ["index.md", "# 10x Wiki user guide\n\nStart with [Concepts](concepts.md).\n"],
    ["concepts.md", "# Concepts\n\nWords.\n"],
    ["web/edit-a-page.md", "# Edit a page\n\n## Steps\n\nBack [home](../index.md).\n"],
    ["troubleshooting/index.md", "# Troubleshooting\n\nHelp.\n"],
  ]);
  const { files, problems } = buildGuide(pages, LLMS, FULL, frame);
  const htmlFiles = [...files].filter(([p]) => p.endsWith(".html"));

  it("writes each page as HTML and as markdown, and llms.txt and llms-full.txt twice", () => {
    expect(problems).toEqual([]);
    expect([...files.keys()].sort()).toEqual(
      [
        "docs/concepts.html", "docs/concepts.md", "docs/index.html", "docs/index.md",
        "docs/troubleshooting/index.html", "docs/troubleshooting/index.md",
        "docs/web/edit-a-page.html", "docs/web/edit-a-page.md",
        "docs/llms.txt", "docs/llms-full.txt", "llms.txt", "llms-full.txt",
      ].sort(),
    );
  });

  it("puts the version on every page and every file", () => {
    for (const [path, text] of files) expect(text, path).toContain("9.8.7");
    for (const [path, text] of htmlFiles) {
      expect(text, path).toContain("10x Wiki 9.8.7 user guide");
      expect(text, path).toContain("This guide is for 10x Wiki 9.8.7");
    }
    expect(files.get("docs/web/edit-a-page.md")).toMatch(/^> 10x Wiki 9\.8\.7 user guide\. Generated from docs\/guide\/web\/edit-a-page\.md\.\n\n# Edit a page/);
  });

  it("has no inline script or style, no remote asset, and keeps out of search engines", () => {
    for (const [path, text] of htmlFiles) {
      expect(text, path).not.toMatch(/<script(?![^>]*\ssrc="\/assets\/)/);
      expect(text, path).not.toMatch(/<style|\sstyle="(?!text-align:(left|center|right)")|\son[a-z]+=/i);
      expect(text, path).not.toMatch(/(src|href)="(https?:)?\/\/(?![^"]*example\.com)/);
      expect(text, path).toContain('<meta name="robots" content="noindex">');
      expect(text, path).toContain('href="/assets/app.css?v=abc123"');
    }
  });

  it("links pages by their served routes, with the current page marked", () => {
    const edit = files.get("docs/web/edit-a-page.html")!;
    expect(edit).toContain('<a href="../">home</a>');
    expect(edit).toContain('href="../troubleshooting/"');
    expect(edit).toContain('href="../web/edit-a-page" aria-current="page"');
    expect(edit).toContain('<link rel="alternate" type="text/markdown" href="edit-a-page.md">');
    expect(edit).toContain("<title>Edit a page · 10x Wiki user guide</title>");
    expect(files.get("docs/index.html")).toContain("<title>10x Wiki user guide</title>");
  });

  it("groups the menu (D172): the group holding the page starts open, the others closed, each section under its heading", () => {
    const edit = files.get("docs/web/edit-a-page.html")!;
    expect(edit).toContain('<li class="guide-group"><details><summary>Get started</summary><ul><li><a class="row" href="../"><span class="name">Home</span></a></li></ul><div class="guide-sec"><p>1. The words</p>');
    expect(edit).toContain('<li class="guide-group"><details open><summary>Use 10x Wiki</summary><div class="guide-sec"><p>Use the web app</p>');
    expect(edit).not.toContain("Every page in one file");
    expect(edit).not.toContain("Empty");
    expect(files.get("docs/index.html")).toContain("<details open><summary>Get started</summary>");
  });

  it("gives a page that is a group of its own one line in the menu, a link in the header, and no Previous or Next (D195)", () => {
    const own = buildGuide(new Map([...pages, ["whats-new.md", "# Release notes\n\nNew.\n"]]), LLMS.replace("## Get started", "## Release notes\n- [Release notes](whats-new.md): each release.\n\n## Get started"), FULL, frame);
    expect(own.problems).toEqual([]);
    const edit = own.files.get("docs/web/edit-a-page.html")!;
    expect(edit).toContain('<ul class="tree guide-nav"><li class="guide-line"><a class="row" href="../whats-new"><span class="name">Release notes</span></a></li><li class="guide-group">');
    expect(edit).toContain('<a class="btn ghost small hide-phone" href="../whats-new">Release notes</a>');
    const notes = own.files.get("docs/whats-new.html")!;
    expect(notes).toContain('href="whats-new" aria-current="page"');
    expect(notes).not.toContain("btn ghost small hide-phone");
    expect(notes).toContain('<a href="./">User guide</a></nav>');
    expect(notes).not.toContain("guide-pager");
    expect(own.files.get("docs/index.html")).toContain('aria-label="Previous and next page"><a class="next" href="concepts"');
    expect(files.get("docs/index.html")).not.toContain("btn ghost small hide-phone");
  });

  it("shows where a page sits: group and section in the breadcrumb, none on the home page", () => {
    expect(files.get("docs/web/edit-a-page.html")).toContain('<a href="../">User guide</a><span aria-hidden="true">/</span><span>Use 10x Wiki</span><span aria-hidden="true">/</span><span>Use the web app</span></nav>');
    expect(files.get("docs/concepts.html")).toContain('<a href="./">User guide</a><span aria-hidden="true">/</span><span>Get started</span><span aria-hidden="true">/</span><span>1. The words</span></nav>');
    expect(files.get("docs/index.html")).toContain('<a href="./">User guide</a></nav>');
  });

  it("ends each page with Previous and Next, in the menu's order across groups", () => {
    const pager = (p: string) => /<nav class="guide-pager"[^>]*>(.*?)<\/nav>/.exec(files.get(p)!)?.[1] ?? null;
    expect(pager("docs/index.html")).toBe('<a class="next" href="concepts" rel="next"><span>Next</span><b>Concepts</b></a>');
    expect(pager("docs/concepts.html")).toBe('<a class="prev" href="./" rel="prev"><span>Previous</span><b>Home</b></a><a class="next" href="web/edit-a-page" rel="next"><span>Next</span><b>Edit a page</b></a>');
    expect(pager("docs/troubleshooting/index.html")).toBe('<a class="prev" href="../web/edit-a-page" rel="prev"><span>Previous</span><b>Edit a page</b></a>');
  });

  it("stamps llms.txt with the version, and points the root copy under /docs/", () => {
    expect(files.get("docs/llms.txt")).toContain("> The guide.\n\n10x Wiki 9.8.7 user guide.\n");
    expect(files.get("docs/llms.txt")).toContain("](web/edit-a-page.md)");
    expect(files.get("llms.txt")).toContain("](/docs/web/edit-a-page.md)");
    expect(files.get("llms-full.txt")).toMatch(/^# 10x Wiki user guide: everything\n\n10x Wiki 9\.8\.7 user guide\.\n/);
  });

  it("knows nothing about the install", () => {
    for (const [path, text] of files) expect(text, path).not.toMatch(/data-install|signed in as|@[a-z0-9-]+\.[a-z]{2,}/i);
  });

  it("has no canonical link in an install's copy", () => {
    for (const [path, text] of htmlFiles) expect(text, path).not.toContain('rel="canonical"');
  });

  describe("the site's copy (D168)", () => {
    const site = buildGuide(pages, LLMS, FULL, { ...frame, site: "https://10xwiki.com" });
    const siteHtml = [...site.files].filter(([p]) => p.endsWith(".html"));

    it("writes only under docs/: the site keeps its own root llms.txt", () => {
      expect(site.problems).toEqual([]);
      expect([...site.files.keys()].filter((p) => !p.startsWith("docs/"))).toEqual([]);
      expect(site.files.has("docs/llms.txt")).toBe(true);
    });

    it("gives each page a canonical link to its route on the site, with no noindex", () => {
      expect(site.files.get("docs/web/edit-a-page.html")).toContain('<link rel="canonical" href="https://10xwiki.com/docs/web/edit-a-page">');
      expect(site.files.get("docs/index.html")).toContain('<link rel="canonical" href="https://10xwiki.com/docs/">');
      expect(site.files.get("docs/troubleshooting/index.html")).toContain('<link rel="canonical" href="https://10xwiki.com/docs/troubleshooting/">');
      for (const [path, text] of siteHtml) expect(text, path).not.toContain("noindex");
    });

    it("loads the app's assets from /docs/assets/, and links the site's home and the source", () => {
      for (const [path, text] of siteHtml) {
        expect(text, path).toContain('href="/docs/assets/app.css?v=abc123"');
        expect(text, path).toContain('<script src="/docs/assets/shell.js?v=abc123"></script>');
        expect(text, path).not.toMatch(/"\/assets\//);
        expect(text, path).toContain('<a class="btn ghost small" href="/">10xwiki.com</a>');
        expect(text, path).toContain(`<a href="${licence.sourceUrl}">Source</a>`);
        expect(text, path).toContain("This guide is for 10x Wiki 9.8.7, the newest release.");
      }
    });
  });
});
