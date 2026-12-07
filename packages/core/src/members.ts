/**
 * Member administration (spec 5, 7; S6 decisions 6 to 10). In the web app
 * only, never MCP (spec 8: an AI must not be talked into granting access).
 *
 * Who may do what:
 * - Install admins invite people new to the install, set install roles,
 *   remove people from the install, see every bundle's name and members
 *   (never its content, D31), create bundles, and read the audit log.
 * - A shared bundle's admins give roles to people who are already install
 *   members, change roles and remove people. Install admins may do the same
 *   in any bundle.
 * - A personal bundle's members are managed by install admins only; its
 *   owner can't share it, and always keeps Admin on it (D37).
 * - An install always keeps an install admin, and a bundle a bundle admin.
 *
 * Every change is written to the audit log before it is made, so nothing
 * goes unrecorded; a change that then fails is noted there (decision 9). A
 * shared bundle's membership changes also go into its history (decision 8).
 */
import {
  INSTALL,
  normaliseEmail,
  roleFits,
  type Audit,
  type AuditPage,
  type BundleId,
  type BundleInfo,
  type BundleRole,
  type CallContext,
  type InstallRole,
  type Member,
  type MemberId,
  type NewAuditEntry,
  type Principal,
  type Settings,
} from "@10x-wiki/interfaces";
import { checkTerms, DEFAULT_TERMS, TERMS_KEY, type Terms } from "./terms";
import { isInstallAdmin, managesMembers } from "./actions";
import { bundleRole } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import { callContext } from "./session";
import { PERSONAL, recordMembership, type Acting, type WikiDeps } from "./wiki";
import { W } from "./marks";

export interface MembersDeps extends WikiDeps {
  audit: Audit;
}

const ROLE_NAME: Record<string, string> = { viewer: "Viewer", contributor: "Contributor", admin: "Admin", member: "Member" };
const now = (deps: MembersDeps) => (deps.now ?? (() => new Date()))();
const NO_ACCESS = `You don't have access to that ${W.one}, or it doesn't exist.`;

/** The caller's install role, or null if they are not a member. */
export async function installRole(deps: MembersDeps, principal: Principal): Promise<InstallRole | null> {
  const role = await deps.permissions.roleFor(await callContext(deps, principal), INSTALL);
  return role === "admin" || role === "member" ? role : null;
}

export async function requireInstallAdmin(deps: MembersDeps, principal: Principal): Promise<CallContext> {
  const ctx = await callContext(deps, principal);
  const role = await deps.permissions.roleFor(ctx, INSTALL);
  if (role === null) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  if (!isInstallAdmin(role === "admin" ? "admin" : "member")) throw new Refused("read_only", "Only an install admin can do that.");
  return ctx;
}

export function requireManagesMembers(deps: MembersDeps) {
  if (!deps.permissions.capabilities.managesMembers) throw new Refused("bad_format", "Members of this install are managed in the storage service itself, not here.");
}

async function bundleInfo(deps: MembersDeps, ctx: CallContext, bundle: BundleId): Promise<BundleInfo | null> {
  return (await deps.storage.listBundles(ctx).catch(refusalFrom)).find((b) => b.id === bundle) ?? null;
}

interface MemberAccess {
  readonly ctx: CallContext;
  readonly bundle: BundleInfo;
  readonly installAdmin: boolean;
}

/**
 * May the caller manage this bundle's members? Someone with no role in it
 * gets the same refusal whether or not it exists (A4), as for reading.
 */
