/**
 * A connection's reach kept in the member registry (CONNECTION-REACH.md,
 * D139), through core on both permissions adapters: the in-memory one and
 * the member registry Durable Object.
 *
 * The rules under test: a moved connection reads its reach from the registry
 * on every request, so a change applies to the next one (CRT2); one made
 * before keeps working and moves at its next renewal (CRT3); a missing row
 * reaches nothing, never everything (CRT4); and disconnecting, signing out
 * everywhere and removal from the install take the rows away (CRT5, CRT6).
 * The OAuth side of the same rules is in worker.test.ts.
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { createCore, type Principal } from "@10x-wiki/core";
import { INSTALL, type Audit, type Identity, type Permissions, type Reach, type SessionInfo, type Settings } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const ana = person("ana"); // install admin
const bo = person("bo"); // member
const NOTHING: Reach = { read: [], write: [] };

type Adapters = () => { permissions: Permissions; audit: Audit; settings: Settings };
const adapters: [string, Adapters][] = [
  ["memory", () => ({ permissions: new MemoryPermissions(), audit: new MemoryAudit(), settings: new MemorySettings() })],
  ["member registry", () => ({ permissions: registryPermissions(e.MEMBERS, ""), audit: registryAudit(e.MEMBERS), settings: registrySettings(e.MEMBERS) })],
];

/** The host's grants, as far as core can see them: listed and ended under a member id. */
function fakeIdentity() {
  const grants = new Map<string, string>(); // grant -> member
  const identity: Identity = {
    provider: "fake",
    signInUrl: () => "https://idp.test",
    completeSignIn: async () => ana,
    principal: (r) => (r && typeof r === "object" && typeof (r as Principal).email === "string" ? { type: "person", id: (r as Principal).id, email: (r as Principal).email } : null),
    revoke: async (p) => {
      let n = 0;
      for (const [grant, member] of grants) if (member === p.id && grants.delete(grant)) n++;
      return n;
    },
    listSessions: async (member) =>
      [...grants].filter(([, m]) => m === member).map(([id]): SessionInfo => ({ id, kind: "app", app: "Claude", host: "claude.ai", created: "2026-12-14T00:00:00Z", expires: null, reach: null })),
    endSession: async (member, grant) => grants.get(grant) === member && grants.delete(grant),
    storageCredential: async () => null,
  };
  return { identity, grants };
}

async function install(make: Adapters) {
  const a = make();
  const { identity, grants } = fakeIdentity();
  const core = createCore({ version: "t", identity, ...a, storage: new MemoryStorage(), search: new MemorySearch(), coordination: new MemoryCoordination() });
  const admin = { principal: ana, credential: null };
  await a.permissions.setRole(admin, INSTALL, ana.email, "admin");
  await a.permissions.setRole(admin, INSTALL, bo.email, "member");
  const { bundle: ops } = await core.createBundle(ana, { name: "Ops", description: "Running.", audience: "Staff", firstAdmin: bo.email });
  const { bundle: team } = await core.createBundle(ana, { name: "Team", description: "People.", audience: "Staff", firstAdmin: bo.email });
  /** A connection as the host makes one: a session record with its scope, then moved under its grant id. */
  const connect = async (who: Principal, reach: Reach, grant: string) => {
    const started = await core.startSession(who, reach);
    grants.set(grant, started.member);
    const moved = await core.moveConnection(started.record, grant);
    return { member: started.member, before: started.record, record: moved! };
  };
  const reachOf = async (who: Principal, grant: string) => (await a.permissions.sessionKey({ principal: who, credential: null }, grant))?.reach;
  return { ...a, core, ops: ops.id, team: team.id, connect, reachOf, grants };
}

const save = (core: ReturnType<typeof createCore>, who: Principal, bundle: string) =>
  core.save(who, { bundle, summary: "save: note", changes: [{ path: "memory/note.md", content: '---\ntype: reference\ntitle: "Note"\ndescription: "A note."\nsources:\n  - session:2026-12-14\n---\n\n# Note\n' }] }, { trigger: "ai" });

