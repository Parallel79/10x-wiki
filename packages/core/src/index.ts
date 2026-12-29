/**
 * Core layer (spec 2.1). May import only @10x-wiki/interfaces and its own
 * files. Enforced by scripts/check-layers.mjs, which runs before every build.
 */
import type { Audit, AuditPage, BundleId, BundleRole, CallContext, ChangeId, Coordination, Identity, InstallRole, MemberId, Permissions, Principal, Reach, Search, SearchHit, SessionInfo, Settings, Storage } from "@10x-wiki/interfaces";
import { Refused } from "./errors";
import { guide, TOPICS } from "./guides";
import * as checkup from "./health-check";
import * as briefing from "./brief";
import { ping, type PingResult } from "./ping";
import { admit, authenticate, moveConnection, resume, startSession, whoami, type StartedSession, type WhoAmI } from "./session";
import * as members from "./members";
import * as wiki from "./wiki";
import * as exporting from "./export";
import * as doctor from "./health";
import * as connecting from "./connections";
import * as links from "./reach-links";
import * as syncing from "./sync";
import * as sourcing from "./source-search";
import * as skilling from "./skills";
import * as publishing from "./skills-publish";
import * as skillsHealth from "./skills-health";
import * as skillsImport from "./skills-import";
import type { SkillKind } from "./skills-layout";
import { DEFAULT_TERMS, fillTerms, loadTerms, type Terms } from "./terms";
import type { Acting, BundleSummary, ChangesQuery, CreatePageInput, EditPageInput, SaveInput, Saved, SourceRemoved } from "./wiki";