async function authoriseMembers(deps: MembersDeps, principal: Principal, bundle: BundleId): Promise<MemberAccess> {
  const ctx = await callContext(deps, principal);
  const install = await deps.permissions.roleFor(ctx, INSTALL);
  if (install === null) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  const installAdmin = install === "admin";
  const role = await bundleRole(deps, ctx, bundle);
  const info = installAdmin || role ? await bundleInfo(deps, ctx, bundle) : null;
  if (!info) throw new Refused("no_access", NO_ACCESS);
  if (!managesMembers(role, installAdmin ? "admin" : "member", info.personal)) {
    if (!role) throw new Refused("no_access", NO_ACCESS);
    throw new Refused("read_only", info.personal ? `Only an install admin can give someone access to a personal ${W.one}.` : `Only the ${W.one}'s admins can manage its members.`);
  }
  return { ctx, bundle: info, installAdmin };
}

/** Writes the audit entry, makes the change, and notes it in the log if the change failed. */
export async function audited<T>(deps: MembersDeps, ctx: CallContext, entry: Omit<NewAuditEntry, "time" | "failedOf">, change: () => Promise<T>): Promise<T> {
  const recorded = await deps.audit.record(ctx, { ...entry, time: now(deps).toISOString(), failedOf: null }).catch(() => {
    throw new Refused("unavailable", "The audit log isn't answering, so nothing was changed. Try again in a minute.");
  });
  try {
    return await change();
  } catch (error) {
    await deps.audit.record(ctx, { ...entry, time: now(deps).toISOString(), failedOf: recorded.id }).catch(() => undefined);
    if (error instanceof Refused) throw error;
    return refusalFrom(error);
  }
}

export interface MembershipResult {
  readonly member: Member;
  /** False when a shared bundle's history could not be updated; the audit log still has it. */
  readonly historyWritten: boolean;
}

/** Adds the history line for a shared bundle; reports whether it was written. */
async function historyLine(deps: MembersDeps, ctx: CallContext, bundle: BundleInfo, text: string): Promise<boolean> {
  if (bundle.personal) return true; // D37: grants on a personal bundle are in the audit log only
  try {
    await recordMembership(deps, ctx, bundle.id, text, { trigger: "web" });
    return true;
  } catch {
    return false;
  }
}

const owns = (bundle: BundleInfo, email: string) => bundle.personal && bundle.owner.toLowerCase() === email;

// ── A bundle's members ────────────────────────────────────────────────────

export interface BundleMembers {
  readonly bundle: BundleInfo;
  readonly members: readonly Member[];
}

export async function bundleMembers(deps: MembersDeps, principal: Principal, bundle: BundleId): Promise<BundleMembers> {
  const { ctx, bundle: info } = await authoriseMembers(deps, principal, bundle);
  const members = await deps.permissions.listMembers(ctx, bundle).catch(refusalFrom);
  return { bundle: personalText(info), members };
}

/**
 * Gives an existing install member a role on a bundle, or changes it. Only
 * install admins bring in someone new (invite).
 */
export async function setBundleRole(deps: MembersDeps, principal: Principal, bundle: BundleId, email: string, role: BundleRole): Promise<MembershipResult> {
  const access = await authoriseMembers(deps, principal, bundle);
  requireManagesMembers(deps);
  const who = normaliseEmail(email);
  if (!who) throw new Refused("bad_format", "That isn't an email address.");
  if (!roleFits(bundle, role)) throw new Refused("bad_format", "Choose Viewer, Contributor or Admin.");
  const install = await deps.permissions.listMembers(access.ctx, INSTALL).catch(refusalFrom);
  if (!install.some((m) => m.email === who)) {
    throw new Refused("bad_format", `${who} isn't a member of this 10x Wiki yet. Only an install admin can invite someone new.`);
  }
  const members = await deps.permissions.listMembers(access.ctx, bundle).catch(refusalFrom);
  const existing = members.find((m) => m.email === who);
  if (existing?.role === role) return { member: existing, historyWritten: true };
  if (owns(access.bundle, who) && role !== "admin") throw new Refused("bad_format", `The owner of a personal ${W.one} always keeps Admin on it.`);
  if (existing?.role === "admin" && role !== "admin" && members.filter((m) => m.role === "admin").length === 1) {
    throw new Refused("bad_format", `${W.AOne} needs at least one admin. Make someone else an admin first.`);
  }
  const member = await audited(deps, access.ctx, { action: "bundle_role", subject: who, scope: bundle, bundleName: access.bundle.name, personal: access.bundle.personal, role }, () =>
    deps.permissions.setRole(access.ctx, bundle, who, role),
  );
  const historyWritten = await historyLine(deps, access.ctx, access.bundle, `${who} is now ${ROLE_NAME[role]}`);
  return { member, historyWritten };
}

