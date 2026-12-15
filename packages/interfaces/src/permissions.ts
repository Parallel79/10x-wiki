/**
 * Permissions interface (spec 2.2, 5).
 *
 * Two scopes: the install (who belongs at all; install admins) and each
 * bundle (viewer, contributor, admin). Members are people, identified by
 * email; their ids are opaque (rule 2).
 *
 * Adapters store and answer. Deciding who may change what (only admins
 * manage members; never leave an install without an admin) is core's job.
 *
 * Every call carries the caller's context (D26). A backend with no identity
 * of its own (Drive) acts as the caller, so the backend enforces its own
 * rules too; our member registry records who made a change and ignores the
 * credential.
 */
import type { MemberId, Scope } from "./common";
import type { CallContext, Reach } from "./identity";

export type InstallRole = "member" | "admin";
export type BundleRole = "viewer" | "contributor" | "admin";
/** InstallRole in the INSTALL scope, BundleRole in a bundle. */
export type Role = InstallRole | BundleRole;

export interface Member {
  readonly id: MemberId;
  /** Lower-cased. */
  readonly email: string;
  readonly role: Role;
}

/**
 * A member's current session key (FIX-PLAN F12). A random secret kept only
 * in the strongly consistent store. Every session carries the key it was
 * made with, and a session whose key isn't the current one is refused, so
 * replacing the key ends every session at once, without relying on KV.
 */
export interface SessionKey {
  readonly member: MemberId;
  readonly key: string;
  /**
   * Only when asked with a connection id (D139): that connection's reach, or
   * null when none is kept for it under this member. Absent otherwise.
   */
  readonly reach?: Reach | null;
}

/**
 * One connection's reach, kept in the strongly consistent store (D139), so
 * the person can change it without connecting again. Keyed by the
 * connection's id (the OAuth grant id), under the member it belongs to.
 */
export interface ConnectionReach {
  readonly connection: string;
  readonly reach: Reach;
  /** ISO 8601: when it was last written. */
  readonly updated: string;
}

/**
 * Days a connection's reach is kept after it was last written. A connection
 * lasts 30 days at most (D85), so older rows are left over from ended ones and
 * go whenever a reach is written. A missing row reaches nothing, so pruning
 * can never widen anything.
 */
export const CONNECTION_REACH_DAYS = 31;

export interface PermissionsCapabilities {
  /** setRole and removeMember work. Drive may be read-only to us. */
  readonly managesMembers: boolean;
}

export interface Permissions {
  readonly capabilities: PermissionsCapabilities;

  /**
   * Whether the caller belongs to the install at all. Unknown people get
   * nothing (spec 5), however they signed in. Must be strongly consistent:
   * a removal is seen by the next call (D12).
   */
  isMember(ctx: CallContext): Promise<boolean>;

  /** The caller's role in a scope, or null. Install scope: member or admin. */
  roleFor(ctx: CallContext, scope: Scope): Promise<Role | null>;

  /**
   * Sets a role. Someone new to the install becomes an install member too
   * (an invite). Throws invalid for a role that does not fit the scope or a
   * malformed email; unsupported when capabilities.managesMembers is false.
   */
  setRole(ctx: CallContext, scope: Scope, email: string, role: Role): Promise<Member>;

  /**
   * Removes a member from a bundle, or with INSTALL from the install and
   * every bundle. Returns whether they were a member there.
   */
  removeMember(ctx: CallContext, scope: Scope, member: MemberId): Promise<boolean>;

  /** Members of a scope, sorted by email. */
  listMembers(ctx: CallContext, scope: Scope): Promise<Member[]>;

  /**
   * The caller's member id and current session key, or null if they are not
   * a member. The key is made on the first call and kept until replaced.
   * Removing someone from the install forgets theirs, so an invite later
   * starts with a new one. Strongly consistent, like isMember.
   *
   * With a connection id, also that connection's reach, in the same call
   * (D139): null unless a reach is kept for it under the caller's member id.
   */
  sessionKey(ctx: CallContext, connection?: string): Promise<SessionKey | null>;

  /** Replaces a member's session key ("sign out everywhere"). Returns whether they are a member. */
  renewSessionKey(ctx: CallContext, member: MemberId): Promise<boolean>;

  /**
   * Keeps a connection's reach under a member (D139), replacing any kept,
   * and prunes reaches not written for CONNECTION_REACH_DAYS. With ifAbsent,
   * writes only when none is kept for the connection yet. Returns whether it
   * wrote. Core checks the reach against the member's roles first: this only
   * stores it.
   */
  setConnectionReach(ctx: CallContext, connection: string, member: MemberId, reach: Reach, options?: { ifAbsent?: boolean }): Promise<boolean>;

  /** The reaches kept for a member's connections, in no order. */
  connectionReaches(ctx: CallContext, member: MemberId): Promise<ConnectionReach[]>;

  /** Forgets one connection's reach (it was disconnected). Returns whether one was kept. */
  dropConnectionReach(ctx: CallContext, connection: string): Promise<boolean>;

  /**
   * Forgets every reach kept for a member's connections (sign out
   * everywhere). Removing someone from the install does this too. Returns how
   * many there were.
   */
  dropMemberConnections(ctx: CallContext, member: MemberId): Promise<number>;
}

const INSTALL_ROLES: readonly string[] = ["member", "admin"];
const BUNDLE_ROLES: readonly string[] = ["viewer", "contributor", "admin"];

/** Whether a role is valid in a scope. Shared so every adapter agrees. */
export function roleFits(scope: Scope, role: string): role is Role {
  return scope === "install" ? INSTALL_ROLES.includes(role) : BUNDLE_ROLES.includes(role);
}

/** Lower-cased, trimmed email, or null if it is not one. Shared so every adapter agrees. */
export function normaliseEmail(email: string): string | null {
  const e = email.trim().toLowerCase();
  return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(e) ? e : null;
}
