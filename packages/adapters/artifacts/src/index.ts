/**
 * Cloudflare Artifacts adapter (spec 2.1, 2.2). The only layer that may use
 * vendor SDKs. Implements @10x-wiki/interfaces; never imports core or surfaces.
 *
 * Empty in S1. Built in S4.
 */
export const backend = "artifacts" as const;
