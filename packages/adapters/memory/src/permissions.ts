/** In-memory Permissions (spec 2.3 rule 7). */
import {
  AdapterError,
  CONNECTION_REACH_DAYS,
  INSTALL,
  normaliseEmail,
  roleFits,
  type BundleRole,
  type CallContext,
  type ConnectionReach,
  type InstallRole,
  type Member,
  type MemberId,
  type Permissions,
  type PermissionsCapabilities,
  type Reach,
  type Role,
  type Scope,
  type SessionKey,
} from "@10x-wiki/interfaces";

export class MemoryPermissions implements Permissions {
  readonly capabilities: PermissionsCapabilities;
  /** email -> install membership */
  private members = new Map<string, { id: MemberId; role: InstallRole; key?: string }>();
  /** bundle -> email -> role */
  private bundles = new Map<Scope, Map<string, BundleRole>>();
  /** connection -> its reach, under the member it belongs to (D139) */
  private reaches = new Map<string, { member: MemberId; reach: Reach; updated: number }>();
  private counter = 0;
  private readonly now: () => number;

  /** `now` lets tests move the clock, to see old reaches pruned. */
  constructor(options: { managesMembers?: boolean; now?: () => number } = {}) {
    this.capabilities = { managesMembers: options.managesMembers ?? true };
    this.now = options.now ?? Date.now;
  }

  async isMember(ctx: CallContext): Promise<boolean> {
    return this.members.has(normaliseEmail(ctx.principal.email) ?? "");
  }

  async roleFor(ctx: CallContext, scope: Scope): Promise<Role | null> {
    const email = normaliseEmail(ctx.principal.email) ?? "";
    if (scope === INSTALL) return this.members.get(email)?.role ?? null;
    if (!this.members.has(email)) return null;
    return this.bundles.get(scope)?.get(email) ?? null;
  }

  async setRole(_ctx: CallContext, scope: Scope, rawEmail: string, role: Role): Promise<Member> {
    if (!this.capabilities.managesMembers) throw new AdapterError("unsupported", "Members are managed in the storage backend.");
    const email = normaliseEmail(rawEmail);
    if (!email) throw new AdapterError("invalid", "Not an email address.");
    if (!roleFits(scope, role)) throw new AdapterError("invalid", `"${role}" is not a role here.`);

    let member = this.members.get(email);
    if (!member) {
      member = { id: `m${(++this.counter).toString(36)}`, role: "member" };
      this.members.set(email, member);
    }
    if (scope === INSTALL) member.role = role as InstallRole;
    else {
      const roles = this.bundles.get(scope) ?? new Map<string, BundleRole>();
      roles.set(email, role as BundleRole);
      this.bundles.set(scope, roles);
    }
    return { id: member.id, email, role };
  }

  async removeMember(_ctx: CallContext, scope: Scope, id: MemberId): Promise<boolean> {
    if (!this.capabilities.managesMembers) throw new AdapterError("unsupported", "Members are managed in the storage backend.");
    const email = [...this.members.entries()].find(([, m]) => m.id === id)?.[0];
    if (email === undefined) return false;
    if (scope !== INSTALL) return this.bundles.get(scope)?.delete(email) ?? false;
    this.members.delete(email);
    for (const roles of this.bundles.values()) roles.delete(email);
    this.dropAll(id);
    return true;
  }

  async sessionKey(ctx: CallContext, connection?: string): Promise<SessionKey | null> {
    const member = this.members.get(normaliseEmail(ctx.principal.email) ?? "");
    if (!member) return null;
    member.key ??= newKey();
    if (connection === undefined) return { member: member.id, key: member.key };
    const kept = this.reaches.get(connection);
    return { member: member.id, key: member.key, reach: kept && kept.member === member.id ? copy(kept.reach) : null };
  }

  async setConnectionReach(_ctx: CallContext, connection: string, member: MemberId, reach: Reach, options: { ifAbsent?: boolean } = {}): Promise<boolean> {
    const now = this.now();
    const cutoff = now - CONNECTION_REACH_DAYS * 86_400_000;
    for (const [id, kept] of this.reaches) if (kept.updated < cutoff) this.reaches.delete(id);
    if (options.ifAbsent && this.reaches.has(connection)) return false;
    this.reaches.set(connection, { member, reach: copy(reach), updated: now });
    return true;
  }

  async connectionReaches(_ctx: CallContext, member: MemberId): Promise<ConnectionReach[]> {
    return [...this.reaches.entries()]
      .filter(([, kept]) => kept.member === member)
      .map(([connection, kept]) => ({ connection, reach: copy(kept.reach), updated: new Date(kept.updated).toISOString() }));
  }

  async dropConnectionReach(_ctx: CallContext, connection: string): Promise<boolean> {
    return this.reaches.delete(connection);
  }

  async dropMemberConnections(_ctx: CallContext, member: MemberId): Promise<number> {
    return this.dropAll(member);
  }

  private dropAll(member: MemberId): number {
    let n = 0;
    for (const [id, kept] of this.reaches) if (kept.member === member && this.reaches.delete(id)) n++;
    return n;
  }

  async renewSessionKey(_ctx: CallContext, id: MemberId): Promise<boolean> {
    const member = [...this.members.values()].find((m) => m.id === id);
    if (!member) return false;
    member.key = newKey();
    return true;
  }

  async listMembers(_ctx: CallContext, scope: Scope): Promise<Member[]> {
    const entries: [string, Role][] =
      scope === INSTALL ? [...this.members.entries()].map(([e, m]) => [e, m.role]) : [...(this.bundles.get(scope)?.entries() ?? [])];
    return entries
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([email, role]) => ({ id: this.members.get(email)!.id, email, role }));
  }
}

const copy = (r: Reach): Reach => ({ read: r.read === "all" ? "all" : [...r.read], write: r.write === "all" ? "all" : [...r.write] });

/** 32 random bytes, hex. */
function newKey(): string {
  const random = (globalThis as unknown as { crypto: { getRandomValues(a: Uint8Array): Uint8Array } }).crypto;
  return [...random.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
