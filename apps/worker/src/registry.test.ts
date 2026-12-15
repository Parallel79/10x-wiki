import { env, reset, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { auditConformance, permissionsConformance, settingsConformance } from "@10x-wiki/conformance";
import { INSTALL } from "@10x-wiki/interfaces";
import { MemberRegistry, memberRegistry, registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import type { Env } from "./env";

const ns = () => (env as Env).MEMBERS;

// The same suite the in-memory adapter passes (spec 2.3 rule 7), on the real
// Durable Object with SQLite storage.
permissionsConformance("member registry (Durable Object)", async () => {
  await reset();
  return {
    permissions: registryPermissions(ns(), ""),
    passDays: (days) =>
      runInDurableObject(memberRegistry(ns()), async (_instance: MemberRegistry, state) => {
        state.storage.sql.exec("UPDATE connection_reach SET updated = updated - ?", days * 86_400_000);
      }),
  };
});

// The audit log lives in the same object (S6 decision 9).
auditConformance("member registry (Durable Object)", async () => {
  await reset();
  return { audit: registryAudit(ns()) };
});

// Install settings live there too (D75).
settingsConformance("member registry (Durable Object)", async () => {
  await reset();
  return { settings: registrySettings(ns()) };
});

describe("member registry upgrade from S2", () => {
  it("adds ids and install roles to an S2 registry in place; seeded people become admins", async () => {
    await reset();
    const stub = memberRegistry(ns());
    await runInDurableObject(stub, async (_instance: MemberRegistry, state) => {
      state.storage.sql.exec(`
        DROP INDEX IF EXISTS members_id;
        DROP TABLE members;
        CREATE TABLE members (email TEXT PRIMARY KEY, added_at INTEGER NOT NULL, added_by TEXT NOT NULL);
        INSERT INTO members VALUES ('ana@example.com', 1, 'install'), ('cy@example.com', 2, 'ana@example.com');
      `);
      const upgraded = new MemberRegistry(state, {});
      const members = upgraded.listMembers(INSTALL);
      expect(members.map((m) => [m.email, m.role])).toEqual([
        ["ana@example.com", "admin"],
        ["cy@example.com", "member"],
      ]);
      expect(new Set(members.map((m) => m.id)).size).toBe(2);
      // Running the upgrade again changes nothing.
      expect(new MemberRegistry(state, {}).listMembers(INSTALL)).toEqual(members);
    });
  });
});
