/**
 * What each role may do: one table (S6 decision 12). Core's checks use it,
 * and surfaces use the same table to decide which buttons to show, so a
 * button never appears for an action the server would refuse, and the other
 * way round. Showing a button is never the check: every request is
 * authorised on the server.
 *
 * Roles (spec 5): viewer reads; contributor also saves and undoes; admin
 * also manages the bundle. Install admins manage the install, its members
 * and its bundles, but reach no bundle's content without a role on it (D31).
 * A personal bundle's members are managed by install admins only: its owner
 * can't share it (S6 decision 7, D37).
 */
import type { BundleRole, InstallRole } from "@10x-wiki/interfaces";

/** Actions inside one bundle, needing a role there. */
export type BundleAction = "read" | "write" | "administer";

export const ROLE_ACTIONS: Readonly<Record<BundleRole, readonly BundleAction[]>> = {
  viewer: ["read"],
  contributor: ["read", "write"],
  admin: ["read", "write", "administer"],
};

/** For the overlap of an agent's role and the person's (rule 11.2): the lower wins. */
export const ROLE_RANK: Readonly<Record<BundleRole, number>> = { viewer: 1, contributor: 2, admin: 3 };

export const roleAllows = (role: BundleRole | null, action: BundleAction): boolean => role !== null && ROLE_ACTIONS[role].includes(action);

/** Who may manage a bundle's members: its admins for a shared bundle, and install admins for any bundle. */
export function managesMembers(role: BundleRole | null, installRole: InstallRole | null, personal: boolean): boolean {
  return installRole === "admin" || (!personal && role === "admin");
}

/** Everything a person may do in a bundle, for showing the right buttons. */
export interface BundleActions {
  /** Read pages, sources, history. */
  readonly read: boolean;
  /** Edit, create and delete pages; undo changes. */
  readonly write: boolean;
  /** Remove a filed source (D36). */
  readonly removeSource: boolean;
  /** Add existing members, change roles, remove people. */
  readonly members: boolean;
  /** Change the bundle's own settings: when its pages count as out of date (H-Q2). */
  readonly settings: boolean;
}

export function bundleActions(role: BundleRole | null, installRole: InstallRole | null, personal: boolean): BundleActions {
  return {
    read: roleAllows(role, "read"),
    write: roleAllows(role, "write"),
    removeSource: roleAllows(role, "administer"),
    members: managesMembers(role, installRole, personal),
    settings: roleAllows(role, "administer"),
  };
}

/** Install-level actions: invite people, install roles, all bundles, create bundle, the audit log. */
export const isInstallAdmin = (installRole: InstallRole | null): boolean => installRole === "admin";
