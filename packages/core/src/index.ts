/**
 * Core layer (spec 2.1). May import only @10x-wiki/interfaces and its own
 * files. Enforced by scripts/check-layers.mjs, which runs before every build.
 */
import type { BundleId, ChangeId, Coordination, Identity, Permissions, Principal, Search, SearchHit, Storage } from "@10x-wiki/interfaces";
import { Refused } from "./errors";
import { guide, TOPICS } from "./guides";
import { ping, type PingResult } from "./ping";
import { admit, authenticate, resume, whoami, type WhoAmI } from "./session";
import * as wiki from "./wiki";
import type { Acting, BundleSummary, ChangesQuery, SaveInput, Saved, SourceRemoved } from "./wiki";

export { ping, type PingResult } from "./ping";
export { Refused, type RefusalCode } from "./errors";
export type { WhoAmI } from "./session";
export { TOPICS, type Topic } from "./guides";
/** Pure helpers for surfaces that show pages (the web app). They read text; they decide nothing. */
export { readFrontmatter, type Frontmatter, type Value as FrontmatterValue } from "./frontmatter";
export { INDEX, LOG, isPage, isRaw, titleOf, plainText, SEARCH_FORMAT } from "./pages";
export { parseIndex, NOTE as GENERATED_NOTE, type IndexEntry } from "./generated";
export { PERSONAL, SOURCE_ID, type SourceRemoved, type Acting, type BundleSummary, type ChangesQuery, type PageEditInput, type SaveInput, type Saved } from "./wiki";
export type { BundleId, ChangeId, ChangeRecord, Principal, Revision, SearchHit, Trigger } from "@10x-wiki/interfaces";

export interface CoreDeps {
  version: string;
  identity: Identity;
  permissions: Permissions;
  storage: Storage;
  search: Search;
  coordination: Coordination;
  /** For tests. */
  now?: () => Date;
}

/** What surfaces may call. Built once per request by the host. */
export interface Core {
  ping(): PingResult;
  admit(principal: Principal): Promise<Principal>;
  resume(sessionRecord: unknown): Promise<Principal>;
  authenticate(sessionRecord: unknown): Promise<Principal>;
  whoami(principal: Principal): WhoAmI;

  /** spec 8 tools. Each refuses with Refused, whose message is safe to show. */
  listBundles(principal: Principal): Promise<BundleSummary[]>;
  guide(topic: string): string;
  search(principal: Principal, text: string, bundles?: readonly BundleId[], limit?: number): Promise<SearchHit[]>;
  read(principal: Principal, bundle: BundleId, path: string): ReturnType<typeof wiki.read>;
  save(principal: Principal, input: SaveInput, acting: Acting): Promise<Saved>;
  changes(principal: Principal, query?: ChangesQuery): ReturnType<typeof wiki.changes>;
  undo(principal: Principal, bundle: BundleId, change: ChangeId, acting: Acting): Promise<Saved>;
  /** Bundle admins only; for the web app, never MCP (D36). */
  removeSource(principal: Principal, bundle: BundleId, path: string, acting: Acting): Promise<SourceRemoved>;
  /** Admins: rebuild a bundle's search index from storage. Returns pages indexed. */
  rebuildSearch(principal: Principal, bundle: BundleId): Promise<number>;
}

export function createCore(deps: CoreDeps): Core {
  return {
    ping: () => ping(deps.version),
    admit: (principal) => admit(deps, principal),
    resume: (record) => resume(deps, record),
    authenticate: (record) => authenticate(deps, record),
    whoami,
    listBundles: (principal) => wiki.listBundles(deps, principal),
    guide: (topic) => {
      const text = guide(topic);
      if (text === null) throw new Refused("unknown_topic", `No guide called "${topic}". Topics: ${TOPICS.join(", ")}.`);
      return text;
    },
    search: (principal, text, bundles, limit) => wiki.search(deps, principal, text, bundles, limit),
    read: (principal, bundle, path) => wiki.read(deps, principal, bundle, path),
    save: (principal, input, acting) => wiki.save(deps, principal, input, acting),
    changes: (principal, query) => wiki.changes(deps, principal, query),
    undo: (principal, bundle, change, acting) => wiki.undo(deps, principal, bundle, change, acting),
    removeSource: (principal, bundle, path, acting) => wiki.removeSource(deps, principal, bundle, path, acting),
    rebuildSearch: (principal, bundle) => wiki.rebuildSearch(deps, principal, bundle),
  };
}
