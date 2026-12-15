/**
 * Audit interface (spec 5, D37; S6 decision 9): the install's audit log.
 *
 * Records who changed membership and roles, which bundles were created,
 * every download of everything, clone link and restore (S7). Install admins read it. Like change history it is
 * visibility, not tamper-proof (spec 6), and it is kept for the life of the
 * install.
 *
 * Adapters store entries in order and hand them back newest first. They
 * never decide what is recorded or who may read it: that is core's job.
 */
import type { Scope } from "./common";
import type { CallContext } from "./identity";
import type { Role } from "./permissions";

/** Opaque. */
export type AuditId = string;

export type AuditAction =
  /** Someone new added to the install. role: their install role. */
  | "invited"
  /** An install role changed (member or admin). */
  | "install_role"
  /** Removed from the install, and so from every bundle. */
  | "removed_from_install"
  /** A role given or changed on a bundle. */
  | "bundle_role"
  /** Removed from a bundle. */
  | "removed_from_bundle"
  /** A bundle was created. */
  | "bundle_created"
  /** "Download everything": every bundle, personal ones included (spec 10, D37). */
  | "downloaded"
  /** A read-only clone link for one bundle, with its history (S7). */
  | "clone_link"
  /** A bundle restored from a download into a new bundle (S7). */
  | "restored"
  /** An install setting changed, such as what bundles are called (D75). */
  | "setting_changed"
  /** An AI app address allowed to connect (F4). subject: the host. */
  | "app_host_added"
  /** An AI app address no longer allowed (F4). subject: the host. */
  | "app_host_removed"
  /** A skill published in the skills bank (docs/SKILLS-BANK.md 6.3). detail: the skill and its version. */
  | "skill_published"
  /** A skill rolled back to what it was before its last publish, rollback or retire. detail: the skill and its new version. */
  | "skill_rolled_back"
  /** A skill taken out of use. detail: the skill. */
  | "skill_retired"
  /**
   * A person changed what one of their own connections may reach (D143).
   * subject: the app's host, or an Obsidian device's name. reach: what was
   * added and removed. Never any content.
   */
  | "connection_reach";

/** A bundle in a reach change: its id and its name at the time (null if the person couldn't see it), or every bundle, later ones included. */
export type ReachChangeItem = { readonly id: string; readonly name: string | null } | "all";

/** What a reach change added and removed, for reading and for changing (D143). */
export interface ReachChange {
  readonly read: { readonly added: readonly ReachChangeItem[]; readonly removed: readonly ReachChangeItem[] };
  readonly write: { readonly added: readonly ReachChangeItem[]; readonly removed: readonly ReachChangeItem[] };
}

export interface NewAuditEntry {
  readonly action: AuditAction;
  /** ISO 8601, set by core. */
  readonly time: string;
  /** Email of the person it is about; null for bundle_created. */
  readonly subject: string | null;
  /** The install, or the bundle it is about. */
  readonly scope: Scope;
  /** The bundle's name at the time, so the log reads well later. Null for the install. */
  readonly bundleName: string | null;
  /** The bundle is someone's personal bundle (D37): access to it is flagged. */
  readonly personal: boolean;
  /** The role given, where there is one. */
  readonly role: Role | null;
  /** What it was about, in a few words, where the fields above don't say it: a skill and its version. */
  readonly detail?: string;
  /**
   * Null for a change, written before it is made so nothing goes unrecorded.
   * If that change then fails, a second entry with the same action names the
   * first here: it did not happen.
   */
  readonly failedOf: AuditId | null;
  /** connection_reach only. */
  readonly reach?: ReachChange;
}

export interface AuditEntry extends NewAuditEntry {
  readonly id: AuditId;
  /** Email of who made the change: the caller's principal. */
  readonly actor: string;
}

export interface AuditQuery {
  /** Default 50, at most 200. */
  readonly limit?: number;
  /** From a previous page. Opaque. */
  readonly cursor?: string;
  /** Only entries with one of these actions (S7: the last download). */
  readonly actions?: readonly AuditAction[];
}

export interface AuditPage {
  /** Newest first. */
  readonly entries: readonly AuditEntry[];
  readonly cursor: string | null;
}

export interface Audit {
  /** Appends an entry. The actor is ctx.principal. Entries never change once written. */
  record(ctx: CallContext, entry: NewAuditEntry): Promise<AuditEntry>;
  /** Entries newest first, a page at a time. */
  list(ctx: CallContext, query?: AuditQuery): Promise<AuditPage>;
}
