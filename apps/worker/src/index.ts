/**
 * Cloudflare Worker host: the composition root for one install.
 *
 * Not a layer in spec 2.1. It wires adapters into core and serves the
 * surfaces, so it is the one place allowed to touch both Cloudflare
 * (the OAuth library, the `agents` HTTP wrapper, bindings) and our packages.
 * Keep it thin: no bundle rules here.
 */
import { createAccessIdentity } from "@10x-wiki/adapter-cloudflare-access";
import type { Env } from "./env";
import { ASSET_VERSION } from "./assets.generated";
import { GUIDE_INDEX } from "./guide.generated";
import { BUILD_FROM_GIT, BUILD_TREE } from "./build-info.generated";
import { createWorker, NotConfigured } from "./worker";

// The Durable Object class must be exported from the Worker's entry module.
export { MemberRegistry } from "@10x-wiki/adapter-member-registry";
export { ChangeIndex } from "@10x-wiki/adapter-artifacts";
export { BundleLock, DeviceLimit, SearchIndex } from "@10x-wiki/adapter-durable-objects";

// Not exported: local workerd (wrangler dev) takes every named export of the entry
// for a handler and won't start ("Incorrect type for map entry 'VERSION'").
import { VERSION } from "./version";

export default createWorker({
  version: VERSION,
  tree: BUILD_TREE,
  fromGit: BUILD_FROM_GIT,
  assetVersion: ASSET_VERSION,
  guideIndex: GUIDE_INDEX,
  identity(env, endSessions) {
    const missing = (["ACCESS_ISSUER", "ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET"] as const).filter((k) => !env[k]);
    if (missing.length) throw new NotConfigured(`Missing Worker secrets: ${missing.join(", ")}. See docs/IDENTITY.md.`);
    return createAccessIdentity({
      issuer: env.ACCESS_ISSUER!,
      clientId: env.ACCESS_CLIENT_ID!,
      clientSecret: env.ACCESS_CLIENT_SECRET!,
      endSessions,
    });
  },
}) satisfies ExportedHandler<Env>;
