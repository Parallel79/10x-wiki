/**
 * AI app connections (FIX-PLAN F4; review ID1): which app addresses may
 * connect, and each person's view of their own connections.
 *
 * An app is known by where its access goes, the host of its redirect
 * address. Its name is whatever it registered, so it proves nothing. Only
 * hosts an install admin allowed may connect. The defaults are the AI apps
 * we support: Claude (claude.ai, claude.com) and ChatGPT (chatgpt.com).
 */
import { INSTALL, type BundleId, type CallContext, type MemberId, type Principal, type Reach, type ReachChange, type ReachChangeItem, type SessionInfo, type Settings } from "@10x-wiki/interfaces";
import { refusalFrom, Refused } from "./errors";
import { audited, requireInstallAdmin, type MembersDeps } from "./members";
import { callContext } from "./session";
import { skillsBankChoice, type SkillsDeps } from "./skills";
import { listBundles } from "./wiki";

export const APP_HOSTS_KEY = "app_hosts";
export const DEFAULT_APP_HOSTS: readonly string[] = ["claude.ai", "claude.com", "chatgpt.com"];
const MAX_HOSTS = 50;
const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const HOST = new RegExp(`^${LABEL}(?:\\.${LABEL})*$`);
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

type Deps = MembersDeps & SkillsDeps & { settings?: Settings };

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

/**
 * A person's sessions, newest first (their own; an install admin may ask for
 * anyone's). A connection's reach is the one kept in the member registry
 * (D139); the copy kept with the grant shows only for a connection whose
 * reach hasn't moved there yet.
 */
export async function connections(deps: Deps, principal: Principal, member: MemberId | null = null): Promise<SessionInfo[]> {
  const id = await owner(deps, principal, member);
  if (!deps.identity.listSessions) return [];
  const all = await deps.identity.listSessions(id).catch(refusalFrom);
  const kept = await keptReaches(deps, principal, id);
  return [...all]
    .map((s) => (s.kind !== "web" && kept.has(s.id) ? { ...s, reach: kept.get(s.id)! } : s))
    .sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0));
}

/** A member's kept reaches by connection. Shown only, so a failure shows the grant's own copy instead. */
async function keptReaches(deps: Deps, principal: Principal, member: MemberId): Promise<Map<string, Reach>> {
  const ctx = await callContext(deps, principal);
  const rows = await deps.permissions.connectionReaches(ctx, member).catch(() => []);
  return new Map(rows.map((r) => [r.connection, r.reach]));
}

/** The same words for someone else's connection as for one that doesn't exist (D142). */
const NOT_YOURS = "That connection isn't one of yours, or it has ended.";

/** What a person asks a connection to reach. Changing never offers every bundle (D144). */
export interface ReachWanted {
  readonly read: "all" | readonly string[];
  readonly write: readonly string[];
}

export interface ReachSaved {
  /** What it may reach now: the request, kept within the person's role. */
  readonly reach: Reach;
  /**
   * "next_request" when the connection already reads its reach from the
   * registry. "renewal" for one connected before that: it moves, with the
   * reach saved here, when its access next renews, within the hour (D139).
   */
  readonly applies: "next_request" | "renewal";
  /** False when nothing changed: nothing was saved or recorded. */
  readonly changed: boolean;
}

/**
 * Changes what one of the caller's own connections (an AI app or an Obsidian
 * device) may reach (D139, D140). Never another person's, even for an
 * install admin (D142); never from a connection, only the web app (spec 8);
 * never beyond the person's role: a bundle they can't change is dropped from
 * write, one they can't read from read, and changing includes reading.
 * Audited as connection_reach, with what was added and removed (D143).
 */
/** One thing a connection may be given (F3): a bundle the person can read, or the skills bank, for reading only (D154). */
export interface ReachChoice {
  readonly id: BundleId;
  readonly name: string;
  readonly personal: boolean;
  /** The person's role lets them change it. Never the skills bank: an AI app only reads it (D134, D135). */
  readonly writable: boolean;
  /** The skills bank: listed last, under "It may read" only. */
  readonly skills?: true;
}

/**
 * What the person may give a connection, for the connect page and Change
 * (D140): their bundles, and the skills bank as a read-only choice (D154).
 * Always the person's own roles, never a connection's.
 */
export async function reachChoices(deps: Deps, principal: Principal): Promise<ReachChoice[]> {
  const person: Principal = { type: principal.type, id: principal.id, email: principal.email };
  const [bundles, bank] = await Promise.all([listBundles(deps, person), skillsBankChoice(deps, person)]);
  const choices: ReachChoice[] = bundles.map((b) => ({ id: b.id, name: b.name, personal: b.personal, writable: b.role !== "viewer" }));
  return bank ? [...choices, { ...bank, personal: false, writable: false, skills: true }] : choices;
}

