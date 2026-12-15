/**
 * The one authorisation function (spec 11.2). Every bundle operation in core
 * goes through it; surfaces and adapters decide nothing (D25).
 *
 * Roles (spec 5): viewer reads; contributor also saves and undoes; admin also
 * manages members and the bundle. Bundle content is reached through a bundle
 * role only: being an install admin gives no access to anyone's bundle (D31).
 * An agent acting for a person gets the overlap of the two (rule 11.2).
 * A connection's reach caps the role for actions that change something; an
 * action that changes nothing needs only read reach (D124).
 *
 * The skills bank (D132–D135): every install member reads it without a role
 * (D133); only the skills actions work there, and only there (D135), so no
 * generic read, save, undo or search reaches a skill or a draft.
 */
import { INSTALL, type BundleId, type BundleRole, type CallContext, type Principal, type Reach, type Role } from "@10x-wiki/interfaces";
import { READ_REACH_ACTIONS, ROLE_RANK as RANK, roleAllows, SKILLS_ACTIONS, type BundleAction } from "./actions";
import { Refused } from "./errors";
import { callContext, type SessionDeps } from "./session";
import { W } from "./marks";
import { letItHint, type ReachLinkDeps } from "./reach-links";

/** The actions and the roles that allow them are one table, in actions.ts. */
export type Action = BundleAction;

export interface Authorised {
  readonly ctx: CallContext;
  readonly role: BundleRole;
}

const asBundleRole = (r: Role | null): BundleRole | null => (r === "viewer" || r === "contributor" || r === "admin" ? r : null);

/**
 * A well-formed bundle id, "<backend>:<id>", of this install's backend when
 * core knows it. Never the install scope: an install admin's role there is
 * "admin", which must not read as a bundle role (security review AZ6).
 */
export function isBundleId(bundle: string, backend?: string): boolean {
  if (bundle === INSTALL) return false;
  const m = /^([a-z][a-z0-9-]*):./.exec(bundle);
  return m !== null && (backend === undefined || m[1] === backend);
}

/**
 * The most a connection's scope lets it do in a bundle (F3): null outside it,
 * a viewer where it may only read. Applied to every role core works out, so
 * a connection gets the overlap of the person's role and its scope (rule 11.2).
 */
export function withinReach(role: BundleRole | null, reach: Reach | undefined, bundle: BundleId): BundleRole | null {
  if (!role || !reach) return role;
  const writes = reach.write === "all" || reach.write.includes(bundle);
  if (writes) return role;
  const reads = reach.read === "all" || reach.read.includes(bundle);
  return reads ? "viewer" : null;
}

/** Whether this bundle is the install's skills bank (D132). Fails closed: a lookup that throws refuses. */
export async function isSkillsBank(deps: SessionDeps, ctx: CallContext, bundle: BundleId): Promise<boolean> {
  if (!deps.skillsBank) return false;
  const bank = await deps.skillsBank(ctx).catch(() => {
    throw new Refused("unavailable", "10x Wiki can't read its settings right now. Nothing was changed. Try again in a minute.");
  });
  return bank !== null && bank === bundle;
}

/**
 * A person's role: the one they hold, or viewer in the skills bank for any
 * install member who holds none there (D133).
 */
async function heldRole(deps: SessionDeps, ctx: CallContext, bundle: BundleId, skills: boolean): Promise<BundleRole | null> {
  const held = asBundleRole(await deps.permissions.roleFor(ctx, bundle));
  if (held || !skills) return held;
  return (await deps.permissions.isMember(ctx)) ? "viewer" : null;
}

/** The caller's role in a bundle, ignoring any connection scope. With onBehalfOf, the lower of the two. */
async function ownRole(deps: SessionDeps & { storage?: { readonly backend: string } }, ctx: CallContext, bundle: BundleId, onBehalfOf: Principal | null): Promise<BundleRole | null> {
  if (!isBundleId(bundle, deps.storage?.backend)) return null;
  const skills = await isSkillsBank(deps, ctx, bundle);
  const own = await heldRole(deps, ctx, bundle, skills);
  if (!own || !onBehalfOf || onBehalfOf.id === ctx.principal.id) return own;
  const theirs = await heldRole(deps, await callContext(deps, onBehalfOf), bundle, skills);
  if (!theirs) return null;
  return RANK[own] <= RANK[theirs] ? own : theirs;
}

