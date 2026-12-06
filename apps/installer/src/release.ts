/** The release this installer carries, unpacked from release.generated.js. */
import type { Release } from "@10x-wiki/adapter-cloudflare-api";
import { PACKED } from "./release.generated";

export const ASSET_VERSION = PACKED.assetVersion ?? PACKED.version;

export const RELEASE: Release = {
  ...PACKED,
  assets: PACKED.assets.map((a) => ({ path: a.path, contentType: a.contentType, bytes: Uint8Array.from(atob(a.b64), (c) => c.charCodeAt(0)) })),
};
