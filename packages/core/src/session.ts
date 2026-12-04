import type { CallContext, Identity, Permissions, Principal } from "@10x-wiki/interfaces";

export type RefusalCode = "not_signed_in" | "not_a_member";

/** A refusal core makes on purpose. Its message is safe to show the person. */
export class Refused extends Error {
  constructor(
    readonly code: RefusalCode,
    message: string,
  ) {
    super(message);
    this.name = "Refused";
  }
}

export interface SessionDeps {
  identity: Identity;
  permissions: Permissions;
}

/** The caller's context for adapter calls: who, and the credential to act with (D26). */
export async function callContext({ identity }: SessionDeps, principal: Principal): Promise<CallContext> {
  return { principal, credential: await identity.storageCredential(principal) };
}

/**
 * Sign-in gate. The identity provider has proven an email; only members get
 * a session (spec 5: unknown email gets nothing).
 */
export async function admit(deps: SessionDeps, principal: Principal): Promise<Principal> {
  if (!(await deps.permissions.isMember(await callContext(deps, principal)))) {
    throw new Refused(
      "not_a_member",
      `${principal.email} is not a member of this 10x Wiki. Ask an admin to invite you.`,
    );
  }
  return principal;
}

/**
 * Rebuilds the principal from a session and re-checks membership. Does not
 * end sessions: use it where the caller tears the session down itself (token
 * refresh).
 */
export async function resume(deps: SessionDeps, sessionRecord: unknown): Promise<Principal> {
  const principal = deps.identity.principal(sessionRecord);
  if (!principal) throw new Refused("not_signed_in", "Sign in again.");
  return admit(deps, principal);
}

/**
 * Every request. As resume(), and a person who is no longer a member loses
 * every session at once, not when their tokens happen to expire.
 */
export async function authenticate(deps: SessionDeps, sessionRecord: unknown): Promise<Principal> {
  try {
    return await resume(deps, sessionRecord);
  } catch (error) {
    if (error instanceof Refused && error.code === "not_a_member") {
      const principal = deps.identity.principal(sessionRecord);
      if (principal) await deps.identity.revoke(principal);
    }
    throw error;
  }
}

export interface WhoAmI {
  email: string;
  type: Principal["type"];
}

export function whoami(principal: Principal): WhoAmI {
  return { email: principal.email, type: principal.type };
}
