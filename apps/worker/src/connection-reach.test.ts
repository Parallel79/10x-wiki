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
  const grants = new Map<string, { member: string; reach: Reach | null }>(); // grant -> owner, and the reach kept with it (metadata)
  const identity: Identity = {
    provider: "fake",
    signInUrl: () => "https://idp.test",
    completeSignIn: async () => ana,
    principal: (r) => (r && typeof r === "object" && typeof (r as Principal).email === "string" ? { type: "person", id: (r as Principal).id, email: (r as Principal).email } : null),
    revoke: async (p) => {
      let n = 0;
      for (const [grant, g] of grants) if (g.member === p.id && grants.delete(grant)) n++;
      return n;
    },
    listSessions: async (member) =>
      [...grants].filter(([, g]) => g.member === member).map(([id, g]): SessionInfo => ({ id, kind: "app", app: "Claude", host: "claude.ai", created: "2026-12-14T00:00:00Z", expires: null, reach: g.reach })),
    endSession: async (member, grant) => grants.get(grant)?.member === member && grants.delete(grant),
    storageCredential: async () => null,
  };
  return { identity, grants };
}

async function install(make: Adapters, o: { webUrl?: string } = {}) {
  const a = make();
  const { identity, grants } = fakeIdentity();
  const core = createCore({ version: "t", identity, ...a, storage: new MemoryStorage(), search: new MemorySearch(), coordination: new MemoryCoordination(), ...o });
  const admin = { principal: ana, credential: null };
  await a.permissions.setRole(admin, INSTALL, ana.email, "admin");
  await a.permissions.setRole(admin, INSTALL, bo.email, "member");
  const { bundle: ops } = await core.createBundle(ana, { name: "Ops", description: "Running.", audience: "Staff", firstAdmin: bo.email });
  const { bundle: team } = await core.createBundle(ana, { name: "Team", description: "People.", audience: "Staff", firstAdmin: bo.email });
  /** A connection as the host makes one: a session record with its scope, then moved under its grant id. */
  const connect = async (who: Principal, reach: Reach, grant: string) => {
    const started = await core.startSession(who, reach);
    grants.set(grant, { member: started.member, reach });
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

    it("CRT11, CRT12: nobody changes another person's connection, not even an install admin, and the words don't say it exists", async () => {
      const i = await install(make);
      const { record } = await i.connect(bo, { read: "all", write: [] }, "grant-bo-1");
      const gone = await i.core.setConnectionReach(bo, "grant-never-made", { read: "all", write: [i.ops] }).catch((e) => e);
      expect(gone).toMatchObject({ code: "not_found" });
      // Ana is an install admin (D142).
      const theirs = await i.core.setConnectionReach(ana, "grant-bo-1", { read: "all", write: [i.ops] }).catch((e) => e);
      expect(theirs).toMatchObject({ code: "not_found", message: gone.message });
      expect((await i.core.authenticate(record)).reach).toEqual({ read: "all", write: [] });
      // A connection can't change its own, or any: only the person, in the web app.
      const fromApp = await i.core.setConnectionReach(await i.core.authenticate(record), "grant-bo-1", { read: "all", write: [i.ops] }).catch((e) => e);
      expect(fromApp).toMatchObject({ code: "no_access" });
      expect((await i.core.authenticate(record)).reach).toEqual({ read: "all", write: [] });
      // Disconnect still works for the install admin (F4).
      const member = (await i.permissions.sessionKey({ principal: bo, credential: null }))!.member;
      expect(await i.core.disconnect(ana, "grant-bo-1", member)).toBe(true);
    });

    it("CRT13: the reach never exceeds the role: a viewer's bundle is dropped from changing, an unknown one from both, and changing includes reading", async () => {
      const i = await install(make);
      await i.permissions.setRole({ principal: bo, credential: null }, i.team, ana.email, "viewer");
      const { record } = await i.connect(ana, { read: "all", write: [] }, "grant-ana-1");
      const saved = await i.core.setConnectionReach(ana, "grant-ana-1", { read: ["artifacts:b-nowhere"], write: [i.team, "artifacts:b-nowhere"] });
      expect(saved).toEqual({ reach: { read: [], write: [] }, applies: "next_request", changed: true });
      await i.permissions.setRole({ principal: bo, credential: null }, i.ops, ana.email, "contributor");
      const again = await i.core.setConnectionReach(ana, "grant-ana-1", { read: [i.team], write: [i.ops, i.ops] });
      expect(again.reach).toEqual({ read: [i.team, i.ops], write: [i.ops] });
      const principal = await i.core.authenticate(record);
      await expect(save(i.core, principal, i.ops)).resolves.toBeDefined();
      await expect(save(i.core, principal, i.team)).rejects.toMatchObject({ code: "read_only" });
    });

    it("CRT14: each change writes one connection_reach entry with the host and the bundles, and no content; no change writes none", async () => {
      const i = await install(make);
      await i.permissions.setRole({ principal: ana, credential: null }, i.team, bo.email, "contributor");
      await i.connect(bo, { read: "all", write: [i.ops] }, "grant-bo-1");
      const before = (await i.audit.list({ principal: ana, credential: null })).entries.length;
      await i.core.setConnectionReach(bo, "grant-bo-1", { read: [i.ops, i.team], write: [i.team] });
      await i.core.setConnectionReach(bo, "grant-bo-1", { read: [i.ops, i.team], write: [i.team] }); // the same again
      const entries = (await i.audit.list({ principal: ana, credential: null })).entries;
      expect(entries).toHaveLength(before + 1);
      expect(entries[0]).toMatchObject({
        action: "connection_reach",
        actor: bo.email,
        subject: "claude.ai",
        scope: INSTALL,
        failedOf: null,
        reach: {
          read: { added: [{ id: i.ops, name: "Ops" }, { id: i.team, name: "Team" }], removed: ["all"] },
          write: { added: [{ id: i.team, name: "Team" }], removed: [{ id: i.ops, name: "Ops" }] },
        },
      });
      expect(JSON.stringify(entries[0])).not.toMatch(/Running|People|memory\//); // descriptions and paths: no content
    });

    it("D154: the skills bank is a read-only choice: kept when ticked, never given change, named in the audit log; then list_skills works", async () => {
      const i = await install(make);
      const { bundle: bank } = await i.core.createSkillsBank(ana);
      // Every member reads the bank, so it's a choice for bo too, last, and never to change: not even for its admin.
      const choices = await i.core.reachChoices(bo);
      expect(choices.map((c) => c.id)).toEqual(expect.arrayContaining([i.ops, i.team]));
      expect(choices.filter((c) => c.skills).map((c) => c.id)).toEqual([bank.id]);
      expect(choices.at(-1)).toEqual({ id: bank.id, name: bank.name, personal: false, writable: false, skills: true });
      expect((await i.core.reachChoices(ana)).find((c) => c.skills)).toMatchObject({ id: bank.id, writable: false });
      // A connection that only reads Ops is told to tick the bank under Change.
      const { record } = await i.connect(bo, { read: [i.ops], write: [] }, "grant-bo-sk");
      const before = await i.core.listSkills(await i.core.resume(record));
      expect(before.notGiven).toMatch(/presses Change under Connected apps in the web app and, under "It may read" ticks the skills bank\.$/);
      // Ticked to read and to change: read is kept, change is dropped.
      const saved = await i.core.setConnectionReach(bo, "grant-bo-sk", { read: [i.ops, bank.id], write: [bank.id] });
      expect(saved.reach).toEqual({ read: [i.ops, bank.id], write: [] });
      const entries = (await i.audit.list({ principal: ana, credential: null })).entries;
      expect(entries[0]).toMatchObject({ action: "connection_reach", reach: { read: { added: [{ id: bank.id, name: bank.name }], removed: [] }, write: { added: [], removed: [] } } });
      // The app's next request reads the bank.
      const after = await i.core.listSkills(await i.core.resume(record));
      expect(after).toMatchObject({ bank: bank.id, role: "viewer", skills: [] });
      expect(after.notGiven).toBeUndefined();
      // Unticked again, it's gone.
      await i.core.setConnectionReach(bo, "grant-bo-sk", { read: [i.ops], write: [] });
      expect((await i.core.listSkills(await i.core.resume(record))).notGiven).toBeDefined();
    });

    it("a connection made before it moves gets its row when changed, says it applies within the hour, and moving later keeps the change", async () => {
      const i = await install(make);
      const old = (await i.core.startSession(bo, { read: "all", write: [] })).record;
      i.grants.set("grant-old-1", { member: (await i.permissions.sessionKey({ principal: bo, credential: null }))!.member, reach: { read: "all", write: [] } });
      const saved = await i.core.setConnectionReach(bo, "grant-old-1", { read: "all", write: [i.ops] });
      expect(saved.applies).toBe("renewal");
      const moved = await i.core.moveConnection(old, "grant-old-1");
      expect((await i.core.authenticate(moved)).reach).toEqual({ read: "all", write: [i.ops] });
      expect((await i.core.setConnectionReach(bo, "grant-old-1", { read: "all", write: [] })).applies).toBe("next_request");
    });

    it("a connection made before a reach was chosen (F3) can't be changed: it acts with the whole role and never moves", async () => {
      const i = await install(make);
      i.grants.set("grant-pre-f3", { member: (await i.permissions.sessionKey({ principal: bo, credential: null }))!.member, reach: null });
      await expect(i.core.setConnectionReach(bo, "grant-pre-f3", { read: "all", write: [] })).rejects.toMatchObject({ code: "bad_format" });
    });

    it("allowBundle adds one bundle to changing, and to reading when that's a list; refused where the person can't change it", async () => {
      const i = await install(make);
      await i.permissions.setRole({ principal: bo, credential: null }, i.team, ana.email, "viewer");
      await i.permissions.setRole({ principal: bo, credential: null }, i.ops, ana.email, "contributor");
      const { record } = await i.connect(ana, { read: [], write: [] }, "grant-ana-1");
      expect((await i.core.allowBundle(ana, "grant-ana-1", i.ops)).reach).toEqual({ read: [i.ops], write: [i.ops] });
      await expect(save(i.core, await i.core.authenticate(record), i.ops)).resolves.toBeDefined();
      const refusals = await Promise.all([
        i.core.allowBundle(ana, "grant-ana-1", i.team).catch((e) => e), // a viewer there
        i.core.allowBundle(ana, "grant-ana-1", "artifacts:b-nowhere").catch((e) => e),
        i.core.allowBundle(ana, "grant-never-made", i.ops).catch((e) => e),
        i.core.allowBundle(bo, "grant-ana-1", i.ops).catch((e) => e), // someone else's
      ]);
      for (const r of refusals) expect(r).toMatchObject({ code: "not_found", message: "That connection isn't one of yours, or it has ended." });
      expect(await i.reachOf(ana, "grant-ana-1")).toEqual({ read: [i.ops], write: [i.ops] });
      const { record: all } = await i.connect(ana, { read: "all", write: [] }, "grant-ana-2");
      expect((await i.core.allowBundle(ana, "grant-ana-2", i.ops)).reach).toEqual({ read: "all", write: [i.ops] });
      await expect(i.core.allowBundle(await i.core.authenticate(all), "grant-ana-2", i.ops)).rejects.toMatchObject({ code: "no_access" });
    });

    it("CRT22 (core): a refusal gives the Allow link once the connection has moved, Connected apps before, and words without a web address; never a bundle id outside the reach", async () => {
      const web = "https://wiki.example.com/";
      const i = await install(make, { webUrl: web });
      const { record } = await i.connect(bo, { read: [i.ops], write: [] }, "grant-bo-1");
      const moved = await i.core.authenticate(record);
      const refusal = async (p: Principal, bundle: string, core = i.core) => ((await save(core, p, bundle).catch((e) => e)) as Error).message;
      expect(await refusal(moved, i.ops)).toBe(`This connection can read this memory bank but not change it. To let it, the person opens https://wiki.example.com/account/connections/grant-bo-1/allow?bundle=${encodeURIComponent(i.ops)}`);
      expect(i.core.allowUrl(moved, i.ops)).toBe(`https://wiki.example.com/account/connections/grant-bo-1/allow?bundle=${encodeURIComponent(i.ops)}`);
      expect(i.core.connectionsUrl()).toBe("https://wiki.example.com/account/connections");
      // Outside the reach: Connected apps only, so the refusal shows no bundle.
      const outside = await refusal(moved, i.team);
      expect(outside).toMatch(/or this connection wasn't given it\. To let it, the person opens https:\/\/wiki\.example\.com\/account\/connections and presses Change\.$/);
      expect(outside).not.toContain(i.team);
      // Not moved yet: no grant id to name.
      const old = await i.core.resume((await i.core.startSession(bo, { read: [i.ops], write: [] })).record);
      expect(await refusal(old, i.ops)).toMatch(/To let it, the person opens https:\/\/wiki\.example\.com\/account\/connections and presses Change\.$/);
      expect(i.core.allowUrl(old, i.ops)).toBeNull();
      // No web address: the words.
      const plain = await install(make);
      const { record: r2 } = await plain.connect(bo, { read: [plain.ops], write: [] }, "grant-bo-2");
      expect(await refusal(await plain.core.authenticate(r2), plain.ops, plain.core)).toMatch(/To let it, the person presses Change under Connected apps in the web app\.$/);
      expect(plain.core.connectionsUrl()).toBeNull();
    });

    it("Connected apps shows the reach kept in the registry", async () => {
      const i = await install(make);
      await i.connect(bo, { read: "all", write: [] }, "grant-bo-1");
      await i.core.setConnectionReach(bo, "grant-bo-1", { read: "all", write: [i.ops] });
      expect((await i.core.connections(bo)).find((s) => s.id === "grant-bo-1")?.reach).toEqual({ read: "all", write: [i.ops] });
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
