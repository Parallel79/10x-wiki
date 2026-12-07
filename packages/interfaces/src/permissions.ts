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
import type { CallContext } from "./identity";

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
}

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
   */
  sessionKey(ctx: CallContext): Promise<SessionKey | null>;

  /** Replaces a member's session key ("sign out everywhere"). Returns whether they are a member. */
  renewSessionKey(ctx: CallContext, member: MemberId): Promise<boolean>;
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
