/**
 * The one authorisation function (spec 11.2). Every bundle operation in core
 * goes through it; surfaces and adapters decide nothing (D25).
 *
 * Roles (spec 5): viewer reads; contributor also saves and undoes; admin also
 * manages members and the bundle. Bundle content is reached through a bundle
 * role only: being an install admin gives no access to anyone's bundle (D31).
 * An agent acting for a person gets the overlap of the two (rule 11.2).
 */
import type { BundleId, BundleRole, CallContext, Principal, Role } from "@10x-wiki/interfaces";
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

/** The caller's effective role in a bundle, or null. With onBehalfOf, the lower of the two. */
export async function bundleRole(deps: SessionDeps, ctx: CallContext, bundle: BundleId, onBehalfOf: Principal | null = null): Promise<BundleRole | null> {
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
