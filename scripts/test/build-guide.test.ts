/**
 * The served guide (D162): the real docs/guide builds without a problem,
 * every anchor the docs check accepts is an id in the HTML, and the static
 * files get the web app's own security headers (spec 7.1), plus noindex.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { securityHeaders } from "../../packages/surfaces/web/src/respond";
import { renderMarkdown } from "../../packages/surfaces/web/src/markdown";
import { docsRoute, HELP } from "../../packages/surfaces/web/src/help";
// @ts-expect-error: a plain .mjs build script, no type declarations
import { guideBuild } from "../build-guide.mjs";
// @ts-expect-error: a plain .mjs build script, no type declarations
import { GUIDE, guidePages } from "../build-guide-llms.mjs";
// @ts-expect-error: a plain .mjs build script, no type declarations
import { anchors, helpProblems } from "../check-docs.mjs";

const root = join(import.meta.dirname, "..", "..");

describe("the real guide", async () => {
  const { files, problems } = (await guideBuild()) as { files: Map<string, string>; problems: string[] };
  const pages = guidePages() as string[];

  it("builds with no problem", () => {
    expect(problems).toEqual([]);
    expect(files.size).toBe(pages.length * 2 + 4);
  });

  it("has an id for every anchor the docs check accepts", () => {
    for (const page of pages) {
      const htmlText = files.get(`docs/${page.slice(0, -3)}.html`)!;
      const ids = new Set([...htmlText.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
      const title = /^#\s+(.+?)\s*$/m.exec(readFileSync(join(GUIDE, page), "utf8"))?.[1];
      for (const anchor of anchors(readFileSync(join(GUIDE, page), "utf8")) as Set<string>) {
        // The page's own # title is shown in the page head, not as a section.
        if (title && anchor === anchor.replace(/-\d+$/, "") && anchor === (anchors(`# ${title}`) as Set<string>).values().next().value) continue;
        expect(ids.has(anchor), `${page}#${anchor}`).toBe(true);
      }
    }
  });

  it("is nowhere near the limit on a page's links, drawn as a page in the app (D196)", () => {
    for (const page of pages) expect(renderMarkdown(readFileSync(join(GUIDE, page), "utf8"), { bundle: "b", path: `memory/${page}` }), page).not.toContain("link-limit");
  });

  it("has no inline script or style", () => {
    for (const [path, text] of files) {
      if (!path.endsWith(".html")) continue;
      expect(text, path).not.toMatch(/<script(?![^>]*\ssrc="\/assets\/shell\.js\?v=)/);
      expect(text, path).not.toMatch(/<style|\sstyle="(?!text-align:(left|center|right)")|\son[a-z]+=/i);
    }
  });
});

describe("public/_headers for the guide", () => {
  const text = readFileSync(join(root, "apps/worker/public/_headers"), "utf8");
  const block = (route: string) => {
    const at = text.split(/\r?\n/).indexOf(route);
    expect(at, route).toBeGreaterThan(-1);
    const out = new Map<string, string>();
    for (const line of text.split(/\r?\n/).slice(at + 1)) {
      const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
      if (!m) break;
      out.set(m[1]!.toLowerCase(), m[2]!);
    }
    return out;
  };

  it.each(["/docs/*", "/llms.txt", "/llms-full.txt"])("%s gets the web app's headers, noindex, and a short public cache", (route) => {
    const headers = block(route);
    // The app's page headers, less the two that differ for public files.
    securityHeaders().forEach((value, key) => {
      if (key === "content-type" || key === "cache-control") return;
      expect(headers.get(key), `${route} ${key}`).toBe(value);
    });
    expect(headers.get("x-robots-tag")).toBe("noindex");
    expect(headers.get("cache-control")).toBe("public, max-age=300");
  });

  it("serves the markdown copies as markdown", () => {
    expect(block("/docs/*.md").get("content-type")).toBe("text/markdown; charset=utf-8");
  });
});

describe("the app's Help and Learn more links (D163)", async () => {
  const { files } = (await guideBuild()) as { files: Map<string, string> };
  const pages = new Map((guidePages() as string[]).map((p) => [p, readFileSync(join(GUIDE, p), "utf8")]));

  it("all go to a guide page and anchor that exist", () => {
    expect(helpProblems(HELP, pages)).toEqual([]);
  });

  it("fail the docs check when a page or anchor doesn't exist", () => {
    expect(helpProblems({ a: "web/gone.md", b: "web/connected-apps.md#gone", c: "web/connected-apps.md" }, pages)).toEqual([
      "HELP.a in packages/surfaces/web/src/help.ts goes to web/gone.md, which isn't a guide page.",
      "HELP.b in packages/surfaces/web/src/help.ts goes to web/connected-apps.md#gone, but web/connected-apps.md has no anchor #gone.",
    ]);
  });

  it("point at the routes the build serves", () => {
    for (const [topic, target] of Object.entries(HELP)) {
      const route = docsRoute(target).split("#")[0]!.replace(/^\//, "");
      const file = route.endsWith("/") ? `${route}index.html` : `${route}.html`;
      expect(files.has(file), `${topic}: ${file}`).toBe(true);
    }
    expect(docsRoute("index.md")).toBe("/docs/");
    expect(docsRoute("troubleshooting/index.md#x")).toBe("/docs/troubleshooting/#x");
    expect(docsRoute("web/edit-a-page.md")).toBe("/docs/web/edit-a-page");
  });

  it("each topic is linked from somewhere in the app", () => {
    const source = ["packages/surfaces/web/src", "apps/worker/src"]
      .flatMap((dir) => readdirSync(join(root, dir)).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "help.ts").map((f) => readFileSync(join(root, dir, f), "utf8")))
      .join("\n");
    for (const topic of Object.keys(HELP)) expect(source.includes(`"${topic}"`), topic).toBe(true);
  });
});
