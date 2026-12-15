/**
 * AI app connections (FIX-PLAN F4; review ID1): which app addresses may
 * connect, and each person's view of their own connections.
 *
 * An app is known by where its access goes, the host of its redirect
 * address. Its name is whatever it registered, so it proves nothing. Only
 * hosts an install admin allowed may connect. The defaults are the AI apps
 * we support: Claude (claude.ai, claude.com) and ChatGPT (chatgpt.com).
 */
import { INSTALL, type CallContext, type MemberId, type Principal, type SessionInfo, type Settings } from "@10x-wiki/interfaces";
import { refusalFrom, Refused } from "./errors";
import { audited, requireInstallAdmin, type MembersDeps } from "./members";
import { callContext } from "./session";

export const APP_HOSTS_KEY = "app_hosts";
export const DEFAULT_APP_HOSTS: readonly string[] = ["claude.ai", "claude.com", "chatgpt.com"];
const MAX_HOSTS = 50;
const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const HOST = new RegExp(`^${LABEL}(?:\\.${LABEL})*$`);
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

type Deps = MembersDeps & { settings?: Settings };

/** Settings are read before anyone has signed in (the consent page), so with no one's context. */
const NOBODY: CallContext = { principal: { type: "person", id: "", email: "" }, credential: null };

/** The stored list, or the defaults when nothing was chosen or it can't be read. */
export function parseAppHosts(stored: string | undefined): string[] {
  if (!stored) return [...DEFAULT_APP_HOSTS];
  try {
    const v = JSON.parse(stored) as unknown;
    return Array.isArray(v) && v.every((h) => typeof h === "string" && validHost(h)) ? [...new Set(v as string[])] : [...DEFAULT_APP_HOSTS];
  } catch {
    return [...DEFAULT_APP_HOSTS];
  }
}

const validHost = (h: string) => h.length <= 253 && (HOST.test(h) || IPV4.test(h)) && !/^\d+$/.test(h);

/** A host from the admin form, tidied, or bad_format. Only a host: no scheme, path or port. */
export function checkAppHost(input: string): string {
  const host = input.trim().toLowerCase().replace(/\.$/, "");
  if (!validHost(host)) throw new Refused("bad_format", "Give a host name only, such as claude.ai: no https://, path or port.");
  return host;
}

/** The hosts AI apps may send access to. Defaults if settings can't be read: never more than an admin allowed. */
export async function appHosts(deps: Deps): Promise<string[]> {
  if (!deps.settings) return [...DEFAULT_APP_HOSTS];
  try {
    return parseAppHosts((await deps.settings.all(NOBODY))[APP_HOSTS_KEY]);
  } catch {
    return [...DEFAULT_APP_HOSTS];
  }
}

/** Whether an app whose access goes to this host may connect. Exact host only: a subdomain is another host. */
export async function appHostAllowed(deps: Deps, host: string): Promise<boolean> {
  return (await appHosts(deps)).includes(host.toLowerCase());
}

/** Install admins: allow or stop allowing a host. Audited, with the host as the subject. */
export async function setAppHost(deps: Deps, principal: Principal, input: string, allowed: boolean): Promise<string[]> {
  const ctx = await requireInstallAdmin(deps, principal);
  if (!deps.settings) throw new Refused("bad_format", "This install can't keep settings.");
  const host = checkAppHost(input);
  const current = await appHosts(deps);
  if (allowed === current.includes(host)) return current;
  const next = allowed ? [...current, host] : current.filter((h) => h !== host);
  if (next.length > MAX_HOSTS) throw new Refused("bad_format", `An install allows at most ${MAX_HOSTS} app addresses.`);
  await audited(deps, ctx, { action: allowed ? "app_host_added" : "app_host_removed", subject: host, scope: INSTALL, bundleName: null, personal: false, role: null }, () =>
    deps.settings!.set(ctx, APP_HOSTS_KEY, JSON.stringify(next)),
  );
  return next;
}

/** Whose sessions: the caller's own, or, for an install admin, any member's. */
async function whose(deps: Deps, principal: Principal, member: MemberId | null): Promise<{ id: MemberId; email: string }> {
  const ctx = await callContext(deps, principal);
  const own = await deps.permissions.sessionKey(ctx).catch(refusalFrom);
  if (!own) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  if (member === null || member === own.member) return { id: own.member, email: principal.email };
  const admin = await requireInstallAdmin(deps, principal);
  const found = (await deps.permissions.listMembers(admin, INSTALL).catch(refusalFrom)).find((m) => m.id === member);
  if (!found) throw new Refused("not_found", "That person isn't a member of this 10x Wiki.");
  return { id: found.id, email: found.email };
}

const owner = async (deps: Deps, principal: Principal, member: MemberId | null) => (await whose(deps, principal, member)).id;

/** A person's sessions, newest first (their own; an install admin may ask for anyone's). */
export async function connections(deps: Deps, principal: Principal, member: MemberId | null = null): Promise<SessionInfo[]> {
  const id = await owner(deps, principal, member);
  if (!deps.identity.listSessions) return [];
  const all = await deps.identity.listSessions(id).catch(refusalFrom);
  return [...all].sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0));
}

/** Ends one session (their own; an install admin may end anyone's). Returns whether it was there. */
export async function disconnect(deps: Deps, principal: Principal, session: string, member: MemberId | null = null): Promise<boolean> {
  const id = await owner(deps, principal, member);
  if (!deps.identity.endSession) throw new Refused("bad_format", "This install can't end one connection on its own. Sign out everywhere instead.");
  const ended = await deps.identity.endSession(id, session).catch(refusalFrom);
  // Its scope goes with it (D139), once it was theirs and has ended. Tidying only: a row left
  // behind belongs to a grant that no longer exists, and is pruned later.
  if (ended) await deps.permissions.dropConnectionReach(await callContext(deps, principal), session).catch(() => false);
  return ended;
}

/**
 * Ends every session the person holds, this one included: a new session key
 * first, so any session missed is refused anyway (F12), then each one.
 */
export async function signOutEverywhere(deps: Deps, principal: Principal, member: MemberId | null = null): Promise<number> {
  const { id, email } = await whose(deps, principal, member);
  const ctx = await callContext(deps, principal);
  await deps.permissions.renewSessionKey(ctx, id).catch(refusalFrom);
  const ended = await deps.identity.revoke({ type: "person", id, email }).catch(() => 0);
  // Their connections' scopes go too (D139). Tidying only: the new key already refuses every session.
  await deps.permissions.dropMemberConnections(ctx, id).catch(() => 0);
  return ended;
}
