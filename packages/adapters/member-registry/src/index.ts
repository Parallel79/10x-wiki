/**
 * Member registry (spec 2.2 Permissions, spec 5; decisions D13, D19, D23).
 *
 * One Durable Object per install, with SQLite storage. A Durable Object is a
 * single instance with strongly consistent storage, so a removal is seen by
 * the very next request anywhere in the world. Membership and roles are never
 * read from KV or cached in the Worker. It is the only source of membership.
 *
 * Bootstrap: INSTALL_ADMINS seeds the registry once, on an install that has
 * never been seeded, at the moment someone it lists proves their email. (Not
 * on any sign-in attempt: a typo in INSTALL_ADMINS must not lock in the wrong
 * people.) Seeded people are install admins. After that INSTALL_ADMINS is
 * ignored, so someone removed from the registry cannot come back through it,
 * even if every member is removed.
 *
 * Every method runs synchronously inside the object, so no two can interleave.
 * Errors cross the RPC boundary as result objects; the Permissions wrapper
 * below turns them into AdapterError.
 */
import { DurableObject } from "cloudflare:workers";
import {
  AdapterError,
  CONNECTION_REACH_DAYS,
  INSTALL,
  type Audit,
  type AuditEntry,
  type AuditPage,
  type NewAuditEntry,
  normaliseEmail,
  roleFits,
  type CallContext,
  type ConnectionReach,
  type Member,
  type Permissions,
  type Reach,
  type Role,
  type Scope,
  type Settings,
} from "@10x-wiki/interfaces";

type Result<T> = { ok: true; value: T } | { ok: false; code: "invalid"; message: string };