export { ping, type PingResult } from "./ping";
export { Refused, type RefusalCode } from "./errors";
export type { StartedSession, WhoAmI } from "./session";
export type { ReachChoice, ReachSaved, ReachWanted } from "./connections";
export { TOPICS, aiRules, fixPrompt, weeklyCheckPrompt, type Topic } from "./guides";
/** Pure helpers for surfaces that show pages (the web app). They read text; they decide nothing. */
export { readFrontmatter, type Frontmatter, type Value as FrontmatterValue } from "./frontmatter";
export { INDEX, LOG, isFolderMarker, markerFolder, isPage, isRaw, isStuck, shownPath, showHidden, titleOf, plainText, SEARCH_FORMAT, utf8Length } from "./pages";
/** Source search (RAW-SEARCH.md, D124–D126). */
export { MAX_SOURCE_RESULTS, MAX_SOURCE_SNIPPET, MAX_SOURCE_TITLE, PER_SOURCE, SOURCE_FORMAT, SOURCE_RESULTS } from "./sources";
export type { SourceResult, SourceResults } from "./source-search";
export { BRIEF_DESCRIPTION, BRIEF_RECENT, BRIEF_TITLE, oneLine, type Brief, type BriefBundle, type BriefPage } from "./brief";
export { BRIEF_MOST_READ, READ_DAYS } from "./reads";
export type { ReadOptions } from "./wiki";
export { DEFAULT_STALE_DAYS, HEALTH_CODES, LARGE_PAGE_BYTES, LONG_DESCRIPTION, MAX_FINDINGS, MAX_STALE_DAYS, SEVERITY, type Finding, type HealthCode, type HealthCheckQuery, type HealthCheckReport, type RelinkFix, type Severity } from "./health-check";
/** The one link parser (D94, D103): the web app renders with it, health-check reads links with it. */
export { isAttachment, newScan, pageLinks, parseWikilink, resolvePath, wikilinkAt, wikilinkPath, withoutCode, type PageLinks, type Wikilink, type WikilinkScan } from "./links";
export { appendLog, parseIndex, renderIndex, NOTE as GENERATED_NOTE, type IndexEntry, type LogEntry } from "./generated";
export { MAX_DEVICE_LABEL, deviceLabel, PERSONAL, SOURCE_ID, changeKind, type SourceRemoved, type Acting, type BundleSummary, type ChangesQuery, type PageEditInput, type SaveInput, type Saved, type EditPageInput, type CreatePageInput } from "./wiki";
/** The one table of what each role may do (S6): core's checks and the surfaces' buttons. */
export { bundleActions, isInstallAdmin, managesMembers, ROLE_ACTIONS, type BundleAction, type BundleActions } from "./actions";
export { splitPage, setFrontmatterValue, newPageContent, fileNameFor, type PageParts } from "./edit";
export type { BundleMembers, BundleOverview, InstallMember, InviteInput, MembershipResult, NewBundleInput } from "./members";
export { AUDIT_FILE, BUNDLES, CLONE_SECONDS, EXPORT_FORMAT, MANIFEST, README, REMIND_AFTER_DAYS, RESTORE_LIMITS, folderFor, type ArchiveEntry, type CloneLink, type Download, type DownloadReminder, type LastDownload, type RestoreArchive, type RestoreChoice, type RestoreOutcome, type Restored } from "./export";
export { compareVersions, type CheckResult, type HealthInput, type HealthItem, type HealthReport, type HealthStatus, type HostCheck, type UpdateNotice } from "./health";
export { decideSetup, firstAdmin, type SetupFacts } from "./setup";
export { notePathProblem, SYNC_LIMITS, type SyncChange, type SyncFeed, type SyncNote, type SyncNoteState, type SyncReadResult, type SyncSaved, type SyncSaveInput, type SyncVault } from "./sync";
export { NO_DESCRIPTION } from "./generated";
export { DEFAULT_TERMS, TERM_LIMIT, W, fillTerms, termWord, type TermKey, type Terms } from "./terms";
/** The skills bank (docs/SKILLS-BANK.md, D132–D138 and D146). */
export { NOT_GIVEN, NO_SKILL, SKILLS_BANK_KEY, draftRevision, type DraftInput, type DraftSaved, type DraftSummary, type DraftView, type PublishedFile, type SkillList, type SkillSummary } from "./skills";
export { WEB_ONLY, type ApproveInput, type OutOfUse, type Published, type RolledBack, type SeenSkill } from "./skills-publish";
export { OVERLAP_THRESHOLD, OVERRIDE_PHRASES, skillWarnings, overlapping, words as skillWords, type SkillWarning, type WarningCode } from "./skill-warnings";
export { MAX_PACK_FILES, MAX_PACK_SKILLS, packFolders, withOwner, type ImportInput, type ImportResult, type ImportedSkill } from "./skills-import";
export { SKILL_READ_DAYS, STALE_DRAFT_DAYS, type SkillUsage, type SkillsHealthCode, type SkillsHealthFinding, type SkillsHealthReport } from "./skills-health";
export { lineDiff, MAX_DIFF_EDITS, type Diff, type DiffLine, type DiffOp } from "./skill-diff";
export { composeSkill, readSkillMeta, skillFieldsOf, skillProblems, REQUIRED_METADATA, TOP_KEYS, type SkillFields, type SkillFile, type SkillMeta } from "./skill-format";
export { CATALOG, DRAFTS_DIR, MAX_COMPATIBILITY, MAX_DESCRIPTION, MAX_NAME, MAX_SKILL_BYTES, MAX_SKILL_FILE_BYTES, MAX_SKILL_FILES, MAX_SKILL_MD_BYTES, RESOLVER, REVIEW_FILE, SKILL_FILE, AGENT_FILE, SKILLS_DIR, SKILLS_LOG, TESTS_FILE, draftDir, kindOf, mainFile, nameProblem, publishedDir, type SkillKind } from "./skills-layout";
export { parseCatalog, renderCatalog, renderResolver, skillVersions, type CatalogRow, type SkillVersion } from "./skills-generated";
export { SKILLS_ACTIONS, skillsActions, type SkillsActions } from "./actions";
export type { AuditAction, AuditEntry, AuditPage, ReachChange, ReachChangeItem, BundleId, BundleInfo, BundleKind, BundleRole, ChangeId, ChangeKind, ChangeRecord, InstallRole, Member, MemberId, Principal, Reach, Revision, SessionInfo, SearchHit, Trigger } from "@10x-wiki/interfaces";

