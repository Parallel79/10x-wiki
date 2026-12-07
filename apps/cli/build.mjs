// Bundles the CLI into one file with the release it carries (D75):
// dist/cli.mjs, the package's bin. Run after scripts/build-release.mjs.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
await build({
  entryPoints: [`${here}src/cli.ts`],
  outfile: `${here}dist/cli.mjs`,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  banner: { js: "#!/usr/bin/env node" },
  legalComments: "none",
  logLevel: "warning",
});
console.log("Built apps/cli/dist/cli.mjs");