export async function setConnectionReach(deps: Deps, principal: Principal, connection: string, wanted: ReachWanted): Promise<ReachSaved> {
  if (principal.reach !== undefined) throw new Refused("no_access", "Only the person can change what an app may reach, in the web app.");
  const ctx = await callContext(deps, principal);
  const own = await deps.permissions.sessionKey(ctx).catch(refusalFrom);
  if (!own) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  const sessions = deps.identity.listSessions ? await deps.identity.listSessions(own.member).catch(refusalFrom) : [];
  const session = sessions.find((s) => s.id === connection && s.kind !== "web");
  if (!session) throw new Refused("not_found", NOT_YOURS);

  const choices = await reachChoices(deps, principal);
  const names = new Map(choices.map((b) => [b.id, b.name]));
  const writable = new Set(choices.filter((b) => b.writable).map((b) => b.id));
  const write = [...new Set(wanted.write)].filter((id) => writable.has(id));
  const read: Reach["read"] = wanted.read === "all" ? "all" : [...new Set([...wanted.read.filter((id) => names.has(id)), ...write])];
  const next: Reach = { read, write };

  const kept = (await keptReaches(deps, principal, own.member)).get(connection);
  // Made before a reach was chosen when connecting (F3): it acts with the person's whole role and never moves.
  if (!kept && session.reach === null) throw new Refused("bad_format", "This connection was made before you could choose what it reaches. Disconnect it and connect again.");
  const applies = kept ? "next_request" : "renewal";
  const change = reachChange(kept ?? session.reach, next, names);
  const save = () => deps.permissions.setConnectionReach(ctx, connection, own.member, next).catch(refusalFrom);
  if (!change) {
    // Nothing to record. A connection not yet moved still gets its row, so what it reaches is kept from now on.
    if (!kept) await save();
    return { reach: next, applies, changed: false };
  }
  const subject = session.kind === "device" ? session.app : session.host;
  await audited(deps, ctx, { action: "connection_reach", subject, scope: INSTALL, bundleName: null, personal: false, role: null, reach: change }, save);
  return { reach: next, applies, changed: true };
}

/**
 * Lets one of the caller's own connections change one more bundle (D140):
 * the New memory bank box and the Allow page. Adds it to write, and to read
 * when read is a list. Refused, with the same words as for someone else's
 * connection, when the person can't change that bundle themselves.
 */
export async function allowBundle(deps: Deps, principal: Principal, connection: string, bundle: string): Promise<ReachSaved> {
  if (principal.reach !== undefined) throw new Refused("no_access", "Only the person can change what an app may reach, in the web app.");
  const session = (await connections(deps, principal)).find((s) => s.id === connection && s.kind !== "web");
  const mine = await listBundles(deps, { type: principal.type, id: principal.id, email: principal.email });
  const target = mine.find((b) => b.id === bundle);
  if (!session?.reach || !target || target.role === "viewer") throw new Refused("not_found", NOT_YOURS);
  const now = session.reach;
  // A reach kept as "every bundle" for changing already covers it.
  if (now.write === "all") return { reach: now, applies: "next_request", changed: false };
  return setConnectionReach(deps, principal, connection, {
    read: now.read === "all" ? "all" : [...now.read, bundle],
    write: [...now.write, bundle],
  });
}

/** What changed between two reaches, by bundle, or null if nothing did. An unknown "before" counts as nothing. */
function reachChange(before: Reach | null, after: Reach, names: ReadonlyMap<string, string>): ReachChange | null {
  const item = (id: string): ReachChangeItem => ({ id, name: names.get(id) ?? null });
  const diff = (was: Reach["read"] | undefined, now: Reach["read"]) => {
    const a = was ?? [];
    if (a === "all" && now === "all") return { added: [], removed: [] };
    if (a === "all") return { added: (now as readonly string[]).map(item), removed: ["all" as const] };
    if (now === "all") return { added: ["all" as const], removed: a.map(item) };
    return { added: now.filter((id) => !a.includes(id)).map(item), removed: a.filter((id) => !now.includes(id)).map(item) };
  };
  const change = { read: diff(before?.read, after.read), write: diff(before?.write, after.write) };
  const empty = (d: { added: unknown[]; removed: unknown[] }) => d.added.length === 0 && d.removed.length === 0;
  return empty(change.read) && empty(change.write) ? null : change;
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