export interface CoreDeps {
  version: string;
  identity: Identity;
  permissions: Permissions;
  storage: Storage;
  search: Search;
  coordination: Coordination;
  /** The install's audit log (S6). */
  audit: Audit;
  /** Install settings, such as what bundles are called (D75). Without it, the defaults, and nothing can be changed. */
  settings?: Settings;
  /** For tests. */
  now?: () => Date;
  /** For tests: how much one source search may catch up per bundle (RAW-SEARCH.md 6.5). */
  sourceCatchUp?: { bytes: number; ms: number };
  /** The install's web address, such as https://wiki.example.com, for the links in the AI's texts (D145). */
  webUrl?: string;
}

/** What surfaces may call. Built once per request by the host. */
export interface Core {
  ping(): PingResult;
  admit(principal: Principal): Promise<Principal>;
  /** Sign-in, last step: admits a member and returns the record their session keeps (F12). */
  startSession(principal: Principal, reach?: Reach): Promise<StartedSession>;
  resume(sessionRecord: unknown): Promise<Principal>;
  /**
   * Moves a connection's scope from its session record into the member
   * registry (D139). Returns the record to keep from now on, or null when
   * there's nothing to move.
   */
  moveConnection(sessionRecord: unknown, connection: string): Promise<Record<string, unknown> | null>;
  authenticate(sessionRecord: unknown): Promise<Principal>;
  whoami(principal: Principal): WhoAmI;

  /** spec 8 tools. Each refuses with Refused, whose message is safe to show. */
  listBundles(principal: Principal): Promise<BundleSummary[]>;
  guide(topic: string): string;
  search(principal: Principal, text: string, bundles?: readonly BundleId[], limit?: number): Promise<SearchHit[]>;
  /** Text of raw/ sources, when the pages don't answer: contributors and admins, read reach (D124). Snippets only. */
  searchSources(principal: Principal, text: string, bundles?: readonly BundleId[], limit?: number): Promise<sourcing.SourceResults>;
  /** With { count: true }, a person reading the page: counted for the brief (RAW-SEARCH.md 6.10). */
  read(principal: Principal, bundle: BundleId, path: string, options?: wiki.ReadOptions): ReturnType<typeof wiki.read>;
  /** A bundle's name, audience and member count, for saying who will read a change (F3). */
  audience(principal: Principal, bundle: BundleId): Promise<{ name: string; audience: string; members: number }>;
  save(principal: Principal, input: SaveInput, acting: Acting): Promise<Saved>;
  changes(principal: Principal, query?: ChangesQuery): ReturnType<typeof wiki.changes>;
  undo(principal: Principal, bundle: BundleId, change: ChangeId, acting: Acting): Promise<Saved>;
  /** Bundle admins only; for the web app, never MCP (D36). */
  removeSource(principal: Principal, bundle: BundleId, path: string, acting: Acting): Promise<SourceRemoved>;
  /** Pages whose sources name a file in raw/ (the confirm step before removing it). */
  citedBy(principal: Principal, bundle: BundleId, path: string): Promise<string[]>;
  /** Admins: rebuild a bundle's search index from storage. Returns pages indexed. */
  rebuildSearch(principal: Principal, bundle: BundleId): Promise<number>;
  /** Health-check (H1, D103): read-only checks of one bundle. Anyone who can read it (H-D3). */
  healthCheck(principal: Principal, bundle: BundleId, query?: checkup.HealthCheckQuery): Promise<checkup.HealthCheckReport>;
  /** The brief (D119): the person's readable bundles, the pages changed last across them, and health errors. Read-only. */
  brief(principal: Principal): Promise<briefing.Brief>;
  /** The bundle's stale threshold in days (H-Q2). Bundle admins set it; null goes back to 180. */
  setStaleDays(principal: Principal, bundle: BundleId, days: number | null): Promise<number>;

