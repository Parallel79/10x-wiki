// Builds docs/guide/llms-full.txt: every page of the user guide in one file,
// in the order docs/guide/llms.txt lists them. Run: node scripts/build-guide-llms.mjs
// scripts/check-docs.mjs imports buildLlmsFull to check the committed file is current (D161).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const GUIDE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../docs/guide");

/** Every .md file under the guide folder, as paths relative to it, sorted. */
export function guidePages(dir = GUIDE) {
  const all = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".md")) all.push(path.relative(dir, p).split(path.sep).join("/"));
    }
  };
  walk(dir);
  return all.sort();
}

/** The .md pages llms.txt links to, in its order. */
export const listedPages = (index) => [...index.matchAll(/\]\(([^)#\s]+\.md)\)/g)].map((m) => m[1]);

/** llms-full.txt's text, built from the pages in llms.txt's order. */
export function buildLlmsFull(dir = GUIDE) {
  const pages = listedPages(fs.readFileSync(path.join(dir, "llms.txt"), "utf8"));
  const out = [
    "# 10x Wiki user guide: every page",
    "",
    "Generated from docs/guide by scripts/build-guide-llms.mjs. Each page starts with a line `=== page: <path> ===`; link to a page by that path, and to a section by its anchor.",
    "",
  ];
  for (const p of pages) out.push(`=== page: ${p} ===`, "", fs.readFileSync(path.join(dir, p), "utf8").trim(), "");
  return { text: out.join("\n"), pages };
}

const main = process.argv[1] !== undefined && fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
if (main) {
  const listed = new Set(listedPages(fs.readFileSync(path.join(GUIDE, "llms.txt"), "utf8")));
  const missing = guidePages().filter((p) => !listed.has(p));
  if (missing.length) {
    console.error(`llms.txt doesn't list: ${missing.join(", ")}`);
    process.exit(1);
  }
  const { text, pages } = buildLlmsFull();
  fs.writeFileSync(path.join(GUIDE, "llms-full.txt"), text);
  console.log(`llms-full.txt: ${pages.length} pages, ${Math.round(text.length / 1024)} KB`);
}