export class MemberRegistry extends DurableObject<unknown> {
  /** Once seeded, always seeded: skip the check after the first time. */
  private seeded = false;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    const sql = this.ctx.storage.sql;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS members (
        email TEXT PRIMARY KEY,
        added_at INTEGER NOT NULL,
        added_by TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS bundle_roles (
        bundle TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL,
        PRIMARY KEY (bundle, email)
      );
      -- Install settings people choose, such as what bundles are called (D75).
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      -- The install's audit log (S6). Append-only: rows are never updated or deleted.
      CREATE TABLE IF NOT EXISTS audit (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        actor TEXT NOT NULL,
        entry TEXT NOT NULL
      );
      -- Each connection's reach (D139), keyed by its OAuth grant id. read and write
      -- hold "all" or a JSON list of bundle ids. updated is Unix milliseconds.
      CREATE TABLE IF NOT EXISTS connection_reach (
        grant TEXT PRIMARY KEY,
        member TEXT NOT NULL,
        read TEXT NOT NULL,
        write TEXT NOT NULL,
        updated INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS connection_reach_member ON connection_reach (member);
    `);
    // S2 created members without id and install_role. Add them in place; S2's
    // only members came from INSTALL_ADMINS, so they become admins.
    const columns = sql.exec<{ name: string }>("PRAGMA table_info(members)").toArray().map((c) => c.name);
    if (!columns.includes("id")) sql.exec("ALTER TABLE members ADD COLUMN id TEXT");
    if (!columns.includes("install_role")) sql.exec("ALTER TABLE members ADD COLUMN install_role TEXT NOT NULL DEFAULT 'member'");
    for (const { email, added_by } of sql.exec<{ email: string; added_by: string }>("SELECT email, added_by FROM members WHERE id IS NULL").toArray()) {
      sql.exec("UPDATE members SET id = ?, install_role = ? WHERE email = ?", newId(), added_by === "install" ? "admin" : "member", email);
    }
    sql.exec("CREATE UNIQUE INDEX IF NOT EXISTS members_id ON members (id)");
    // F12: each member's session key. Null until their first sign-in after this
    // version, so sessions from before are refused once and they sign in again.
    if (!columns.includes("session_key")) sql.exec("ALTER TABLE members ADD COLUMN session_key TEXT");
  }

  /**
   * Whether `email` is a member. On a never-seeded install, if `email` is one
   * of `bootstrapAdmins`, first seeds the registry with all of them as admins.
   */
  isMember(email: string, bootstrapAdmins: string[]): boolean {
    const who = normaliseEmail(email);
    if (!who) return false;
    this.seedOnce(who, bootstrapAdmins);
    return this.row(who) !== null;
  }

  allSettings(): Record<string, string> {
    const rows = this.ctx.storage.sql.exec<{ key: string; value: string }>("SELECT key, value FROM settings").toArray();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  setSetting(key: string, value: string | null): void {
    if (value === null) this.ctx.storage.sql.exec("DELETE FROM settings WHERE key = ?", key);
    else this.ctx.storage.sql.exec("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }

  roleFor(email: string, scope: Scope): Role | null {
    const who = normaliseEmail(email);
    const member = who ? this.row(who) : null;
    if (!who || !member) return null;
    if (scope === INSTALL) return member.install_role as Role;
    const row = this.ctx.storage.sql.exec<{ role: string }>("SELECT role FROM bundle_roles WHERE bundle = ? AND email = ?", scope, who).toArray()[0];
    return (row?.role as Role | undefined) ?? null;
  }

  setRole(by: string, scope: Scope, rawEmail: string, role: string): Result<Member> {
    const email = normaliseEmail(rawEmail);
    if (!email) return { ok: false, code: "invalid", message: "Not an email address." };
    if (!roleFits(scope, role)) return { ok: false, code: "invalid", message: `"${role}" is not a role here.` };
    const sql = this.ctx.storage.sql;
    return this.ctx.storage.transactionSync(() => {
      let member = this.row(email);
      if (!member) {
        member = { id: newId(), install_role: "member" };
        sql.exec("INSERT INTO members (email, added_at, added_by, id, install_role) VALUES (?, ?, ?, ?, 'member')", email, Date.now(), by, member.id);
      }
      if (scope === INSTALL) sql.exec("UPDATE members SET install_role = ? WHERE email = ?", role, email);
      else sql.exec("INSERT INTO bundle_roles (bundle, email, role) VALUES (?, ?, ?) ON CONFLICT (bundle, email) DO UPDATE SET role = excluded.role", scope, email, role);
      return { ok: true, value: { id: member.id, email, role: role as Role } };
    });
  }

  /** From one bundle, or with INSTALL from the install and every bundle. Returns whether they were there. */
  removeMember(scope: Scope, id: string): boolean {
    const sql = this.ctx.storage.sql;
    const email = sql.exec<{ email: string }>("SELECT email FROM members WHERE id = ?", id).toArray()[0]?.email;
    if (email === undefined) return false;
    if (scope !== INSTALL) return sql.exec("DELETE FROM bundle_roles WHERE bundle = ? AND email = ?", scope, email).rowsWritten > 0;
    this.ctx.storage.transactionSync(() => {
      sql.exec("DELETE FROM bundle_roles WHERE email = ?", email);
      sql.exec("DELETE FROM connection_reach WHERE member = ?", id);
      sql.exec("DELETE FROM members WHERE email = ?", email);
    });
    return true;
  }

  /**
   * The member's id and session key, making the key on first ask; null for
   * someone who isn't a member (F12). With a connection id, also its reach
   * (D139): null unless one is kept for it under this member.
   */
  sessionKey(email: string, connection?: string): { member: string; key: string; reach?: Reach | null } | null {
    const who = normaliseEmail(email);
    if (!who) return null;
    const sql = this.ctx.storage.sql;
    const row = sql.exec<{ id: string; session_key: string | null }>("SELECT id, session_key FROM members WHERE email = ?", who).toArray()[0];
    if (!row) return null;
    let key = row.session_key;
    if (!key) {
      key = newKey();
      sql.exec("UPDATE members SET session_key = ? WHERE email = ?", key, who);
    }
    if (connection === undefined) return { member: row.id, key };
    const kept = sql.exec<{ read: string; write: string }>("SELECT read, write FROM connection_reach WHERE grant = ? AND member = ?", connection, row.id).toArray()[0];
    return { member: row.id, key, reach: kept ? parseReach(kept.read, kept.write) : null };
  }

  /** Keeps a connection's reach (D139); prunes reaches not written for CONNECTION_REACH_DAYS. Returns whether it wrote. */
  setConnectionReach(connection: string, member: string, read: string, write: string, ifAbsent: boolean): boolean {
    const sql = this.ctx.storage.sql;
    const now = Date.now();
    return this.ctx.storage.transactionSync(() => {
      sql.exec("DELETE FROM connection_reach WHERE updated < ?", now - CONNECTION_REACH_DAYS * 86_400_000);
      if (ifAbsent) return sql.exec("INSERT OR IGNORE INTO connection_reach (grant, member, read, write, updated) VALUES (?, ?, ?, ?, ?)", connection, member, read, write, now).rowsWritten > 0;
      sql.exec(
        "INSERT INTO connection_reach (grant, member, read, write, updated) VALUES (?, ?, ?, ?, ?) ON CONFLICT (grant) DO UPDATE SET member = excluded.member, read = excluded.read, write = excluded.write, updated = excluded.updated",
        connection,
        member,
        read,
        write,
        now,
      );
      return true;
    });
  }

  connectionReaches(member: string): ConnectionReach[] {
    return this.ctx.storage.sql
      .exec<{ grant: string; read: string; write: string; updated: number }>("SELECT grant, read, write, updated FROM connection_reach WHERE member = ?", member)
      .toArray()
      .map((r) => ({ connection: r.grant, reach: parseReach(r.read, r.write), updated: new Date(r.updated).toISOString() }));
  }

  dropConnectionReach(connection: string): boolean {
    return this.ctx.storage.sql.exec("DELETE FROM connection_reach WHERE grant = ?", connection).rowsWritten > 0;
  }

  dropMemberConnections(member: string): number {
    return this.ctx.storage.sql.exec("DELETE FROM connection_reach WHERE member = ?", member).rowsWritten;
  }

  /** A new session key: every session made with the old one stops working. */
  renewSessionKey(id: string): boolean {
    return this.ctx.storage.sql.exec("UPDATE members SET session_key = ? WHERE id = ?", newKey(), id).rowsWritten > 0;
  }

  listMembers(scope: Scope): Member[] {
    const sql = this.ctx.storage.sql;
    const rows =
      scope === INSTALL
        ? sql.exec<{ id: string; email: string; role: string }>("SELECT id, email, install_role AS role FROM members ORDER BY email").toArray()
        : sql
            .exec<{ id: string; email: string; role: string }>(
              "SELECT m.id, m.email, b.role FROM bundle_roles b JOIN members m ON m.email = b.email WHERE b.bundle = ? ORDER BY m.email",
              scope,
            )
            .toArray();
    return rows.map((r) => ({ id: r.id, email: r.email, role: r.role as Role }));
  }

  /** Appends one audit entry. */
  recordAudit(actor: string, entry: NewAuditEntry): AuditEntry {
    const id = newId();
    this.ctx.storage.sql.exec("INSERT INTO audit (id, actor, entry) VALUES (?, ?, ?)", id, actor, JSON.stringify(entry));
    return { ...entry, id, actor };
  }

  /** Audit entries newest first; `before` is the seq to continue below, as a string. `actions` filters (S7). */
  listAudit(limit: number, before: string | null, actions: string[] | null = null): AuditPage {
    const n = Math.min(Math.max(Math.floor(limit) || 50, 1), 200);
    const below = before !== null && /^\d+$/.test(before) ? Number(before) : Number.MAX_SAFE_INTEGER;
    const only = actions?.length ? actions.filter((a) => /^[a-z_]{1,40}$/.test(a)) : null;
    const rows = (
      only
        ? this.ctx.storage.sql.exec<{ seq: number; id: string; actor: string; entry: string }>(
            `SELECT seq, id, actor, entry FROM audit WHERE seq < ? AND json_extract(entry, '$.action') IN (${only.map(() => "?").join(", ")}) ORDER BY seq DESC LIMIT ?`,
            below,
            ...only,
            n + 1,
          )
        : this.ctx.storage.sql.exec<{ seq: number; id: string; actor: string; entry: string }>("SELECT seq, id, actor, entry FROM audit WHERE seq < ? ORDER BY seq DESC LIMIT ?", below, n + 1)
    ).toArray();
    const page = rows.slice(0, n);
    return {
      entries: page.map((r) => ({ ...(JSON.parse(r.entry) as NewAuditEntry), id: r.id, actor: r.actor })),
      cursor: rows.length > n ? String(page[page.length - 1]!.seq) : null,
    };
  }

  /** Read-only view for tests and the doctor check. */
  state(): { seeded: boolean; members: string[] } {
    const seeded = this.ctx.storage.sql.exec("SELECT 1 FROM meta WHERE key = 'seeded'").toArray().length > 0;
    const members = this.listMembers(INSTALL).map((m) => m.email);
    return { seeded, members };
  }

  private row(email: string): { id: string; install_role: string } | null {
    return this.ctx.storage.sql.exec<{ id: string; install_role: string }>("SELECT id, install_role FROM members WHERE email = ?", email).toArray()[0] ?? null;
  }

  private seedOnce(who: string, bootstrapAdmins: string[]): void {
    if (this.seeded) return;
    const admins = [...new Set(bootstrapAdmins.map(normaliseEmail).filter((e): e is string => e !== null))];
    if (!admins.includes(who)) return; // only a listed admin's sign-in seeds; stay unseeded
    this.ctx.storage.transactionSync(() => {
      if (this.ctx.storage.sql.exec("SELECT 1 FROM meta WHERE key = 'seeded'").toArray().length > 0) {
        this.seeded = true;
        return;
      }
      const now = Date.now();
      for (const email of admins) {
        this.ctx.storage.sql.exec(
          "INSERT OR IGNORE INTO members (email, added_at, added_by, id, install_role) VALUES (?, ?, 'install', ?, 'admin')",
          email,
          now,
          newId(),
        );
      }
      this.ctx.storage.sql.exec("INSERT INTO meta (key, value) VALUES ('seeded', ?)", String(now));
      this.seeded = true;
    });
  }
}

/** "all", or a JSON list of bundle ids: as kept in connection_reach. */
const storeIds = (ids: Reach["read"]): string => (ids === "all" ? "all" : JSON.stringify([...ids]));

/** A kept reach. One that can't be read reaches nothing, never everything (D139). */
function parseReach(read: string, write: string): Reach {
  const ids = (v: string): "all" | string[] | null => {
    if (v === "all") return "all";
    try {
      const list = JSON.parse(v) as unknown;
      return Array.isArray(list) && list.every((x) => typeof x === "string") ? (list as string[]) : null;
    } catch {
      return null;
    }
  };
  const r = ids(read);
  const w = ids(write);
  return r && w ? { read: r, write: w } : { read: [], write: [] };
}

/** Opaque member id (rule 2): random, never derived from the email. */
function newId(): string {
  return crypto.randomUUID();
}

/** A session key: 32 random bytes, hex. Never derived from anything. */
function newKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The registry for this install. */
export function memberRegistry(namespace: DurableObjectNamespace<MemberRegistry>): DurableObjectStub<MemberRegistry> {
  return namespace.get(namespace.idFromName(INSTALL));
}

/**
 * Permissions backed by the registry. `installAdmins` is the INSTALL_ADMINS
 * secret: used only to seed a never-seeded install.
 */
export function registryPermissions(namespace: DurableObjectNamespace<MemberRegistry>, installAdmins: string | undefined): Permissions {
  const seed = (installAdmins ?? "").split(",");
  const registry = () => memberRegistry(namespace);
  return {
    capabilities: { managesMembers: true },
    // The registry answers on its own authority: it uses the caller's principal, never their credential.
    isMember: async (ctx: CallContext) => registry().isMember(ctx.principal.email, seed),
    roleFor: async (ctx: CallContext, scope: Scope) => (await registry().roleFor(ctx.principal.email, scope)) as Role | null,
    setRole: async (ctx: CallContext, scope: Scope, email: string, role: Role) => {
      const result = (await registry().setRole(ctx.principal.id, scope, email, role)) as Result<Member>;
      try {
        if (!result.ok) throw new AdapterError(result.code, result.message);
        return { ...result.value };
      } finally {
        release(result);
      }
    },
    removeMember: async (_ctx: CallContext, scope: Scope, id: string) => registry().removeMember(scope, id),
    sessionKey: async (ctx: CallContext, connection?: string) => {
      const found = (await registry().sessionKey(ctx.principal.email, connection)) as { member: string; key: string; reach?: Reach | null } | null;
      try {
        if (!found) return null;
        if (connection === undefined) return { member: found.member, key: found.key };
        return { member: found.member, key: found.key, reach: found.reach ? copyReach(found.reach) : null };
      } finally {
        release(found);
      }
    },
    renewSessionKey: async (_ctx: CallContext, id: string) => registry().renewSessionKey(id),
    setConnectionReach: async (_ctx: CallContext, connection: string, member: string, reach: Reach, options: { ifAbsent?: boolean } = {}) =>
      registry().setConnectionReach(connection, member, storeIds(reach.read), storeIds(reach.write), options.ifAbsent === true),
    connectionReaches: async (_ctx: CallContext, member: string) => {
      const kept = (await registry().connectionReaches(member)) as ConnectionReach[];
      try {
        return kept.map((k) => ({ connection: k.connection, reach: copyReach(k.reach), updated: k.updated }));
      } finally {
        release(kept);
      }
    },
    dropConnectionReach: async (_ctx: CallContext, connection: string) => registry().dropConnectionReach(connection),
    dropMemberConnections: async (_ctx: CallContext, member: string) => registry().dropMemberConnections(member),
    listMembers: async (_ctx: CallContext, scope: Scope) => {
      const members = (await registry().listMembers(scope)) as Member[];
      try {
        return members.map((m) => ({ ...m }));
      } finally {
        release(members);
      }
    },
  };
}

/** Install settings (D75), kept in the same object as membership: one strongly consistent place. */
export function registrySettings(namespace: DurableObjectNamespace<MemberRegistry>): Settings {
  const registry = () => memberRegistry(namespace);
  return {
    all: async (_ctx: CallContext) => {
      const values = (await registry().allSettings()) as Record<string, string>;
      try {
        return { ...values };
      } finally {
        release(values);
      }
    },
    set: async (_ctx: CallContext, key: string, value: string | null) => {
      await registry().setSetting(key, value);
    },
  };
}

/** The install's audit log, kept in the same object as membership (S6 decision 9). */
export function registryAudit(namespace: DurableObjectNamespace<MemberRegistry>): Audit {
  const registry = () => memberRegistry(namespace);
  return {
    record: async (ctx: CallContext, entry: NewAuditEntry) => {
      const stored = (await registry().recordAudit(ctx.principal.email, entry)) as AuditEntry;
      try {
        return { ...stored };
      } finally {
        release(stored);
      }
    },
    list: async (_ctx: CallContext, query = {}) => {
      const page = (await registry().listAudit(query.limit ?? 50, query.cursor ?? null, query.actions ? [...query.actions] : null)) as AuditPage;
      try {
        return { entries: page.entries.map((e) => ({ ...e })), cursor: page.cursor };
      } finally {
        release(page);
      }
    },
  };
}

const copyReach = (r: Reach): Reach => ({ read: r.read === "all" ? "all" : [...r.read], write: r.write === "all" ? "all" : [...r.write] });

/** A Durable Object's RPC result holds resources until disposed; plain copies are kept instead. */
function release(value: unknown): void {
  const dispose = (Symbol as unknown as { dispose?: symbol }).dispose;
  if (dispose && value && typeof value === "object") (value as Record<symbol, (() => void) | undefined>)[dispose]?.();
}