  // ── Web app only (S6). Never exposed through MCP (spec 8). ──
  /** Saves a page edited in the web app; null when nothing changed. Frontmatter comes from storage. */
  editPage(principal: Principal, input: EditPageInput, acting: Acting): Promise<Saved | null>;
  createPage(principal: Principal, input: CreatePageInput, acting: Acting): Promise<Saved & { path: string }>;
  deletePage(principal: Principal, input: { bundle: BundleId; path: string; baseRevision: string }, acting: Acting): Promise<Saved>;
  /** An empty folder under memory/, kept by its `.keep` (D174). */
  createFolder(principal: Principal, input: { bundle: BundleId; folder: string }, acting: Acting): Promise<Saved & { folder: string }>;
  /** The folders kept by a `.keep`, for the tree (D174). Read-only. */
  folders(principal: Principal, bundle: BundleId): Promise<string[]>;
  /** Bundle admins, in the web app: delete a file whose path the checks now refuse (FIX-PLAN D-L). */
  deleteStuck(principal: Principal, bundle: BundleId, path: string, acting: Acting): Promise<Saved>;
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
  auditLog(principal: Principal, query?: { limit?: number; cursor?: string; actions?: readonly import("@10x-wiki/interfaces").AuditAction[] }): Promise<AuditPage>;

  // ── Export (S7). Install admins only; each one is in the audit log first. ──
  /** Every bundle, the manifest and the audit log, as files for a zip, read lazily. */
  downloadEverything(principal: Principal): Promise<exporting.Download>;
  lastDownload(principal: Principal): Promise<exporting.LastDownload | null>;
  /** For the home page: null unless the last download is over seven days old or there never was one. */
  downloadReminder(principal: Principal): Promise<exporting.DownloadReminder | null>;
  /** A read-only git credential for one bundle, for 10 minutes (F14). Shown once. */
  cloneLink(principal: Principal, bundle: BundleId): Promise<exporting.CloneLink>;
  /** Restores one bundle from a download into a new bundle. */
  restoreBundle(principal: Principal, archive: exporting.RestoreArchive, choice: string | null): Promise<exporting.RestoreOutcome>;
  /** The doctor (S8): install admins only. Host checks come in; every result is plain words with a fix. */
  health(principal: Principal, input: doctor.HealthInput): Promise<doctor.HealthReport>;
  /** "A newer version exists", for install admins only. */
  updateNotice(principal: Principal, latest: string | null, link: string | null): Promise<doctor.UpdateNotice | null>;

  // ── What people call bundles (D75) ──
  /** The install's words for a bundle; the default if none was chosen or settings can't be read. Read once per core. */
  // ── AI app connections (F4) ──
  /** Whether an app whose access goes to this host may connect. Asked before anyone signs in. */
  appHostAllowed(host: string): Promise<boolean>;
  /** The hosts AI apps may send access to. */
  appHosts(): Promise<string[]>;
  /** Install admins: allow a host, or stop allowing it. Audited. */
  setAppHost(principal: Principal, host: string, allowed: boolean): Promise<string[]>;
  /** The person's sessions; an install admin may ask for a member's. */
  connections(principal: Principal, member?: MemberId | null): Promise<SessionInfo[]>;
  /** Ends one session; an install admin may end a member's. */
  disconnect(principal: Principal, session: string, member?: MemberId | null): Promise<boolean>;
  /** What the caller may give a connection: their bundles, and the skills bank for reading only (D156). */
  reachChoices(principal: Principal): Promise<connecting.ReachChoice[]>;
  /** Changes what one of the caller's own connections may reach, within their role; audited (D139–D143). */
  setConnectionReach(principal: Principal, connection: string, wanted: connecting.ReachWanted): Promise<connecting.ReachSaved>;
  /** Lets one of the caller's own connections change one more bundle they can change (D140). */
  allowBundle(principal: Principal, connection: string, bundle: BundleId): Promise<connecting.ReachSaved>;
  /** Connected apps in the web app, or null when the host gave no web address (D145). */
  connectionsUrl(): string | null;
  /** The Allow page for this connection and bundle, or null when there isn't one to name (D145). */
  allowUrl(principal: Principal, bundle: BundleId): string | null;
  /** Ends every session the person holds, at once (a new session key, F12); an install admin may do it for a member. */
  signOutEverywhere(principal: Principal, member?: MemberId | null): Promise<number>;

  // ── The Obsidian plugin's sync API (plugin spec S-1, D91). Note paths are relative to memory/. ──
  /** Vaults the person can sync with, and their role. */
  syncVaults(principal: Principal): Promise<syncing.SyncVault[]>;
  /** Notes changed since a cursor (or every note, with none), with their revision now. */
  syncChanges(principal: Principal, bundle: BundleId, since: string | null): Promise<syncing.SyncFeed>;
  /** Several notes, exactly as stored. */
  syncRead(principal: Principal, bundle: BundleId, paths: readonly string[]): Promise<syncing.SyncReadResult>;
  /** Notes saved as one change through save; a rename is one change (S-7). acting.trigger is "obsidian". */
  syncSave(principal: Principal, input: syncing.SyncSaveInput, acting: Acting): Promise<syncing.SyncSaved>;

