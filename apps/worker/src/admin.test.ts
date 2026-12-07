/**
 * S6 through core, on both adapter sets: the in-memory adapters, and the
 * Cloudflare ones (Artifacts on its local simulator, the member registry and
 * its audit log in a Durable Object). Same tests, both pass.
 *
 * - Editing, creating and deleting pages from the web go through save.
 * - Gate A9 at the core level: a web edit after the AI saved the same page
 *   is refused as stale, and the AI's version stands.
 * - Member administration: each role can do only its own actions, refusals
 *   don't reveal whether a bundle exists (A4), guards hold, every change is
 *   in the audit log first, and shared bundles' history shows it.
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions } from "@10x-wiki/adapter-member-registry";
import { createCore, readFrontmatter, splitPage, type Core, type Principal } from "@10x-wiki/core";
import { AdapterError, INSTALL, type Audit, type Identity, type Permissions, type Storage } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin, no bundle role
const ana = person("ana"); // admin of the shared bundle
const bo = person("bo"); // contributor
const cy = person("cy"); // viewer
const dan = person("dan"); // install member, no role
const eve = person("eve"); // not a member
const web = { trigger: "web" } as const;
const ai = { trigger: "ai" } as const;

const revoked: string[] = [];
const identity: Identity = {
  provider: "test",
  signInUrl: () => "",
  completeSignIn: async () => ana,
  principal: () => null,
  revoke: async (p) => {
    revoked.push(p.email);
    return 2;
  },
  storageCredential: async () => null,
};

type Adapters = () => { storage: Storage; permissions: Permissions; audit: Audit; search: ReturnType<typeof durableSearch>; coordination: ReturnType<typeof durableCoordination> };
const adapters: [string, Adapters][] = [
  ["memory", () => ({ storage: new MemoryStorage(), permissions: new MemoryPermissions(), audit: new MemoryAudit(), search: new MemorySearch(), coordination: new MemoryCoordination() })],
  [
    "artifacts + durable objects + member registry",
    () => ({
      storage: new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES }),
      permissions: registryPermissions(e.MEMBERS, ""),
      audit: registryAudit(e.MEMBERS),
      search: durableSearch(e.SEARCH),
      coordination: durableCoordination(e.LOCKS),
    }),
  ],
];

let run = 0;
async function setup(make: Adapters) {
  const a = make();
  const core: Core = createCore({ version: "t", identity, ...a });
  const ctx = { principal: sam, credential: null };
  const suffix = `${++run}-${Math.random().toString(36).slice(2, 6)}`; // repos outlive a test on the simulator
  const name = `Leadership ${suffix}`;
  const bundle = (await a.storage.createBundle(ctx, { name, description: "Decisions", audience: "Leadership team" })).id;
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  await a.permissions.setRole(ctx, bundle, ana.email, "admin");
  await a.permissions.setRole(ctx, bundle, bo.email, "contributor");
  await a.permissions.setRole(ctx, bundle, cy.email, "viewer");
  await a.permissions.setRole(ctx, INSTALL, dan.email, "member");
  const personal = (await core.listBundles(ana)).find((b) => b.personal)!.id;
  return { ...a, core, bundle, name, suffix, personal };
}

const page = (title: string, body: string) =>
  `---\ntype: decision\ntitle: "${title}"\ndescription: 'About ${title.toLowerCase()}.'   # kept\nsources:\n  - session:2026-12-04\norigin: sync\ngenerated: { by: "/sync", at: "2026-12-02" }\n---\n\n${body}\n`;

async function refused(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err as { name?: string; code?: string; message?: string },
  );
  expect(error, "expected a refusal").not.toBeNull();
  expect(error!.name).toBe("Refused");
  return error!;
}

for (const [name, make] of adapters) {
  describe(`pages from the web app: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("an edit keeps the frontmatter byte for byte except a changed title, and is a web change", async () => {
      const s = await setup(make);
      const original = page("Pricing", "We charge per seat.\r\nSee [the memo][m].\n\n[m]: https://example.com/memo");
      const saved = await s.core.save(bo, { bundle: s.bundle, summary: "sync: pricing", changes: [{ path: "memory/pricing.md", content: original, baseRevision: null }] }, ai);
      const head = splitPage(original)!.head;
      const body = splitPage(original)!.body.replace("per seat.", "per seat, monthly.");

      const edited = await s.core.editPage(bo, { bundle: s.bundle, path: "memory/pricing.md", baseRevision: saved.revisions["memory/pricing.md"]!, title: "Pricing", description: "About pricing.", body }, web);
      const after = await s.core.read(bo, s.bundle, "memory/pricing.md");
      expect(after.content).toBe(head + body);
      expect(after.revision).toBe(edited!.revisions["memory/pricing.md"]);

      const retitled = await s.core.editPage(bo, { bundle: s.bundle, path: "memory/pricing.md", baseRevision: after.revision, title: "Prices 2027", description: "About pricing.", body }, web);
      const final = (await s.core.read(bo, s.bundle, "memory/pricing.md")).content;
      expect(final).toBe(head.replace('title: "Pricing"', 'title: "Prices 2027"') + body);
      expect((await s.core.read(bo, s.bundle, "memory/index.md")).content).toContain("[Prices 2027](pricing.md)");
      const { changes } = await s.core.changes(bo, { bundles: [s.bundle], path: "memory/pricing.md" });
      expect(changes.map((c) => [c.id, c.meta.trigger, c.meta.summary])).toEqual([
        [retitled!.changeId, "web", "Edited Prices 2027"],
        [edited!.changeId, "web", "Edited Pricing"],
        [saved.changeId, "ai", "sync: pricing"],
      ]);
    });

    it("an edit that changes nothing saves nothing", async () => {
      const s = await setup(make);
      const content = page("Pricing", "Text.");
      const saved = await s.core.save(bo, { bundle: s.bundle, summary: "save: p", changes: [{ path: "memory/pricing.md", content, baseRevision: null }] }, ai);
      const r = await s.core.editPage(bo, { bundle: s.bundle, path: "memory/pricing.md", baseRevision: saved.revisions["memory/pricing.md"]!, title: "Pricing", description: "About pricing.", body: splitPage(content)!.body }, web);
      expect(r).toBeNull();
      expect((await s.core.changes(bo, { bundles: [s.bundle] })).changes).toHaveLength(1);
    });

    it("gate A9: the AI saves the same page first; the web edit is refused as stale and the AI's text stands", async () => {
      const s = await setup(make);
      const first = await s.core.save(bo, { bundle: s.bundle, summary: "save: p", changes: [{ path: "memory/pricing.md", content: page("Pricing", "One."), baseRevision: null }] }, ai);
      const opened = first.revisions["memory/pricing.md"]!;
      // While the person edits, the AI saves the same page.
      await s.core.save(ana, { bundle: s.bundle, summary: "save: AI update", changes: [{ path: "memory/pricing.md", content: page("Pricing", "Two, from the AI."), baseRevision: opened }] }, ai);
      const err = await refused(s.core.editPage(bo, { bundle: s.bundle, path: "memory/pricing.md", baseRevision: opened, title: "Pricing", description: "About pricing.", body: "\nThe person's text.\n" }, web));
      expect(err.code).toBe("stale");
      expect(err.message).toContain("Nothing was saved");
      expect((await s.core.read(bo, s.bundle, "memory/pricing.md")).content).toContain("Two, from the AI.");
    });

    it("gate A9 under a race: both read the same revision; exactly one lands and nothing partial is left", async () => {
      const s = await setup(make);
      const first = await s.core.save(bo, { bundle: s.bundle, summary: "save: p", changes: [{ path: "memory/pricing.md", content: page("Pricing", "One."), baseRevision: null }] }, ai);
      const opened = first.revisions["memory/pricing.md"]!;
      const results = await Promise.allSettled([
        s.core.save(ana, { bundle: s.bundle, summary: "save: AI", changes: [{ path: "memory/pricing.md", content: page("Pricing", "From the AI."), baseRevision: opened }] }, ai),
        s.core.editPage(bo, { bundle: s.bundle, path: "memory/pricing.md", baseRevision: opened, title: "Pricing", description: "About pricing.", body: "\nFrom the web.\n" }, web),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect((lost.reason as { code: string }).code).toBe("stale");
      const text = (await s.core.read(bo, s.bundle, "memory/pricing.md")).content;
      expect(text.includes("From the AI.") !== text.includes("From the web.")).toBe(true);
      expect((await s.core.changes(bo, { bundles: [s.bundle] })).changes).toHaveLength(2);
    });

    it("creates a page in the page format, refuses a taken file name, and deletes through save", async () => {
      const s = await setup(make);
      const created = await s.core.createPage(bo, { bundle: s.bundle, type: "decision", title: "Hiring plan 2027", description: "Roles we hire for.", body: "Agreed on 5 December." }, web);
      expect(created.path).toBe("memory/hiring-plan-2027.md");
      const fm = readFrontmatter((await s.core.read(bo, s.bundle, created.path)).content)!;
      expect(fm.data).toMatchObject({ title: "Hiring plan 2027", origin: "save", generated: { by: "/save" } });
      expect((await refused(s.core.createPage(bo, { bundle: s.bundle, type: "decision", title: "Hiring plan 2027", description: "Again.", body: "" }, web))).message).toContain("already a page");
      expect((await refused(s.core.createPage(bo, { bundle: s.bundle, file: "../escape.md", type: "x", title: "T", description: "D", body: "" }, web))).code).toBe("bad_format");

      const rev = created.revisions[created.path]!;
      await s.core.deletePage(bo, { bundle: s.bundle, path: created.path, baseRevision: rev }, web);
      expect((await refused(s.core.read(bo, s.bundle, created.path))).code).toBe("not_found");
      expect((await s.core.changes(bo, { bundles: [s.bundle] })).changes[0]!.meta.summary).toBe("Deleted Hiring plan 2027");
    });

    it("refuses viewers and outsiders the same way the AI path does (A4)", async () => {
      const s = await setup(make);
      const saved = await s.core.save(bo, { bundle: s.bundle, summary: "save: p", changes: [{ path: "memory/p.md", content: page("P", "x"), baseRevision: null }] }, ai);
      const rev = saved.revisions["memory/p.md"]!;
      const input = { bundle: s.bundle, path: "memory/p.md", baseRevision: rev, title: "P", description: "d", body: "\ny\n" };
      expect((await refused(s.core.editPage(cy, input, web))).code).toBe("read_only");
      expect((await refused(s.core.deletePage(cy, { bundle: s.bundle, path: "memory/p.md", baseRevision: rev }, web))).code).toBe("read_only");
      const missing = { ...input, bundle: "memory:does-not-exist" };
      for (const who of [dan, sam]) {
        const there = await refused(s.core.editPage(who, input, web));
        const notThere = await refused(s.core.editPage(who, missing, web));
        expect([there.code, there.message]).toEqual([notThere.code, notThere.message]);
        expect(there.code).toBe("no_access");
      }
      expect((await refused(s.core.editPage(bo, { ...input, path: "memory/index.md" }, web))).code).toBe("bad_format");
    });
  });

  describe(`member administration: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("someone who leaves keeps nothing: the next holder of their email gets a new, empty personal bundle (D-C, review ID2, AZ3)", async () => {
      const s = await setup(make);
      const first = (await s.core.listBundles(dan)).find((b) => b.personal)!;
      await s.core.save(dan, { bundle: first.id, summary: "save: notes", changes: [{ path: "memory/salary.md", content: page("Salary", "My offer was 90k."), baseRevision: null }] }, web);
      const dan$ = (await s.core.installMembers(sam)).find((m) => m.email === dan.email)!;
      await s.core.removeFromInstall(sam, dan$.id);
      await s.core.invite(sam, { email: dan.email, installRole: "member" });
      const before = (await s.core.auditLog(sam)).entries.length;

      // The new holder of the email: a new personal bundle, empty, and no way into the old one.
      const second = (await s.core.listBundles(dan)).filter((b) => b.personal);
      expect(second.map((b) => b.id)).not.toContain(first.id);
      expect(second).toHaveLength(1);
      expect((await refused(s.core.read(dan, first.id, "memory/salary.md"))).code).toBe("no_access");
      expect(await s.core.search(dan, "offer")).toEqual([]);
      expect((await s.core.auditLog(sam)).entries.length).toBe(before); // nothing was granted
      // Again: listing twice doesn't make a third.
      expect((await s.core.listBundles(dan)).filter((b) => b.personal).map((b) => b.id)).toEqual(second.map((b) => b.id));

      // Admin → Bundles shows the old one as a former owner's, the new one as theirs.
      const overview = await s.core.allBundles(sam);
      expect(overview.find((o) => o.bundle.id === first.id)?.former).toBe(true);
      expect(overview.find((o) => o.bundle.id === second[0]!.id)?.former).toBe(false);

      // An install admin can still give it back, on the record.
      await s.core.setBundleRole(sam, first.id, dan.email, "admin");
      expect((await s.core.read(dan, first.id, "memory/salary.md")).content).toContain("90k");
      expect((await s.core.auditLog(sam)).entries[0]).toMatchObject({ action: "bundle_role", subject: dan.email, scope: first.id, personal: true });
    });

    it("a personal bundle with no role is repaired only within minutes of being made, and the repair is in the audit log", async () => {
      const s = await setup(make);
      const ctx = { principal: dan, credential: null };
      // A crash after create: the bundle exists, the role was never set.
      const crashed = await s.storage.createBundle(ctx, { name: `Personal (${dan.email})`, description: "", audience: "", personal: true });
      expect((await s.core.listBundles(dan)).filter((b) => b.personal).map((b) => b.id)).toEqual([crashed.id]);
      expect((await s.core.auditLog(sam)).entries[0]).toMatchObject({ action: "bundle_role", subject: dan.email, scope: crashed.id, personal: true, role: "admin" });

      // Made longer ago than that: someone else's, left alone.
      const eve$ = person("eve2");
      await s.core.invite(sam, { email: eve$.email, installRole: "member" });
      const old = await s.storage.createBundle({ principal: eve$, credential: null }, { name: `Personal (${eve$.email})`, description: "", audience: "", personal: true });
      const later = createCore({ version: "t", identity, ...s, now: () => new Date(Date.now() + 11 * 60 * 1000) });
      const mine = (await later.listBundles(eve$)).filter((b) => b.personal);
      expect(mine.map((b) => b.id)).not.toContain(old.id);
      expect(mine).toHaveLength(1);
    });

    it("the install scope is never a bundle: an install admin reading, searching or saving to \"install\" gets no_access (review AZ6)", async () => {
      const s = await setup(make);
      for (const bundle of [INSTALL, "install:", ":x", "nobackend", `other-backend:${s.bundle.split(":")[1]}`]) {
        expect((await refused(s.core.read(sam, bundle, "memory/index.md"))).code, bundle).toBe("no_access");
        expect((await refused(s.core.save(sam, { bundle, summary: "x", changes: [{ path: "memory/a.md", content: page("A", "a"), baseRevision: null }] }, { trigger: "web" }))).code, bundle).toBe("no_access");
        expect((await refused(s.core.search(sam, "anything", [bundle]))).code, bundle).toBe("no_access");
      }
      expect((await s.core.listBundles(sam)).map((b) => b.id)).not.toContain(INSTALL);
    });

    it("a bundle admin gives an existing member a role, changes it and removes them; history and audit log show each", async () => {
      const s = await setup(make);
      const added = await s.core.setBundleRole(ana, s.bundle, "Dan@Example.com", "viewer");
      expect(added.member).toMatchObject({ email: dan.email, role: "viewer" });
      expect(added.historyWritten).toBe(true);
      await s.core.setBundleRole(ana, s.bundle, dan.email, "contributor");
      await s.core.removeFromBundle(ana, s.bundle, added.member.id);
      expect((await s.core.bundleMembers(ana, s.bundle)).members.map((m) => m.email)).not.toContain(dan.email);

      const history = (await s.core.changes(cy, { bundles: [s.bundle] })).changes.map((c) => [c.meta.summary, c.meta.trigger]);
      expect(history).toEqual([
        ["members: dan@example.com was removed", "web"],
        ["members: dan@example.com is now Contributor", "web"],
        ["members: dan@example.com is now Viewer", "web"],
      ]);
      expect((await s.core.read(cy, s.bundle, "memory/log.md")).content).toContain("- **members** dan@example.com is now Viewer: membership changed (ana)");
      const log = (await s.core.auditLog(sam)).entries;
      expect(log.slice(0, 3).map((x) => [x.action, x.actor, x.subject, x.role, x.bundleName])).toEqual([
        ["removed_from_bundle", ana.email, dan.email, null, s.name],
        ["bundle_role", ana.email, dan.email, "contributor", s.name],
        ["bundle_role", ana.email, dan.email, "viewer", s.name],
      ]);
      // A membership line has nothing to undo.
      const line = (await s.core.changes(cy, { bundles: [s.bundle] })).changes[0]!;
      expect((await refused(s.core.undo(ana, s.bundle, line.id, web))).code).toBe("bad_format");
    });

    it("only install admins add people new to the install (decision 6)", async () => {
      const s = await setup(make);
      const err = await refused(s.core.setBundleRole(ana, s.bundle, "new@example.com", "viewer"));
      expect(err.message).toContain("Only an install admin can invite someone new");
      expect((await refused(s.core.invite(ana, { email: "new@example.com", installRole: "member" }))).code).toBe("read_only");
      const invited = await s.core.invite(sam, { email: "New@Example.com", installRole: "member", bundle: s.bundle, bundleRole: "viewer" });
      expect(invited.member.email).toBe("new@example.com");
      expect((await s.core.bundleMembers(ana, s.bundle)).members.find((m) => m.email === "new@example.com")?.role).toBe("viewer");
      expect((await s.core.auditLog(sam)).entries.slice(0, 2).map((x) => x.action)).toEqual(["bundle_role", "invited"]);
      expect((await refused(s.core.invite(sam, { email: "new@example.com", installRole: "member" }))).message).toContain("already a member");
    });

    it("each role can use only its own member actions; no role means the same refusal as a missing bundle (A4)", async () => {
      const s = await setup(make);
      for (const who of [bo, cy]) expect((await refused(s.core.bundleMembers(who, s.bundle))).code).toBe("read_only");
      for (const who of [dan]) {
        const there = await refused(s.core.setBundleRole(who, s.bundle, dan.email, "admin"));
        const notThere = await refused(s.core.setBundleRole(who, "memory:nope", dan.email, "admin"));
        expect([there.code, there.message]).toEqual([notThere.code, notThere.message]);
        expect(there.code).toBe("no_access");
      }
      expect((await refused(s.core.bundleMembers(eve, s.bundle))).code).toBe("not_a_member");
      // Install admins manage any bundle's members without reading it (D31).
      expect((await s.core.bundleMembers(sam, s.bundle)).members.length).toBe(3);
      expect((await refused(s.core.read(sam, s.bundle, "memory/index.md"))).code).toBe("no_access");
      // Install-level actions are install admins' only.
      for (const who of [ana, bo, cy, dan]) {
        expect((await refused(s.core.installMembers(who))).code).toBe("read_only");
        expect((await refused(s.core.allBundles(who))).code).toBe("read_only");
        expect((await refused(s.core.auditLog(who))).code).toBe("read_only");
        expect((await refused(s.core.createBundle(who, { name: "X", description: "x", audience: "x", firstAdmin: who.email }))).code).toBe("read_only");
      }
    });

    it("personal bundles: only install admins give access; the owner can't share; grants are in the audit log, not the bundle's history (D37)", async () => {
      const s = await setup(make);
      expect((await refused(s.core.setBundleRole(ana, s.personal, bo.email, "viewer"))).message).toContain("Only an install admin");
      await s.core.setBundleRole(sam, s.personal, sam.email, "viewer");
      expect((await s.core.read(sam, s.personal, "memory/index.md").catch((err: { code: string }) => err.code))).toBe("not_found"); // sam can read now; it is just empty
      const [grant] = (await s.core.auditLog(sam)).entries;
      expect(grant).toMatchObject({ action: "bundle_role", subject: sam.email, personal: true, role: "viewer" });
      expect((await s.core.changes(ana, { bundles: [s.personal] })).changes).toEqual([]);
      expect((await refused(s.core.setBundleRole(sam, s.personal, ana.email, "viewer"))).message).toContain("always keeps Admin");
      const owner = (await s.core.bundleMembers(sam, s.personal)).members.find((m) => m.email === ana.email)!;
      expect((await refused(s.core.removeFromBundle(sam, s.personal, owner.id))).message).toContain("owner can't be removed");
    });

    it("never leaves a bundle or the install without an admin", async () => {
      const s = await setup(make);
      const ana$ = (await s.core.bundleMembers(ana, s.bundle)).members.find((m) => m.email === ana.email)!;
      expect((await refused(s.core.setBundleRole(ana, s.bundle, ana.email, "viewer"))).message).toContain("at least one admin");
      expect((await refused(s.core.removeFromBundle(ana, s.bundle, ana$.id))).message).toContain("at least one admin");
      const sam$ = (await s.core.installMembers(sam)).find((m) => m.email === sam.email)!;
      expect((await refused(s.core.setInstallRole(sam, sam$.id, "member"))).message).toContain("at least one install admin");
      expect((await refused(s.core.removeFromInstall(sam, sam$.id))).message).toContain("can't remove yourself");
      const dan$ = (await s.core.installMembers(sam)).find((m) => m.email === dan.email)!;
      await s.core.setInstallRole(sam, dan$.id, "admin");
      await s.core.setInstallRole(sam, sam$.id, "member"); // another admin now exists
      expect(await s.core.installRole(sam)).toBe("member");
    });

    it("removing someone from the install takes every role and ends their sessions at once; their personal bundle stays", async () => {
      const s = await setup(make);
      const ana$ = (await s.core.installMembers(sam)).find((m) => m.email === ana.email)!;
      await s.core.setBundleRole(sam, s.bundle, bo.email, "admin"); // so the bundle keeps an admin
      revoked.length = 0;
      expect(await s.core.removeFromInstall(sam, ana$.id)).toEqual({ email: ana.email, sessionsEnded: 2 });
      expect(revoked).toEqual([ana.email]);
      const sam$ = (await s.core.installMembers(sam)).find((m) => m.email === sam.email)!;
      expect((await refused(s.core.removeFromInstall(sam, sam$.id))).message).toContain("can't remove yourself");
      expect((await refused(s.core.admit(ana))).code).toBe("not_a_member");
      expect((await s.core.allBundles(sam)).some((b) => b.bundle.id === s.personal)).toBe(true);
      expect((await s.core.auditLog(sam)).entries[0]).toMatchObject({ action: "removed_from_install", subject: ana.email });
    });

    it("creates a bundle with unique names; its first admin must be a member; the creator reads it only by choosing themselves", async () => {
      const s = await setup(make);
      const made = await s.core.createBundle(sam, { name: `Product ${s.suffix}`, description: "Roadmap.", audience: "Product", firstAdmin: bo.email });
      expect((await s.core.bundleMembers(sam, made.bundle.id)).members).toEqual([expect.objectContaining({ email: bo.email, role: "admin" })]);
      expect((await refused(s.core.read(sam, made.bundle.id, "memory/index.md"))).code).toBe("no_access");
      expect((await s.core.changes(bo, { bundles: [made.bundle.id] })).changes.map((c) => c.meta.summary)).toEqual(["members: bo@example.com is now Admin"]);
      expect((await refused(s.core.createBundle(sam, { name: `product ${s.suffix}`.toUpperCase(), description: "x", audience: "x", firstAdmin: bo.email }))).message).toContain("already a memory bank");
      expect((await refused(s.core.createBundle(sam, { name: `Other ${s.suffix}`, description: "x", audience: "x", firstAdmin: "stranger@example.com" }))).message).toContain("isn't a member");
      const log = (await s.core.auditLog(sam)).entries;
      expect(log.slice(0, 2).map((x) => x.action)).toEqual(["bundle_role", "bundle_created"]);
    });

    it("writes the audit entry before the change, and notes a change that failed", async () => {
      const s = await setup(make);
      const setRole = s.permissions.setRole.bind(s.permissions);
      s.permissions.setRole = async () => {
        throw new AdapterError("unavailable", "registry down");
      };
      expect((await refused(s.core.setBundleRole(ana, s.bundle, dan.email, "viewer"))).code).toBe("unavailable");
      s.permissions.setRole = setRole;
      const [failed, intended] = (await s.core.auditLog(sam)).entries;
      expect(intended).toMatchObject({ action: "bundle_role", subject: dan.email, failedOf: null });
      expect(failed).toMatchObject({ action: "bundle_role", subject: dan.email, failedOf: intended!.id });

      // If the audit log can't be written, nothing changes.
      const record = s.audit.record.bind(s.audit);
      s.audit.record = async () => {
        throw new AdapterError("unavailable", "audit down");
      };
      expect((await refused(s.core.setBundleRole(ana, s.bundle, dan.email, "viewer"))).code).toBe("unavailable");
      s.audit.record = record;
      expect((await s.core.bundleMembers(ana, s.bundle)).members.map((m) => m.email)).not.toContain(dan.email);
    });
  });
}
