// Bundles the web app's scripts into apps/worker/public/assets, served from
// our own origin as static assets (spec 7.1: no inline script). Run by
// `npm run build`, and by wrangler before `wrangler dev` and `wrangler
// deploy` (build.command in wrangler.jsonc at the repo root). Outputs are not
// committed.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

await build({
  absWorkingDir: root,
  entryPoints: {
    editor: "packages/surfaces/web-editor/src/browser.ts",
    copy: "packages/surfaces/web-editor/src/copy.ts",
    // The app shell: left panel, theme (UI-SPEC 4). Loaded by every page.
    shell: "packages/surfaces/web/src/browser/shell.ts",
  },
  outdir: "apps/worker/public/assets",
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  // ProseMirror and markdown-it are MIT licensed; keep their notices.
  legalComments: "eof",
  charset: "utf8",
  logLevel: "warning",
});

// The stylesheet and script addresses carry a hash of their contents (?v=),
// so a deploy that changes any of them is picked up at once, even by a
// browser that cached the old file for a day (public/_headers).
const ASSETS = ["app.css", "shell.css", "editor.js", "copy.js", "shell.js"];
const hash = createHash("sha256");
for (const file of ASSETS) hash.update(readFileSync(`${root}apps/worker/public/assets/${file}`));
writeFileSync(
  `${root}apps/worker/src/assets.generated.ts`,
  `// Written by scripts/build-assets.mjs. Not committed.\nexport const ASSET_VERSION = "${hash.digest("hex").slice(0, 12)}";\n`,
);
