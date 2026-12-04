/**
 * Member registry (spec 2.2, Permissions; decisions D13, D19).
 *
 * One Durable Object per install, with SQLite storage. A Durable Object is a
 * single instance with strongly consistent storage, so a removal is seen by
 * the very next request anywhere in the world. Membership is never read from
 * KV or cached in the Worker.
 *
 * Bootstrap: INSTALL_ADMINS seeds the registry once, on an install that has
 * never been seeded, at the moment someone it lists proves their email. (Not
 * on any sign-in attempt: a typo in INSTALL_ADMINS must not lock in the wrong
 * people.) After that it is ignored, so someone removed from the registry
 * cannot come back through it, even if every member is removed.
 *
 * S2 holds membership only. S3 adds roles per bundle (roleFor, setRole,
 * listMembers) to this same object.
 */
import { DurableObject } from "cloudflare:workers";
import type { Permissions, Principal } from "@10x-wiki/interfaces";

const INSTALL = "install";

export class MemberRegistry extends DurableObject<unknown> {
  /** Once seeded, always seeded: skip the check after the first time. */
  private seeded = false;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS members (
        email TEXT PRIMARY KEY,
        added_at INTEGER NOT NULL,
        added_by TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  /**
   * Whether `email` is a member. On a never-seeded install, if `email` is one
   * of `bootstrapAdmins`, first seeds the registry with all of them. Fully
   * synchronous, so it cannot interleave with a removal.
   */
  isMember(email: string, bootstrapAdmins: string[]): boolean {
    const who = normalise(email);
    this.seedOnce(who, bootstrapAdmins);
    return this.ctx.storage.sql.exec("SELECT 1 FROM members WHERE email = ?", who).toArray().length > 0;
  }

  /** Removes a member. Returns whether they were one. Used by the web app's member admin (S6). */
  removeMember(email: string): boolean {
    const cursor = this.ctx.storage.sql.exec("DELETE FROM members WHERE email = ?", normalise(email));
    return cursor.rowsWritten > 0;
  }

  /** Read-only view for tests and the doctor check. */
  state(): { seeded: boolean; members: string[] } {
    const seeded = this.ctx.storage.sql.exec("SELECT 1 FROM meta WHERE key = 'seeded'").toArray().length > 0;
    const members = this.ctx.storage.sql
      .exec<{ email: string }>("SELECT email FROM members ORDER BY email")
      .toArray()
      .map((r) => r.email);
    return { seeded, members };
  }

  private seedOnce(who: string, bootstrapAdmins: string[]): void {
    if (this.seeded) return;
    const admins = [...new Set(bootstrapAdmins.map(normalise).filter(Boolean))];
    if (!admins.includes(who)) return; // only a listed admin's sign-in seeds; stay unseeded
    this.ctx.storage.transactionSync(() => {
      if (this.ctx.storage.sql.exec("SELECT 1 FROM meta WHERE key = 'seeded'").toArray().length > 0) {
        this.seeded = true;
        return;
      }
      const now = Date.now();
      for (const email of admins) {
        this.ctx.storage.sql.exec(
          "INSERT OR IGNORE INTO members (email, added_at, added_by) VALUES (?, ?, 'install')",
          email,
          now,
        );
      }
      this.ctx.storage.sql.exec("INSERT INTO meta (key, value) VALUES ('seeded', ?)", String(now));
      this.seeded = true;
    });
  }
}

/** The registry for this install. */
export function memberRegistry(namespace: DurableObjectNamespace<MemberRegistry>): DurableObjectStub<MemberRegistry> {
  return namespace.get(namespace.idFromName(INSTALL));
}

/**
 * Permissions backed by the registry. `installAdmins` is the INSTALL_ADMINS
 * secret: used only to seed a never-seeded install.
 */
export function registryPermissions(
  namespace: DurableObjectNamespace<MemberRegistry>,
  installAdmins: string | undefined,
): Permissions {
  const seed = (installAdmins ?? "").split(",");
  return {
    isMember: async (principal: Principal) => memberRegistry(namespace).isMember(principal.email, seed),
  };
}

function normalise(email: string): string {
  return email.trim().toLowerCase();
}