  terms(principal: Principal): Promise<Terms>;
  /** Install admins: choose the words, or null for the default. Recorded in the audit log first. */
  setTerms(principal: Principal, input: { one: string; many: string } | null): Promise<Terms>;

  // ── The skills bank (docs/SKILLS-BANK.md; D132–D138 and D146) ──
  /** Install admins: makes the install's one skills bank, with its first admin (default: the caller). */
  createSkillsBank(principal: Principal, input?: { firstAdmin?: string }): Promise<{ bundle: import("@10x-wiki/interfaces").BundleInfo; historyWritten: boolean }>;
  /** Published skills for every install member; open drafts' names for contributors and admins. */
  listSkills(principal: Principal): Promise<skilling.SkillList>;
  /** Contributors and admins: replaces one skill's draft. Format errors refuse it (6.2). */
  saveDraft(principal: Principal, input: skilling.DraftInput, acting: Acting): Promise<skilling.DraftSaved>;
  /** The draft's authors, or an admin of the bank: deletes a draft. */
  discardDraft(principal: Principal, input: { name: string; draftRevision: string | null }, acting: Acting): Promise<skilling.DraftSaved>;
  /** A zip of skill folders, as drafts in one change (SK7, D152). */
  importSkills(principal: Principal, archive: exporting.RestoreArchive, input: skillsImport.ImportInput, acting: Acting): Promise<skillsImport.ImportResult>;
  /** A published file of a skill, exactly as approved; never a draft. Every install member. */
  /** With { count: true }, an AI fetching the skill (get_skill): counted by day, with no principal (6.8). */
  /** A published skill's or agent's file (SK6: kind refuses the other kind, naming its tool). */
  readSkill(principal: Principal, name: string, file?: string, options?: { count?: boolean; kind?: SkillKind }): Promise<skilling.PublishedFile>;
  /** What published agents say they use (skills, memory banks), by name; null for one that can't be read (D182). Never counted. */
  agentUses(principal: Principal, names: readonly string[]): Promise<Map<string, skilling.AgentUses | null>>;
  /** The bank's admins: get_skill counts for the last 30 and 90 days. */
  skillUsage(principal: Principal): Promise<skillsHealth.SkillUsage>;
  /** The bank's admins: the skills health check (6.5). */
  skillsHealth(principal: Principal): Promise<skillsHealth.SkillsHealthReport>;
  /** One open draft, what it would replace, its checks and who wrote it: contributors and admins. */
  readDraft(principal: Principal, name: string): Promise<skilling.DraftView>;
  /** A skill's versions, newest first. */
  skillHistory(principal: Principal, name: string): Promise<import("./skills-generated").SkillVersion[]>;
  /** The bank's admins: skills that were published and aren't now, the latest first (D187). */
  outOfUseSkills(principal: Principal): Promise<publishing.OutOfUse[]>;
  /** The skills bank's changes, newest first: contributors and admins (6.9). */
  skillsBankChanges(principal: Principal, limit?: number): Promise<{ changes: import("@10x-wiki/interfaces").ChangeRecord[]; more: boolean }>;
  // Web app only, admins of the skills bank (6.3). Core refuses any other trigger, an agent, or a connection's reach.
  approveSkill(principal: Principal, input: publishing.ApproveInput, acting: Acting): Promise<publishing.Published>;
  sendBackSkill(principal: Principal, input: { name: string; comment: string }, acting: Acting): Promise<{ changeId: ChangeId }>;
  rollbackSkill(principal: Principal, input: publishing.SeenSkill, acting: Acting): Promise<publishing.RolledBack>;
  retireSkill(principal: Principal, input: publishing.SeenSkill, acting: Acting): Promise<{ changeId: ChangeId }>;
  /** Publishes again a skill that is out of use, bound to the change the admin saw (D187). */
  bringBackSkill(principal: Principal, input: publishing.SeenSkill, acting: Acting): Promise<publishing.RolledBack>;
}

