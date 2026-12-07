// Builds docs/guide/llms-full.txt: every page of the user guide in one file,
// in the order docs/guide/llms.txt lists them. Run: node scripts/build-guide-llms.mjs
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../docs/guide");
const index = fs.readFileSync(path.join(dir, "llms.txt"), "utf8");
const pages = [...index.matchAll(/\]\(([^)]+\.md)\)/g)].map((m) => m[1]);
const all = new Set();
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".md")) all.add(path.relative(dir, p)); } };
walk(dir);
for (const p of [...all]) if (/^[A-Z0-9-]+\.md$/.test(p)) all.delete(p); // working notes, not guide pages
const missing = [...all].filter((p) => !pages.includes(p));
if (missing.length) { console.error(`llms.txt doesn't list: ${missing.join(", ")}`); process.exit(1); }
const out = [
  "# 10x Wiki user guide: every page",
  "",
  "Generated from docs/guide by scripts/build-guide-llms.mjs. Each page starts with a line `=== page: <path> ===`; link to a page by that path, and to a section by its anchor.",
  "",
];
for (const p of pages) out.push(`=== page: ${p} ===`, "", fs.readFileSync(path.join(dir, p), "utf8").trim(), "");
fs.writeFileSync(path.join(dir, "llms-full.txt"), out.join("\n"));
console.log(`llms-full.txt: ${pages.length} pages, ${Math.round(out.join("\n").length / 1024)} KB`);