export async function removeFromBundle(deps: MembersDeps, principal: Principal, bundle: BundleId, member: MemberId): Promise<{ email: string; historyWritten: boolean }> {
  const access = await authoriseMembers(deps, principal, bundle);
  requireManagesMembers(deps);
  const members = await deps.permissions.listMembers(access.ctx, bundle).catch(refusalFrom);
  const target = members.find((m) => m.id === member);
  if (!target) throw new Refused("not_found", `That person isn't a member of this ${W.one}.`);
  if (owns(access.bundle, target.email)) throw new Refused("bad_format", `The owner can't be removed from their personal ${W.one}.`);
  if (target.role === "admin" && members.filter((m) => m.role === "admin").length === 1) {
    throw new Refused("bad_format", `${W.AOne} needs at least one admin. Make someone else an admin first.`);
  }
  await audited(deps, access.ctx, { action: "removed_from_bundle", subject: target.email, scope: bundle, bundleName: access.bundle.name, personal: access.bundle.personal, role: null }, () =>
    deps.permissions.removeMember(access.ctx, bundle, member),
  );
  const historyWritten = await historyLine(deps, access.ctx, access.bundle, `${target.email} was removed`);
  return { email: target.email, historyWritten };
}

// ── The install (install admins) ──────────────────────────────────────────

export interface InstallMember extends Member {
  /** How many bundles they have a role in. */
  readonly bundles: number;
}

export async function installMembers(deps: MembersDeps, principal: Principal): Promise<InstallMember[]> {
  const ctx = await requireInstallAdmin(deps, principal);
  const [members, bundles] = await Promise.all([deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom), deps.storage.listBundles(ctx).catch(refusalFrom)]);
  const counts = new Map<string, number>();
  for (const b of bundles) for (const m of await deps.permissions.listMembers(ctx, b.id).catch(refusalFrom)) counts.set(m.email, (counts.get(m.email) ?? 0) + 1);
  return members.map((m) => ({ ...m, bundles: counts.get(m.email) ?? 0 }));
}

export interface InviteInput {
  readonly email: string;
  readonly installRole: InstallRole;
  /** Optionally, a first bundle and role there. */
  readonly bundle?: BundleId | null;
  readonly bundleRole?: BundleRole | null;
}

/** Install admins only: adds someone new to the install (decision 6). */
export async function invite(deps: MembersDeps, principal: Principal, input: InviteInput): Promise<{ member: Member; historyWritten: boolean }> {
  const ctx = await requireInstallAdmin(deps, principal);
  requireManagesMembers(deps);
  const who = normaliseEmail(input.email);
  if (!who) throw new Refused("bad_format", "That isn't an email address.");
  if (!roleFits(INSTALL, input.installRole)) throw new Refused("bad_format", "Choose Member or Admin.");
  if (input.bundle && (!input.bundleRole || !roleFits(input.bundle, input.bundleRole))) throw new Refused("bad_format", `Choose a role for the ${W.one}.`);
  const first = input.bundle ? await bundleInfo(deps, ctx, input.bundle) : null;
  if (input.bundle && !first) throw new Refused("not_found", `There's no such ${W.one}.`);
  if ((await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).some((m) => m.email === who)) {
    throw new Refused("bad_format", `${who} is already a member. Change their role in the list below, or add them to ${W.aOne} from its Members tab.`);
  }
  let member = await audited(deps, ctx, { action: "invited", subject: who, scope: INSTALL, bundleName: null, personal: false, role: input.installRole }, () =>
    deps.permissions.setRole(ctx, INSTALL, who, input.installRole),
  );
  let historyWritten = true;
  if (first && input.bundleRole) {
    ({ member, historyWritten } = await setBundleRole(deps, principal, first.id, who, input.bundleRole));
  }
  return { member, historyWritten };
}

