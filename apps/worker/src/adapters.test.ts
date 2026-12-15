/**
 * Gate A7: the same conformance suites the in-memory adapter passes, on the
 * Cloudflare adapters inside workerd. Artifacts runs on its local simulator
 * (real git underneath), Durable Objects on real SQLite.
 */
import { env } from "cloudflare:test";
import { coordinationConformance, searchConformance, storageConformance } from "@10x-wiki/conformance";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import type { Env } from "./env";

const e = env as Env;
let run = 0;
const fresh = () => `${Date.now().toString(36)}-${(run++).toString(36)}`;

storageConformance("artifacts (local simulator)", async () => {
  const storage = new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES });
  return { storage, failNextWriteAfter: (n) => storage.failNextWriteAfter(n) };
});

// Each test gets bundles no other test has used, so objects start empty.
searchConformance("durable object (SQLite FTS5)", async () => {
  const search = durableSearch(e.SEARCH);
  const prefix = fresh();
  const rename = (b: string) => `${b}:${prefix}`;
  return {
    search: {
      capabilities: search.capabilities,
      index: (u) => search.index({ ...u, bundle: rename(u.bundle) }),
      format: (bundle) => search.format(rename(bundle)),
      notes: (ctx, bundle) => search.notes(ctx, rename(bundle)),
      query: async (ctx, text, bundles, limit) =>
        (await search.query(ctx, text, bundles.map(rename), limit)).map((h) => ({ ...h, bundle: h.bundle.slice(0, -prefix.length - 1) })),
      sources: {
        index: (u) => search.sources!.index({ ...u, bundle: rename(u.bundle) }),
        files: (bundle) => search.sources!.files(rename(bundle)),
        format: (bundle) => search.sources!.format(rename(bundle)),
        query: async (ctx, text, bundles, limit, perSource) =>
          (await search.sources!.query(ctx, text, bundles.map(rename), limit, perSource)).map((h) => ({ ...h, bundle: h.bundle.slice(0, -prefix.length - 1) })),
      },
      reads: {
        countRead: (bundle, path, day, keepFrom) => search.reads!.countRead(rename(bundle), path, day, keepFrom),
        mostRead: (bundle, sinceDay, limit) => search.reads!.mostRead(rename(bundle), sinceDay, limit),
      },
    },
  };
});

coordinationConformance("durable object", async () => {
  const c = durableCoordination(e.LOCKS);
  const prefix = fresh();
  return { coordination: { withBundleLock: (bundle, fn, options) => c.withBundleLock(`${bundle}:${prefix}`, fn, options) } };
});