export function createCore(coreDeps: CoreDeps): Core {
  // Which bundle is the skills bank (D146): read from settings once per core, like the terms. A failed read isn't kept.
  let bank: Promise<BundleId | null> | null = null;
  const settings = coreDeps.settings;
  const deps = {
    ...coreDeps,
    ...(settings
      ? {
          skillsBank: (ctx: CallContext) =>
            (bank ??= settings.all(ctx).then(skilling.skillsBankOf, (error: unknown) => {
              bank = null;
              throw error;
            })),
          rememberSkillsBank: (id: BundleId) => {
            bank = Promise.resolve(id);
          },
        }
      : {}),
  };
  // Core is made per request, so this is read at most once per request.
  let words: Promise<Terms> | null = null;
  const terms = (principal: Principal) => (words ??= loadTerms(deps.settings, { principal, credential: null }));
  const core: Core = {
    ping: () => ping(deps.version),
    admit: (principal) => admit(deps, principal),
    startSession: (principal, reach) => startSession(deps, principal, reach),
    resume: (record) => resume(deps, record),
    moveConnection: (record, connection) => moveConnection(deps, record, connection),
    authenticate: (record) => authenticate(deps, record),
    whoami,
    listBundles: (principal) => wiki.listBundles(deps, principal),
    guide: (topic) => {
      const text = guide(topic);
      if (text === null) throw new Refused("unknown_topic", `No guide called "${topic}". Topics: ${TOPICS.join(", ")}.`);
      return text;
    },
    search: (principal, text, bundles, limit) => wiki.search(deps, principal, text, bundles, limit),
    searchSources: (principal, text, bundles, limit) => sourcing.searchSources(deps, principal, text, bundles, limit),
    read: (principal, bundle, path, options) => wiki.read(deps, principal, bundle, path, options),
    audience: (principal, bundle) => wiki.audience(deps, principal, bundle),
    save: (principal, input, acting) => wiki.save(deps, principal, input, acting),
    changes: (principal, query) => wiki.changes(deps, principal, query),
    undo: (principal, bundle, change, acting) => wiki.undo(deps, principal, bundle, change, acting),
    removeSource: (principal, bundle, path, acting) => wiki.removeSource(deps, principal, bundle, path, acting),
    citedBy: (principal, bundle, path) => wiki.citedBy(deps, principal, bundle, path),
    rebuildSearch: (principal, bundle) => wiki.rebuildSearch(deps, principal, bundle),
    healthCheck: async (principal, bundle, query) => {
      const [report, words] = await Promise.all([checkup.healthCheck(deps, principal, bundle, query), terms(principal)]);
      return { ...report, findings: report.findings.map((f) => ({ ...f, message: fillTerms(f.message, words) })) };
    },
    brief: (principal) => briefing.brief(deps, principal),
    setStaleDays: (principal, bundle, days) => checkup.setStaleDays(deps, principal, bundle, days),
    editPage: (principal, input, acting) => wiki.editPage(deps, principal, input, acting),
    createPage: (principal, input, acting) => wiki.createPage(deps, principal, input, acting),
    deletePage: (principal, input, acting) => wiki.deletePage(deps, principal, input, acting),
    createFolder: (principal, input, acting) => wiki.createFolder(deps, principal, input, acting),
    folders: (principal, bundle) => wiki.folders(deps, principal, bundle),
    deleteStuck: (principal, bundle, path, acting) => wiki.deleteStuck(deps, principal, bundle, path, acting),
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
    downloadEverything: (principal) => exporting.downloadEverything(deps, principal),
    lastDownload: (principal) => exporting.lastDownload(deps, principal),
    downloadReminder: (principal) => exporting.downloadReminder(deps, principal),
    cloneLink: (principal, bundle) => exporting.cloneLink(deps, principal, bundle),
    restoreBundle: (principal, archive, choice) => exporting.restoreBundle(deps, principal, archive, choice),
    health: (principal, input) => doctor.health(deps, principal, input),
    updateNotice: (principal, latest, link) => doctor.updateNotice(deps, principal, latest, link),
    appHostAllowed: (host) => connecting.appHostAllowed(deps, host),
    appHosts: () => connecting.appHosts(deps),
    setAppHost: (principal, host, allowed) => connecting.setAppHost(deps, principal, host, allowed),
    connections: (principal, member) => connecting.connections(deps, principal, member ?? null),
    disconnect: (principal, session, member) => connecting.disconnect(deps, principal, session, member ?? null),
    reachChoices: (principal) => connecting.reachChoices(deps, principal),
    setConnectionReach: (principal, connection, wanted) => connecting.setConnectionReach(deps, principal, connection, wanted),
    allowBundle: (principal, connection, bundle) => connecting.allowBundle(deps, principal, connection, bundle),
    connectionsUrl: () => links.connectionsUrl(deps),
    allowUrl: (principal, bundle) => links.allowUrl(deps, principal, bundle),
    signOutEverywhere: (principal, member) => connecting.signOutEverywhere(deps, principal, member ?? null),
    syncVaults: (principal) => syncing.vaults(deps, principal),
    syncChanges: (principal, bundle, since) => syncing.changes(deps, principal, bundle, since),
    syncRead: (principal, bundle, paths) => syncing.read(deps, principal, bundle, paths),
    syncSave: (principal, input, acting) => syncing.saveNotes(deps, principal, input, acting),
    terms,
    setTerms: async (principal, input) => {
      const chosen = await members.setTerms(deps, principal, input);
      words = Promise.resolve(chosen);
      return chosen;
    },
    createSkillsBank: (principal, input) => skilling.createSkillsBank(deps, principal, input),
    listSkills: (principal) => skilling.listSkills(deps, principal),
    saveDraft: (principal, input, acting) => skilling.saveDraft(deps, principal, input, acting),
    discardDraft: (principal, input, acting) => skilling.discardDraft(deps, principal, input, acting),
    importSkills: (principal, archive, input, acting) => skillsImport.importPack(deps, principal, archive, input, acting),
    readSkill: (principal, name, file, options) => skilling.readSkill(deps, principal, name, file, options),
    agentUses: (principal, names) => skilling.agentUses(deps, principal, names),
    skillUsage: (principal) => skillsHealth.skillUsage(deps, principal),
    skillsHealth: (principal) => skillsHealth.skillsHealth(deps, principal),
    readDraft: (principal, name) => skilling.readDraft(deps, principal, name),
    skillHistory: (principal, name) => skilling.skillHistory(deps, principal, name),
    skillsBankChanges: (principal, limit) => skilling.bankChanges(deps, principal, limit),
    approveSkill: (principal, input, acting) => publishing.approve(deps, principal, input, acting),
    sendBackSkill: (principal, input, acting) => publishing.sendBack(deps, principal, input, acting),
    rollbackSkill: (principal, input, acting) => publishing.rollback(deps, principal, input, acting),
    retireSkill: (principal, input, acting) => publishing.retire(deps, principal, input, acting),
    bringBackSkill: (principal, input, acting) => publishing.bringBack(deps, principal, input, acting),
    outOfUseSkills: (principal) => publishing.outOfUse(deps, principal),
  };
  return withTerms(core, terms);
}

const isPrincipal = (v: unknown): v is Principal => typeof v === "object" && v !== null && typeof (v as Principal).email === "string" && typeof (v as Principal).type === "string";

/** Every refusal leaves core with the install's word for a bundle in it, never a marker (D75). */
function withTerms(core: Core, terms: (principal: Principal) => Promise<Terms>): Core {
  const fill = async (error: unknown, first: unknown): Promise<never> => {
    if (error instanceof Refused && error.message.includes("\u0001")) {
      error.message = fillTerms(error.message, isPrincipal(first) ? await terms(first) : DEFAULT_TERMS);
    }
    throw error;
  };
  const wrapped: Record<string, unknown> = {};
  for (const [name, fn] of Object.entries(core) as [string, (...args: unknown[]) => unknown][]) {
    wrapped[name] = (...args: unknown[]) => {
      const result = fn(...args);
      return result instanceof Promise ? result.catch((e) => fill(e, args[0])) : result;
    };
  }
  return wrapped as unknown as Core;
}
