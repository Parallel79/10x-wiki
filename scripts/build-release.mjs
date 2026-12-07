// Packs one release of the app for the installer (S8, D62): the Worker
// bundle exactly as `wrangler deploy` would upload it (from a dry run), the
// static assets, and the settings the installer needs from
// apps/worker/wrangler.jsonc (compatibility, Durable Objects, exports,
// observability, the assets' _headers). Writes
// apps/installer/src/release.generated.js, which is not committed.
//
//   node scripts/build-release.mjs [--out <path>]
//
// --out writes the same release somewhere else too (the CLI, apps/cli).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
  ".json": "application/json",
  ".html": "text/html",
  ".webmanifest": "application/manifest+json",
};

const root = fileURLToPath(new URL("..", import.meta.url));
const worker = join(root, "apps/worker");
const out = mkdtempSync(join(tmpdir(), "10x-release-"));

try {
  // The dry run runs the build command first, so public/assets is fresh.
  execFileSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", out], { cwd: worker, stdio: ["ignore", "ignore", "inherit"] });

  const config = parseJsonc(readFileSync(join(worker, "wrangler.jsonc"), "utf8"));
  const version = /export const VERSION = "([^"]+)"/.exec(readFileSync(join(worker, "src/version.ts"), "utf8"))?.[1];
  if (!version) throw new Error("VERSION not found in apps/worker/src/version.ts");
  const assetVersion = /ASSET_VERSION = "([^"]+)"/.exec(readFileSync(join(worker, "src/assets.generated.ts"), "utf8"))?.[1];

  const modules = readdirSync(out)
    .filter((f) => f.endsWith(".js") || f.endsWith(".mjs"))
    .map((name) => ({ name, content: readFileSync(join(out, name), "utf8"), type: "application/javascript+module" }));
  if (!modules.some((m) => m.name === "index.js")) throw new Error("The dry run made no index.js");

  const publicDir = join(worker, config.assets.directory);
  const assets = walk(publicDir)
    .filter((f) => !["_headers", "_redirects", ".assetsignore"].includes(relative(publicDir, f)))
    .map((f) => ({ path: "/" + relative(publicDir, f).split("\\").join("/"), b64: readFileSync(f).toString("base64"), contentType: TYPES[extname(f)] ?? "application/octet-stream" }));
  let headers;
  try {
    headers = readFileSync(join(publicDir, "_headers"), "utf8");
  } catch {
    headers = undefined;
  }

  const release = {
    version,
    assetVersion,
    mainModule: "index.js",
    modules,
    assets,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags ?? [],
    exports: config.exports ?? {},
    durableObjects: config.durable_objects?.bindings ?? [],
    ...(headers ? { assetConfig: { _headers: headers } } : {}),
    ...(config.observability ? { observability: config.observability } : {}),
  };
  const text = `// Written by scripts/build-release.mjs. Not committed.\nexport const PACKED = ${JSON.stringify(release)};\n`;
  const at = process.argv.indexOf("--out");
  const targets = [join(root, "apps/installer/src/release.generated.js"), ...(at > 0 && process.argv[at + 1] ? [join(root, process.argv[at + 1])] : [])];
  for (const target of targets) writeFileSync(target, text);
  const kb = Math.round(JSON.stringify(release).length / 1024);
  console.log(`Packed 10x Wiki ${version}: ${modules.length} module(s), ${assets.length} asset(s), ${kb} KB.`);
} finally {
  rmSync(out, { recursive: true, force: true });
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** JSON with // and /* comments and trailing commas, as wrangler.jsonc allows. Strings are left alone. */
function parseJsonc(text) {
  let s = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      s += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      s += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
    } else s += c;
  }
  return JSON.parse(s.replace(/,(\s*[}\]])/g, "$1"));
}
