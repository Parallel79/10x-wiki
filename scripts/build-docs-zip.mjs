// The user guide as a release asset for the product's site (docs/archive/DOCS-PLAN.md
// 3.4, D168): 10x-wiki-docs-<version>.zip, holding one folder, docs/, to put
// at the site's /docs/. It is the guide an install serves at the same commit,
// with three differences for a public copy that search engines may list:
// each page has a canonical link to the site and no noindex, the app's
// stylesheets, script, fonts and icons come along under docs/assets/, and the
// header and Source link point at the site's home and the release on GitHub.
// Installs never get this build: theirs stays noindex (D162).
//
//   node scripts/build-docs-zip.mjs [--site https://10xwiki.com] [--out <folder>]
//
// Run at the release's merge commit (docs/RELEASING.md step 5), after
// `npm run build:assets`. It needs `zip` on the PATH.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GUIDE } from "./build-guide-llms.mjs";
import { guideBuild } from "./build-guide.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(root, "apps/worker/public/assets");
/** What the guide's pages load: no editor, no copy script. */
const NEEDED = ["app.css", "shell.css", "shell.js", "fonts", "icons"];

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
};

/** The zip's files: docs/<path> → content (string or Buffer). Writes nothing. */
export async function docsSite(site) {
  if (!/^https:\/\/[a-z0-9.-]+$/.test(site)) throw new Error(`--site must be https://<host> with no path: ${site}`);
  const { files, problems } = await guideBuild({ assets: "real", site });
  if (problems.length) throw new Error(problems.join("\n"));
  const out = new Map(files);
  for (const name of NEEDED) {
    const from = join(ASSETS, name);
    if (!existsSync(from)) throw new Error(`apps/worker/public/assets/${name} is missing: run npm run build:assets first.`);
    for (const file of name.includes(".") ? [name] : readdirSync(from).map((f) => `${name}/${f}`)) {
      const bytes = readFileSync(join(ASSETS, file));
      // The stylesheets name their fonts and icons under /assets/; on the site they are under /docs/assets/.
      out.set(`docs/assets/${file}`, file.endsWith(".css") ? bytes.toString("utf8").replaceAll("url(/assets/", "url(/docs/assets/") : bytes);
    }
  }
  const images = join(GUIDE, "images");
  if (existsSync(images)) for (const f of readdirSync(images).filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f))) out.set(`docs/images/${f}`, readFileSync(join(images, f)));
  return out;
}

const main = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (main) {
  const site = arg("--site", "https://10xwiki.com");
  const outDir = resolve(arg("--out", root));
  const version = /export const VERSION = "([^"]+)"/.exec(readFileSync(join(root, "apps/worker/src/version.ts"), "utf8"))[1];
  const files = await docsSite(site);
  const work = mkdtempSync(join(tmpdir(), "10x-docs-"));
  try {
    for (const [path, content] of files) {
      mkdirSync(dirname(join(work, path)), { recursive: true });
      writeFileSync(join(work, path), content);
    }
    const zip = join(outDir, `10x-wiki-docs-${version}.zip`);
    rmSync(zip, { force: true });
    // -X: no extra file attributes (owner ids and the like).
    execFileSync("zip", ["-qrX", zip, "docs"], { cwd: work });
    console.log(`docs zip: ${zip} (${files.size} files, for ${site})`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
