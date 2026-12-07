/**
 * The bin entry, bundled to dist/cli.mjs. Unpacks the release this CLI
 * carries and hands the real world to main().
 */
import type { Release } from "@10x-wiki/adapter-cloudflare-api";
import { main, realDeps } from "./main";
import { PACKED } from "./release.generated.js";

const release: Release = {
  ...PACKED,
  assets: PACKED.assets.map((a) => ({ path: a.path, contentType: a.contentType, bytes: Uint8Array.from(Buffer.from(a.b64, "base64")) })),
};

process.on("SIGINT", () => {
  process.stderr.write("\nStopped. Run the same command again to carry on from here.\n");
  process.exit(130);
});

main(process.argv.slice(2), realDeps(release)).then(
  (code) => process.exit(code),
  () => {
    process.stderr.write("Something unexpected went wrong. Run the same command again: anything already done is skipped.\n");
    process.exit(1);
  },
);
