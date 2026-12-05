/**
 * Core layer (spec 2.1). May import only @10x-wiki/interfaces and its own
 * files. Enforced by scripts/check-layers.mjs, which runs before every build.
 */
import type { Audit, AuditPage, BundleId, BundleRole, ChangeId, Coordination, Identity, InstallRole, MemberId, Permissions, Principal, Search, SearchHit, Storage } from "@10x-wiki/interfaces";
import { Refused } from "./errors";
import { guide, TOPICS } from "./guides";
import { ping, type PingResult } from "./ping";
import { admit, authenticate, resume, whoami, type WhoAmI } from "./session";
import * as members from "./members";
import * as wiki from "./wiki";
import type { Acting, BundleSummary, ChangesQuery, CreatePageInput, EditPageInput, SaveInput, Saved, SourceRemoved } from "./wiki";

export { ping, type PingResult } from "./ping";
export { Refused, type RefusalCode } from "./errors";
export type { WhoAmI } from "./session";
export { TOPICS, type Topic } from "./guides";
/** Pure helpers for surfaces that show pages (the web app). They read text; they decide nothing. */
export { readFrontmatter, type Frontmatter, type Value as FrontmatterValue } from "./frontmatter";
export { INDEX, LOG, isPage, isRaw, titleOf, plainText, SEARCH_FORMAT } from "./pages";
export { appendLog, parseIndex, renderIndex, NOTE as GENERATED_NOTE, type IndexEntry, type LogEntry } from "./generated";
export { PERSONAL, SOURCE_ID, type SourceRemoved, type Acting, type BundleSummary, type ChangesQuery, type PageEditInput, type SaveInput, type Saved, type EditPageInput, type CreatePageInput } from "./wiki";
/** The one table of what each role may do (S6): core's checks and the surfaces' buttons. */
export { bundleActions, isInstallAdmin, managesMembers, ROLE_ACTIONS, type BundleAction, type BundleActions } from "./actions";
export { splitPage, setFrontmatterValue, newPageContent, fileNameFor, type PageParts } from "./edit";
export type { BundleMembers, BundleOverview, InstallMember, InviteInput, MembershipResult, NewBundleInput } from "./members";
export type { AuditAction, AuditEntry, AuditPage, BundleId, BundleInfo, BundleRole, ChangeId, ChangeRecord, InstallRole, Member, MemberId, Principal, Revision, SearchHit, Trigger } from "@10x-wiki/interfaces";

export interface CoreDeps {
  version: string;
  identity: Identity;
  permissions: Permissions;
  storage: Storage;
  search: Search;
  coordination: Coordination;
  /** The install's audit log (S6). */
  audit: Audit;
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
  /** Pages whose sources name a file in raw/ (the confirm step before removing it). */
  citedBy(principal: Principal, bundle: BundleId, path: string): Promise<string[]>;
  /** Admins: rebuild a bundle's search index from storage. Returns pages indexed. */
  rebuildSearch(principal: Principal, bundle: BundleId): Promise<number>;

  // ── Web app only (S6). Never exposed through MCP (spec 8). ──
  /** Saves a page edited in the web app; null when nothing changed. Frontmatter comes from storage. */
  editPage(principal: Principal, input: EditPageInput, acting: Acting): Promise<Saved | null>;
  createPage(principal: Principal, input: CreatePageInput, acting: Acting): Promise<Saved & { path: string }>;
  deletePage(principal: Principal, input: { bundle: BundleId; path: string; baseRevision: string }, acting: Acting): Promise<Saved>;
  installRole(principal: Principal): Promise<InstallRole | null>;
  bundleMembers(principal: Principal, bundle: BundleId): Promise<members.BundleMembers>;
  setBundleRole(principal: Principal, bundle: BundleId, email: string, role: BundleRole): Promise<members.MembershipResult>;
  removeFromBundle(principal: Principal, bundle: BundleId, member: MemberId): Promise<{ email: string; historyWritten: boolean }>;
  installMembers(principal: Principal): Promise<members.InstallMember[]>;
  invite(principal: Principal, input: members.InviteInput): Promise<members.MembershipResult>;
  setInstallRole(principal: Principal, member: MemberId, role: InstallRole): Promise<import("@10x-wiki/interfaces").Member>;
  removeFromInstall(principal: Principal, member: MemberId): Promise<{ email: string; sessionsEnded: number | null }>;
  allBundles(principal: Principal): Promise<members.BundleOverview[]>;
  createBundle(principal: Principal, input: members.NewBundleInput): Promise<{ bundle: import("@10x-wiki/interfaces").BundleInfo; historyWritten: boolean }>;
  auditLog(principal: Principal, query?: { limit?: number; cursor?: string }): Promise<AuditPage>;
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
    citedBy: (principal, bundle, path) => wiki.citedBy(deps, principal, bundle, path),
    rebuildSearch: (principal, bundle) => wiki.rebuildSearch(deps, principal, bundle),
    editPage: (principal, input, acting) => wiki.editPage(deps, principal, input, acting),
    createPage: (principal, input, acting) => wiki.createPage(deps, principal, input, acting),
    deletePage: (principal, input, acting) => wiki.deletePage(deps, principal, input, acting),
    installRole: (principal) => members.installRole(deps, principal),
    bundleMembers: (principal, bundle) => members.bundleMembers(deps, principal, bundle),
    setBundleRole: (principal, bundle, email, role) => members.setBundleRole(deps, principal, bundle, email, role),
    removeFromBundle: (principal, bundle, member) => members.removeFromBundle(deps, principal, bundle, member),
    installMembers: (principal) => members.installMembers(deps, principal),
    invite: (principal, input) => members.invite(deps, principal, input),
    setInstallRole: (principal, member, role) => members.setInstallRole(deps, principal, member, role),
    removeFromInstall: (principal, member) => members.removeFromInstall(deps, principal, member),
    allBundles: (principal) => members.allBundles(deps, principal),
    createBundle: (principal, input) => members.createBundle(deps, principal, input),
    auditLog: (principal, query) => members.auditLog(deps, principal, query),
  };
}