async function installAdminsLeft(deps: MembersDeps, ctx: CallContext, losing: MemberId): Promise<number> {
  return (await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).filter((m) => m.role === "admin" && m.id !== losing).length;
}

export async function setInstallRole(deps: MembersDeps, principal: Principal, member: MemberId, role: InstallRole): Promise<Member> {
  const ctx = await requireInstallAdmin(deps, principal);
  requireManagesMembers(deps);
  if (!roleFits(INSTALL, role)) throw new Refused("bad_format", "Choose Member or Admin.");
  const target = (await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).find((m) => m.id === member);
  if (!target) throw new Refused("not_found", "That person isn't a member of this 10x Wiki.");
  if (target.role === role) return target;
  if (role !== "admin" && (await installAdminsLeft(deps, ctx, member)) === 0) throw new Refused("bad_format", "This 10x Wiki needs at least one install admin. Make someone else an admin first.");
  return audited(deps, ctx, { action: "install_role", subject: target.email, scope: INSTALL, bundleName: null, personal: false, role }, () => deps.permissions.setRole(ctx, INSTALL, target.email, role));
}

/**
 * Removes someone from the install and every bundle, and ends every session
 * they hold. Sessions are ended first, while the registry still knows the
 * member they're kept under. Removal then forgets the member's session key,
 * so any session that was missed is refused on its next use, and an invite
 * later doesn't bring it back (F12). Their personal bundle stays: it belongs
 * to the company (D37). Without their role it is no longer theirs, and is
 * never handed to the next holder of the email (ensurePersonal, D-C).
 */
export async function removeFromInstall(deps: MembersDeps, principal: Principal, member: MemberId): Promise<{ email: string; sessionsEnded: number | null }> {
  const ctx = await requireInstallAdmin(deps, principal);
  requireManagesMembers(deps);
  const target = (await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).find((m) => m.id === member);
  if (!target) throw new Refused("not_found", "That person isn't a member of this 10x Wiki.");
  if (target.email === principal.email.toLowerCase()) throw new Refused("bad_format", "You can't remove yourself. Ask another install admin.");
  if (target.role === "admin" && (await installAdminsLeft(deps, ctx, member)) === 0) throw new Refused("bad_format", "This 10x Wiki needs at least one install admin. Make someone else an admin first.");
  // Under the identity providers we support, a person's id is their email.
  const sessionsEnded = await deps.identity.revoke({ type: "person", id: target.email, email: target.email }).catch(() => null);
  await audited(deps, ctx, { action: "removed_from_install", subject: target.email, scope: INSTALL, bundleName: null, personal: false, role: null }, () => deps.permissions.removeMember(ctx, INSTALL, member));
  return { email: target.email, sessionsEnded };
}

// ── Bundles (install admins) ──────────────────────────────────────────────

export interface BundleOverview {
  readonly bundle: BundleInfo;
  readonly members: number;
  readonly admins: readonly string[];
  /** A personal bundle whose owner no longer holds it: they left (D-C). Their notes stay. */
  readonly former: boolean;
}

/** Every bundle by name and members, personal ones included. Never content (D31). */
export async function allBundles(deps: MembersDeps, principal: Principal): Promise<BundleOverview[]> {
  const ctx = await requireInstallAdmin(deps, principal);
  const bundles = await deps.storage.listBundles(ctx).catch(refusalFrom);
  const out: BundleOverview[] = [];
  for (const b of bundles) {
    const members = await deps.permissions.listMembers(ctx, b.id).catch(refusalFrom);
    const former = b.personal && !members.some((m) => m.email === b.owner.toLowerCase());
    out.push({ bundle: personalText(b), members: members.length, admins: members.filter((m) => m.role === "admin").map((m) => m.email), former });
  }
  return out.sort((a, b) => Number(a.bundle.personal) - Number(b.bundle.personal) || a.bundle.name.localeCompare(b.bundle.name));
}

