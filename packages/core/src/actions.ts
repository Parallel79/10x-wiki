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

/**
 * Actions inside one bundle, needing a role there. searchSources searches the
 * text of raw/ sources, which are unreviewed: contributors and admins (D124).
 *
 * The skills bank has its own three, and refuses the others (D134, D135):
 * readSkills reads published skills (every install member, D133); draftSkills
 * saves or discards a draft; publishSkills approves, sends back, rolls back
 * and retires, in the web app only.
 */
export type BundleAction = "read" | "searchSources" | "write" | "administer" | "readSkills" | "draftSkills" | "publishSkills";

export const ROLE_ACTIONS: Readonly<Record<BundleRole, readonly BundleAction[]>> = {
  viewer: ["read", "readSkills"],
  contributor: ["read", "searchSources", "write", "readSkills", "draftSkills"],
  admin: ["read", "searchSources", "write", "administer", "readSkills", "draftSkills", "publishSkills"],
};

/** The actions that work in the skills bank, and only there (D135). */
export const SKILLS_ACTIONS: readonly BundleAction[] = ["readSkills", "draftSkills", "publishSkills"];

/**
 * Actions that change nothing. A connection's reach (F3) caps what an app may
 * change, so for these it only has to include the bundle for reading; the
 * role they need is the person's own (D124). Without this, a connection that
 * may only read a team bundle would act as a viewer there.
 */
export const READ_ONLY_ACTIONS: readonly BundleAction[] = ["read", "searchSources", "readSkills"];

/**
 * Actions checked like those, on the person's own role and the connection's
 * read reach. Drafting a skill changes storage, but steers no one until an
 * admin approves it in the web app, so it needs no write reach (D134).
 */
export const READ_REACH_ACTIONS: readonly BundleAction[] = [...READ_ONLY_ACTIONS, "draftSkills"];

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

/** What a person may do in the skills bank, for the web app's buttons (6.7): the same table authorise checks. */
export interface SkillsActions {
  /** Read published skills: every install member (D133). */
  readonly read: boolean;
  /** See drafts, write and discard their own, see the bank's history. */
  readonly draft: boolean;
  /** Approve, send back, roll back and retire; see usage and the health check. */
  readonly publish: boolean;
}

export function skillsActions(role: BundleRole | null, member: boolean): SkillsActions {
  return { read: member, draft: roleAllows(role, "draftSkills"), publish: roleAllows(role, "publishSkills") };
}

/** Install-level actions: invite people, install roles, all bundles, create bundle, the audit log. */
export const isInstallAdmin = (installRole: InstallRole | null): boolean => installRole === "admin";
