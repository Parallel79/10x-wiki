/**
 * The one authorisation function (spec 11.2). Every bundle operation in core
 * goes through it; surfaces and adapters decide nothing (D25).
 *
 * Roles (spec 5): viewer reads; contributor also saves and undoes; admin also
 * manages members and the bundle. Bundle content is reached through a bundle
 * role only: being an install admin gives no access to anyone's bundle (D31).
 * An agent acting for a person gets the overlap of the two (rule 11.2).
 */
import { INSTALL, type BundleId, type BundleRole, type CallContext, type Principal, type Role } from "@10x-wiki/interfaces";
import { ROLE_RANK as RANK, roleAllows, type BundleAction } from "./actions";
import { Refused } from "./errors";
import { callContext, type SessionDeps } from "./session";
import { W } from "./marks";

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

/** The caller's effective role in a bundle, or null. With onBehalfOf, the lower of the two. */
export async function bundleRole(deps: SessionDeps & { storage?: { readonly backend: string } }, ctx: CallContext, bundle: BundleId, onBehalfOf: Principal | null = null): Promise<BundleRole | null> {
  if (!isBundleId(bundle, deps.storage?.backend)) return null;
  const own = asBundleRole(await deps.permissions.roleFor(ctx, bundle));
  if (!own || !onBehalfOf || onBehalfOf.id === ctx.principal.id) return own;
  const theirs = asBundleRole(await deps.permissions.roleFor(await callContext(deps, onBehalfOf), bundle));
  if (!theirs) return null;
  return RANK[own] <= RANK[theirs] ? own : theirs;
}

export async function authorise(deps: SessionDeps, caller: Principal, onBehalfOf: Principal | null, bundle: BundleId, action: Action): Promise<Authorised> {
  const ctx = await callContext(deps, caller);
  const role = await bundleRole(deps, ctx, bundle, onBehalfOf);
  // Same words whether the bundle exists or not: a refusal must not reveal it.
  if (!role) throw new Refused("no_access", `You don't have access to that ${W.one}, or it doesn't exist.`);
  if (!roleAllows(role, action)) {
    throw new Refused("read_only", action === "write" ? `You can read this ${W.one} but not change it. Ask its admin to make you a contributor.` : `Only the ${W.one}'s admins can do that.`);
  }
  return { ctx, role };
}