/** The caller's effective role in a bundle, or null: their own (or the overlap with onBehalfOf), within their connection's scope. */
export async function bundleRole(deps: SessionDeps & { storage?: { readonly backend: string } }, ctx: CallContext, bundle: BundleId, onBehalfOf: Principal | null = null): Promise<BundleRole | null> {
  return (await bundleRoles(deps, ctx, bundle, onBehalfOf)).role;
}

/**
 * The caller's effective role, as bundleRole, and their own role before the
 * connection's scope (D129): `own` only where the scope lowers a role it
 * leaves readable, so a connection can say why it may only read. A bundle
 * outside the scope stays null, and says nothing.
 */
export async function bundleRoles(deps: SessionDeps & { storage?: { readonly backend: string } }, ctx: CallContext, bundle: BundleId, onBehalfOf: Principal | null = null): Promise<{ role: BundleRole | null; own?: BundleRole }> {
  const own = await ownRole(deps, ctx, bundle, onBehalfOf);
  const role = withinReach(withinReach(own, ctx.principal.reach, bundle), onBehalfOf?.reach, bundle);
  return role && own && RANK[role] < RANK[own] ? { role, own } : { role };
}

export async function authorise(deps: SessionDeps & ReachLinkDeps, caller: Principal, onBehalfOf: Principal | null, bundle: BundleId, action: Action): Promise<Authorised> {
  const ctx = await callContext(deps, caller);
  const own = await ownRole(deps, ctx, bundle, onBehalfOf);
  const role = withinReach(withinReach(own, caller.reach, bundle), onBehalfOf?.reach, bundle);
  // Same words whether the bundle exists or not, and, for a connection, whether
  // the person has a role there or not: a refusal must not reveal either.
  if (!role) throw new Refused("no_access", caller.reach || onBehalfOf?.reach ? `${OUTSIDE_REACH} ${letItHint(deps, caller, null)}` : `You don't have access to that ${W.one}, or it doesn't exist.`);
  // The skills bank takes only the skills actions, and they work nowhere else (D135).
  const skills = await isSkillsBank(deps, ctx, bundle);
  if (skills !== SKILLS_ACTIONS.includes(action)) throw new Refused("bad_format", skills ? SKILLS_BANK_ONLY : NOT_SKILLS_BANK);
  // An action that changes nothing needs only read reach, and the person's own role (D124). So does drafting a skill (D134).
  if (READ_REACH_ACTIONS.includes(action) ? !roleAllows(own, action) : !roleAllows(role, action)) {
    if (action === "searchSources") throw new Refused("no_access", `Searching this ${W.one}'s sources needs a contributor or admin role. Its pages can still be read.`);
    if (action === "draftSkills") throw new Refused("read_only", "Drafting a skill needs a contributor or admin role in the skills bank. Ask one of its admins.");
    if (action === "publishSkills") throw new Refused("read_only", "Only the skills bank's admins can do that.");
    // The Allow link for this connection and bundle (D145): a page where the person confirms, never a grant by itself.
    if (roleAllows(own, action)) throw new Refused("read_only", `This connection can read this ${W.one} but not change it. ${letItHint(deps, caller, bundle)}`);
    throw new Refused("read_only", action === "write" ? `You can read this ${W.one} but not change it. Ask its admin to make you a contributor.` : `Only the ${W.one}'s admins can do that.`);
  }
  return { ctx, role };
}

/** Every generic tool's answer in the skills bank (D135). It names the bank, which every member can see anyway. */
export const SKILLS_BANK_ONLY = `This is the company's skills bank, not ${W.aOne}. Use list_skills and get_skill for its skills.`;
const NOT_SKILLS_BANK = "Skills live in the skills bank only.";

const OUTSIDE_REACH = `You don't have access to that ${W.one}, or it doesn't exist, or this connection wasn't given it.`;
