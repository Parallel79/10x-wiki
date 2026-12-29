// Builds the user guide into the Worker's static assets (D162,
// docs/archive/DOCS-PLAN.md 3.1): apps/worker/public/docs/<page>.html and <page>.md,
// and llms.txt and llms-full.txt under /docs/ and at the root. Static assets
// are served without running the Worker; public/_headers gives them the web
// app's CSP. Outputs are not committed: they are built from docs/guide every
// build, so they can't drift from it.
//
// Run by `npm run build` and by wrangler before `wrangler dev` and `wrangler
// deploy` (build.command), after scripts/build-assets.mjs, whose asset
// version the pages use. scripts/check-docs.mjs calls guideBuild() to fail on
// a page that won't build.
//
// It also writes apps/worker/src/guide.generated.ts (not committed): the
// root llms.txt, for the MCP tool get_guide("help") (D164). The host puts
// its own origin in front of the links.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GUIDE, guidePages } from "./build-guide-llms.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = join(root, "apps/worker/public");

/** The renderer (packages/surfaces/web/src/guide.ts) and the brand's licence notice, bundled to run here. */
let bundled;
function renderer() {
  bundled ??= bundle();
  return bundled;
}

async function bundle() {
  const out = await build({
    absWorkingDir: root,
    stdin: {
      contents:
        'export { buildGuide } from "./packages/surfaces/web/src/guide.ts"; export { HELP } from "./packages/surfaces/web/src/help.ts"; export { licenceNotice } from "./packages/brand/src/index.ts";',
      resolveDir: root,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    write: false,
    logLevel: "warning",
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}`);
}

const versionOf = () => /export const VERSION = "([^"]+)"/.exec(readFileSync(join(root, "apps/worker/src/version.ts"), "utf8"))[1];

/** The stylesheet version the app's pages use; build-assets.mjs writes it. */
function assetVersion() {
  const file = join(root, "apps/worker/src/assets.generated.ts");
  if (!existsSync(file)) throw new Error("Run scripts/build-assets.mjs first: the guide's pages use its asset version.");
  return /ASSET_VERSION = "([^"]+)"/.exec(readFileSync(file, "utf8"))[1];
}

const tree = () => execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim();

/** The app's Help and Learn more targets (D163): topic → guide page, for scripts/check-docs.mjs. */
export async function helpTargets() {
  return (await renderer()).HELP;
}

/** Every file of the guide as served, and what's wrong. Writes nothing. */
export async function guideBuild({ assets = "check", site } = {}) {
  const { buildGuide, licenceNotice } = await renderer();
  const pages = new Map(guidePages().map((p) => [p, readFileSync(join(GUIDE, p), "utf8")]));
  const version = versionOf();
  return buildGuide(pages, readFileSync(join(GUIDE, "llms.txt"), "utf8"), readFileSync(join(GUIDE, "llms-full.txt"), "utf8"), {
    version,
    assetVersion: assets === "check" ? "check" : assetVersion(),
    licence: licenceNotice(version, tree()),
    ...(site ? { site } : {}),
  });
}

const main = process.argv[1] !== undefined && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
if (main) {
  const { files, problems } = await guideBuild({ assets: "real" });
  if (problems.length) {
    for (const p of problems) console.error(`build-guide: ${p}`);
    process.exit(1);
  }
  writeFileSync(
    join(root, "apps/worker/src/guide.generated.ts"),
    `// Written by scripts/build-guide.mjs. Not committed.\n// The user guide's index (llms.txt, links under /docs/), for get_guide("help") (D164).\nexport const GUIDE_INDEX = ${JSON.stringify(files.get("llms.txt"))};\n`,
  );
  rmSync(join(PUBLIC, "docs"), { recursive: true, force: true });
  for (const [path, text] of files) {
    mkdirSync(dirname(join(PUBLIC, path)), { recursive: true });
    writeFileSync(join(PUBLIC, path), text);
  }
  // Images, when the guide has them (docs/archive/DOCS-PLAN.md 3.7), are copied as they are.
  const images = join(GUIDE, "images");
  if (existsSync(images)) execFileSync("cp", ["-R", images, join(PUBLIC, "docs/images")]);
  console.log(`guide: ${files.size} files in apps/worker/public (version ${versionOf()})`);
}
