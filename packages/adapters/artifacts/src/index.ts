/**
 * Cloudflare Artifacts adapter (spec 2.1, 2.2, 6). Implements Storage over
 * one repo per bundle, with a per-bundle Durable Object as the change index.
 * Never imports core or surfaces.
 */
export { ArtifactsStorage, type ArtifactsStorageOptions, type ArtifactsUsage } from "./storage";
export { ChangeIndex } from "./change-index";
export const backend = "artifacts" as const;
