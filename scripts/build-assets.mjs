// Bundles the web app's scripts into apps/worker/public/assets, served from
// our own origin as static assets (spec 7.1: no inline script). Run by
// `npm run build`, and by wrangler before `wrangler dev` and `wrangler
// deploy` (build.command in apps/worker/wrangler.jsonc). Outputs are not
// committed.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

await build({
  absWorkingDir: root,
  entryPoints: {
    editor: "packages/surfaces/web-editor/src/browser.ts",
    copy: "packages/surfaces/web-editor/src/copy.ts",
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