for (const [name, make] of adapters) {
  describe(`connection reach in the registry (D139): ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("CRT1: a moved session record names its connection, not its scope; the scope comes from the registry", async () => {
      const i = await install(make);
      const reach: Reach = { read: "all", write: [i.ops] };
      const { before, record } = await i.connect(bo, reach, "grant-bo-1");
      expect(before.reach).toEqual(reach);
      expect(record).not.toHaveProperty("reach");
      expect(record).toMatchObject({ connection: "grant-bo-1", session: before.session, email: bo.email });
      expect(await i.reachOf(bo, "grant-bo-1")).toEqual(reach);
      const principal = await i.core.resume(record);
      expect(principal).toEqual({ ...bo, reach, connection: "grant-bo-1" });
      // Nothing more to move.
      expect(await i.core.moveConnection(record, "grant-bo-1")).toBeNull();
    });

    it("CRT2: a reach changed in the registry applies to the next request, without signing in again", async () => {
      const i = await install(make);
      const { member, record } = await i.connect(bo, { read: "all", write: [] }, "grant-bo-1");
      await expect(save(i.core, await i.core.authenticate(record), i.ops)).rejects.toMatchObject({ code: "read_only" });
      await i.permissions.setConnectionReach({ principal: bo, credential: null }, "grant-bo-1", member, { read: "all", write: [i.ops] });
      await expect(save(i.core, await i.core.authenticate(record), i.ops)).resolves.toBeDefined();
      await i.permissions.setConnectionReach({ principal: bo, credential: null }, "grant-bo-1", member, { read: [i.team], write: [] });
      const narrowed = await i.core.authenticate(record);
      expect((await i.core.listBundles(narrowed)).map((b) => b.id)).toEqual([i.team]);
    });

    it("CRT3: a session record made before keeps its own scope until it moves; moving keeps it, or one already changed", async () => {
      const i = await install(make);
      const reach: Reach = { read: [i.ops, i.team], write: [i.team] };
      const old = (await i.core.startSession(bo, reach)).record;
      expect(await i.core.resume(old)).toEqual({ ...bo, reach });
      const moved = await i.core.moveConnection(old, "grant-old-1");
      expect(await i.core.resume(moved)).toEqual({ ...bo, reach, connection: "grant-old-1" });
      // Moving again from the old record (a renewal retried) keeps what is kept: here, a change made meanwhile.
      const member = (await i.permissions.sessionKey({ principal: bo, credential: null }))!.member;
      await i.permissions.setConnectionReach({ principal: bo, credential: null }, "grant-old-1", member, { read: "all", write: [i.ops] });
      expect(await i.core.moveConnection(old, "grant-old-1")).toEqual(moved);
      expect(await i.reachOf(bo, "grant-old-1")).toEqual({ read: "all", write: [i.ops] });
      // The web app's sessions have no scope: nothing moves.
      expect(await i.core.moveConnection((await i.core.startSession(bo)).record, "grant-web-1")).toBeNull();
    });

    it("CRT4: a connection with no row reaches nothing: lists no bundles, can't read or save", async () => {
      const i = await install(make);
      const { record } = await i.connect(bo, { read: "all", write: [i.ops] }, "grant-bo-1");
      for (const lost of [{ ...record, connection: "grant-never-kept" }, { ...record, connection: 7 }, { ...record, connection: "not a grant id!" }, { ...record, connection: "" }]) {
        const principal = await i.core.authenticate(lost);
        expect(principal.reach).toEqual(NOTHING);
        expect(await i.core.listBundles(principal)).toEqual([]);
        await expect(i.core.read(principal, i.ops, "memory/index.md")).rejects.toMatchObject({ code: "no_access" });
        await expect(save(i.core, principal, i.ops)).rejects.toMatchObject({ code: "no_access" });
      }
      // Another member's connection id gives nothing either.
      const { record: anas } = await i.connect(ana, { read: "all", write: [] }, "grant-ana-1");
      expect((await i.core.authenticate({ ...anas, connection: "grant-bo-1" })).reach).toEqual(NOTHING);
      // And an unreadable scope in an old record reaches nothing, as before.
      const old = (await i.core.startSession(bo, { read: "all", write: [] })).record;
      expect((await i.core.resume({ ...old, reach: { read: 5 } })).reach).toEqual(NOTHING);
    });

    it("CRT5: disconnecting drops the connection's row; another person's disconnect drops nothing", async () => {
      const i = await install(make);
      const { member, record } = await i.connect(bo, { read: "all", write: [i.ops] }, "grant-bo-1");
      await i.connect(bo, { read: "all", write: [] }, "grant-bo-2");
      // Ana is an install admin: she may disconnect Bo's, but only by naming him.
      expect(await i.core.disconnect(ana, "grant-bo-1")).toBe(false);
      expect(await i.reachOf(bo, "grant-bo-1")).not.toBeNull();
      expect(await i.core.disconnect(bo, "grant-bo-1")).toBe(true);
      expect(await i.reachOf(bo, "grant-bo-1")).toBeNull();
      expect((await i.core.authenticate(record)).reach).toEqual(NOTHING);
      expect((await i.permissions.connectionReaches({ principal: ana, credential: null }, member)).map((c) => c.connection)).toEqual(["grant-bo-2"]);
      expect(await i.core.disconnect(ana, "grant-bo-2", member)).toBe(true);
      expect(await i.permissions.connectionReaches({ principal: ana, credential: null }, member)).toEqual([]);
    });

    it("CRT6: signing out everywhere, and removal from the install, drop every row of that member's", async () => {
      const i = await install(make);
      const { member } = await i.connect(bo, { read: "all", write: [i.ops] }, "grant-bo-1");
      await i.connect(bo, { read: "all", write: [] }, "grant-bo-2");
      await i.connect(ana, { read: "all", write: [] }, "grant-ana-1");
      expect(await i.core.signOutEverywhere(bo)).toBe(2);
      expect(await i.permissions.connectionReaches({ principal: ana, credential: null }, member)).toEqual([]);
      expect(await i.reachOf(ana, "grant-ana-1")).toEqual({ read: "all", write: [] });

      const { member: again } = await i.connect(bo, { read: "all", write: [] }, "grant-bo-3");
      await i.core.removeFromInstall(ana, again);
      expect(await i.permissions.connectionReaches({ principal: ana, credential: null }, again)).toEqual([]);
      expect(await i.reachOf(ana, "grant-ana-1")).toEqual({ read: "all", write: [] });
    });
  });
}
