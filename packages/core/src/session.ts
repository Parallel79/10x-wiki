import type { BundleId, CallContext, Identity, MemberId, Permissions, Principal, Reach } from "@10x-wiki/interfaces";
import { Refused } from "./errors";

export { Refused, type RefusalCode } from "./errors";

export interface SessionDeps {
  identity: Identity;
  permissions: Permissions;
  /**
   * The install's skills bank, or null (D132). Read once per core, from
   * Settings, so knowing which bundle it is costs no storage call. Throws
   * (fails closed) when it can't be read.
   */
  skillsBank?: (ctx: CallContext) => Promise<BundleId | null>;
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
    throw notMember(principal);
  }
  return principal;
}

/** A session to store: who it belongs to in the member registry, and the record to keep with it. */
export interface StartedSession {
  /** The member's id in the registry: the session's owner, for listing and ending them (review ID8). */
  readonly member: MemberId;
  /** What the host keeps with the session and hands back on every request. Core reads it; nothing else should. */
  readonly record: Record<string, unknown>;
}

/**
 * Sign-in, last step: admits the person and returns the record to keep with
 * their new session. The record carries the member's current session key
 * (FIX-PLAN F12), so a session made before the key was replaced, or forged
 * without the key, is refused.
 */
export async function startSession(deps: SessionDeps, principal: Principal, reach?: Reach): Promise<StartedSession> {
  await admit(deps, principal);
  const session = await deps.permissions.sessionKey(await callContext(deps, principal));
  if (!session) throw notMember(principal);
  const record: Record<string, unknown> = { type: principal.type, id: principal.id, email: principal.email, session: session.key };
  // A connection's scope (F3). The web app's sessions have none: they act with the person's whole role.
  if (reach) record.reach = { read: reach.read === "all" ? "all" : [...reach.read], write: reach.write === "all" ? "all" : [...reach.write] };
  return { member: session.member, record };
}

const MAX_REACH = 1000;
const ids = (v: unknown): "all" | string[] | null =>
  v === "all" ? "all" : Array.isArray(v) && v.length <= MAX_REACH && v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 200) ? [...(v as string[])] : null;

const NOTHING: Reach = { read: [], write: [] };

/** A scope as kept, checked. One that isn't readable reaches nothing, never everything. */
function checkedReach(r: unknown): Reach {
  const read = r && typeof r === "object" ? ids((r as { read?: unknown }).read) : null;
  const write = r && typeof r === "object" ? ids((r as { write?: unknown }).write) : null;
  return read && write ? { read, write } : NOTHING;
}

/** A session's scope kept in its own record (F3), or undefined if it has none. */
function reachOf(record: unknown): Reach | undefined {
  const r = (record as { reach?: unknown }).reach;
  return r === undefined ? undefined : checkedReach(r);
}

/** A connection id as the OAuth library makes them (16 of A-Z a-z 0-9 - _), with room to spare. */
const CONNECTION = /^[\w-]{1,128}$/;

/**
 * Where a session's scope is kept: undefined for none (the web app), a
 * connection id when it is kept in the member registry (D139), or the scope
 * in its own record. A `connection` that isn't a valid id reaches nothing.
 */
function scopeOf(record: unknown): { connection: string } | { reach: Reach } | undefined {
  const connection = (record as { connection?: unknown }).connection;
  if (connection !== undefined) return typeof connection === "string" && CONNECTION.test(connection) ? { connection } : { reach: NOTHING };
  const reach = reachOf(record);
  return reach ? { reach } : undefined;
}

const notMember = (principal: Principal) => new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki. Ask an admin to invite you.`);

/** Compares two keys in time that doesn't depend on where they differ. */
function sameKey(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/**
 * Rebuilds the principal from a session and re-checks membership and the
 * session key (F12). Does not end sessions: use it where the caller tears
 * the session down itself (token refresh).
 */
export async function resume(deps: SessionDeps, sessionRecord: unknown): Promise<Principal> {
  const principal = deps.identity.principal(sessionRecord);
  if (!principal) throw new Refused("not_signed_in", "Sign in again.");
  const scope = scopeOf(sessionRecord);
  const connection = scope && "connection" in scope ? scope.connection : undefined;
  // A connection's scope kept in the registry comes back in the same call as the key (D139).
  const session = await deps.permissions.sessionKey(await callContext(deps, principal), connection);
  if (!session) throw notMember(principal);
  const key = (sessionRecord as { session?: unknown }).session;
  // A session from before session keys, one made before "sign out everywhere", or a forged one.
  if (typeof key !== "string" || !sameKey(key, session.key)) throw new Refused("not_signed_in", "This sign-in has ended. Sign in again.");
  // The principal and the connection's scope: the key stays in the session record.
  // No scope kept for the connection reaches nothing, never everything (D139).
  const base = { type: principal.type, id: principal.id, email: principal.email };
  if (connection !== undefined) return { ...base, reach: checkedReach(session.reach ?? NOTHING), connection };
  return scope && "reach" in scope ? { ...base, reach: scope.reach } : base;
}

/**
 * Moves a connection's scope out of its session record into the member
 * registry (D139), so the person can change it without connecting again.
 * The host calls it when it learns the connection's id: at the code exchange
 * for a new connection, and at the next renewal for one made before. Writes
 * only if nothing is kept for the connection yet, so a scope the person has
 * already changed stays. Returns the record to keep from now on, or null when
 * there is nothing to move: a web session, or one already moved.
 */
export async function moveConnection(deps: SessionDeps, sessionRecord: unknown, connection: string): Promise<Record<string, unknown> | null> {
  const record = sessionRecord as Record<string, unknown> | null;
  if (!record || typeof record !== "object" || record.connection !== undefined) return null;
  const reach = reachOf(record);
  if (!reach) return null;
  if (!CONNECTION.test(connection)) throw new Refused("bad_format", "That isn't a connection id.");
  const principal = deps.identity.principal(record);
  if (!principal) throw new Refused("not_signed_in", "Sign in again.");
  const ctx = await callContext(deps, principal);
  const session = await deps.permissions.sessionKey(ctx);
  if (!session) throw notMember(principal);
  await deps.permissions.setConnectionReach(ctx, connection, session.member, reach, { ifAbsent: true });
  const { reach: _moved, ...rest } = record;
  return { ...rest, connection };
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
