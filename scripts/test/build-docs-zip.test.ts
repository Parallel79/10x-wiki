/**
 * The guide for the product's site (D168): the release asset's files, all
 * under docs/, with the app's assets alongside and the stylesheets' fonts
 * pointed there. `npm test` builds the assets first.
 */
import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs script, no types
import { docsSite } from "../build-docs-zip.mjs";

describe("10x-wiki-docs-<version>.zip (D168)", () => {
  it("holds docs/ only: pages, markdown, llms files, images and the app's assets", async () => {
    const files: Map<string, string | Buffer> = await docsSite("https://10xwiki.com");
    const paths = [...files.keys()];
    expect(paths.filter((p) => !p.startsWith("docs/"))).toEqual([]);
    for (const p of ["docs/index.html", "docs/index.md", "docs/llms.txt", "docs/llms-full.txt", "docs/assets/app.css", "docs/assets/shell.css", "docs/assets/shell.js", "docs/assets/icons/favicon.svg", "docs/images/allow-desktop.png"]) expect(paths, p).toContain(p);
    expect(paths.some((p) => p.endsWith("editor.js") || p.endsWith("screens.json"))).toBe(false);
  });

  it("points the stylesheets' fonts and icons under /docs/assets/", async () => {
    const files: Map<string, string | Buffer> = await docsSite("https://10xwiki.com");
    const css = String(files.get("docs/assets/app.css"));
    expect(css).toContain("url(/docs/assets/fonts/");
    expect(css).not.toContain("url(/assets/");
  });

  it("gives pages a canonical link to the site", async () => {
    const files: Map<string, string | Buffer> = await docsSite("https://10xwiki.com");
    expect(String(files.get("docs/web/allow-an-app.html"))).toContain('<link rel="canonical" href="https://10xwiki.com/docs/web/allow-an-app">');
  });

  it("refuses a site that isn't https://<host>", async () => {
    await expect(docsSite("http://10xwiki.com")).rejects.toThrow("https://<host>");
    await expect(docsSite("https://10xwiki.com/docs")).rejects.toThrow("https://<host>");
  });
});