export interface NewBundleInput {
  readonly name: string;
  readonly description: string;
  readonly audience: string;
  /** Email of its first admin: an install member. */
  readonly firstAdmin: string;
}

/** Install admins only (decision 10). Names are unique, ignoring case. */
export async function createBundle(deps: MembersDeps, principal: Principal, input: NewBundleInput): Promise<{ bundle: BundleInfo; historyWritten: boolean }> {
  const ctx = await requireInstallAdmin(deps, principal);
  requireManagesMembers(deps);
  if (!deps.storage.capabilities.createsBundles) throw new Refused("bad_format", `This storage can't create ${W.many} from here.`);
  const name = input.name.replace(/\s+/g, " ").trim();
  const description = input.description.replace(/\s+/g, " ").trim();
  const audience = input.audience.replace(/\s+/g, " ").trim();
  const admin = normaliseEmail(input.firstAdmin);
  const problems: string[] = [];
  if (!name || name.length > 80) problems.push(`Give the ${W.one} a name of up to 80 characters.`);
  if (!description || description.length > 200) problems.push("Say what goes in it, in up to 200 characters.");
  if (!audience || audience.length > 100) problems.push("Say who it's for, in up to 100 characters.");
  if (!admin) problems.push("Give its first admin's email.");
  if (problems.length) throw new Refused("bad_format", `Nothing was created. Fix these:\n- ${problems.join("\n- ")}`);
  const existing = await deps.storage.listBundles(ctx).catch(refusalFrom);
  if (existing.some((b) => b.name.toLowerCase() === name.toLowerCase())) throw new Refused("bad_format", `There's already ${W.aOne} called ${name}. Choose another name.`);
  if (!(await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).some((m) => m.email === admin)) {
    throw new Refused("bad_format", `${admin} isn't a member of this 10x Wiki yet. Invite them first, from People.`);
  }
  const bundle = await audited(deps, ctx, { action: "bundle_created", subject: admin, scope: INSTALL, bundleName: name, personal: false, role: null }, () =>
    deps.storage.createBundle(ctx, { name, description, audience }),
  );
  const { historyWritten } = await setBundleRole(deps, principal, bundle.id, admin!, "admin");
  return { bundle, historyWritten };
}

/** Chooses what this install calls a bundle, or null for the default (D75). Install admins only. */
export async function setTerms(deps: MembersDeps & { settings?: Settings }, principal: Principal, input: { one: string; many: string } | null): Promise<Terms> {
  const ctx = await requireInstallAdmin(deps, principal);
  if (!deps.settings) throw new Refused("bad_format", "This install can't keep settings.");
  const chosen = input ? checkTerms(input) : null;
  await audited(deps, ctx, { action: "setting_changed", subject: null, scope: INSTALL, bundleName: null, personal: false, role: null }, () =>
    deps.settings!.set(ctx, TERMS_KEY, chosen ? JSON.stringify(chosen) : null),
  );
  return chosen ?? DEFAULT_TERMS;
}

/** The install's audit log, newest first (install admins). */
export async function auditLog(deps: MembersDeps, principal: Principal, query: { limit?: number; cursor?: string; actions?: readonly import("@10x-wiki/interfaces").AuditAction[] } = {}): Promise<AuditPage> {
  const ctx = await requireInstallAdmin(deps, principal);
  return deps.audit.list(ctx, query).catch(refusalFrom);
}

/** A personal bundle says the same about itself everywhere (D37). */
function personalText(b: BundleInfo): BundleInfo {
  return b.personal ? { ...b, description: PERSONAL.description, audience: PERSONAL.audience } : b;
}
