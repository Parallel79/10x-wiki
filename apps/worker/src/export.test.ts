/**
 * S7 (gate A5) through core, on both adapter sets: the in-memory adapters,
 * and the Cloudflare ones (Artifacts on its local simulator, the member
 * registry and its audit log in a Durable Object). Same tests, both pass.
 *
 * - Only install admins download, get a clone link or restore; everyone
 *   else is refused by core (A4 style: a bundle they can't see stays unseen).
 * - The download holds every bundle, personal ones included, with the
 *   manifest and the audit log, and it is in the audit log first.
 * - A bundle restores from that zip into an empty install: same files, one
 *   change, roles back for members, the rest listed.
 * - The clone link is read-only and gives git the whole history.
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions } from "@10x-wiki/adapter-member-registry";
import { CLONE_SECONDS, createCore, PERSONAL, type Core, type Principal, type RestoreArchive } from "@10x-wiki/core";
import { openZip, openUpload, zipStream } from "@10x-wiki/surface-web";
import { INSTALL, type Audit, type BundleInfo, type Identity, type Permissions, type Storage, type StorageContext } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin, no bundle role
const ana = person("ana"); // admin of the shared bundle
const bo = person("bo"); // contributor
const cy = person("cy"); // viewer
const dan = person("dan"); // install member, no role
const eve = person("eve"); // not a member
const ai = { trigger: "ai" } as const;

const identity: Identity = {
  provider: "test",
  signInUrl: () => "",
  completeSignIn: async () => ana,
  principal: () => null,
  revoke: async () => 0,
  storageCredential: async () => null,
};

/**
 * Storage as one install sees it: only the bundles made through it. The
 * Artifacts simulator keeps every test's repos in one namespace, so this is
 * what makes the target of a restore an empty install on Artifacts too.
 */
function scoped(inner: Storage): Storage {
  const mine = new Set<string>();
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === "listBundles") return async (ctx: StorageContext) => (await target.listBundles(ctx)).filter((b) => mine.has(b.id));
      if (prop === "createBundle")
        return async (ctx: StorageContext, b: Parameters<Storage["createBundle"]>[1]) => {
          const made = await target.createBundle(ctx, b);
          mine.add(made.id);
          return made;
        };
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

type Made = { storage: Storage; permissions: Permissions; audit: Audit; search: ReturnType<typeof durableSearch>; coordination: ReturnType<typeof durableCoordination> };
type Adapters = () => Made;
const adapters: [string, Adapters][] = [
  ["memory", () => ({ storage: new MemoryStorage(), permissions: new MemoryPermissions(), audit: new MemoryAudit(), search: new MemorySearch(), coordination: new MemoryCoordination() })],
  [
    "artifacts + durable objects + member registry",
    () => ({
      storage: scoped(new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES })),
      permissions: registryPermissions(e.MEMBERS, ""),
      audit: registryAudit(e.MEMBERS),
      search: durableSearch(e.SEARCH),
      coordination: durableCoordination(e.LOCKS),
    }),
  ],
];

let clock = Date.parse("2026-12-05T09:00:00Z");
const now = () => new Date(clock);

async function install(make: Adapters) {
  const a = make();
  const core: Core = createCore({ version: "test", identity, ...a, now });
  return { ...a, core };
}

async function sourceInstall(make: Adapters) {
  const s = await install(make);
  const ctx = { principal: sam, credential: null };
  await s.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  const leadership = (await s.storage.createBundle(ctx, { name: "Leadership", description: "Decisions", audience: "Leadership team" })).id;
  const board = (await s.storage.createBundle(ctx, { name: "Board", description: "Board only", audience: "Board" })).id;
  await s.permissions.setRole(ctx, leadership, ana.email, "admin");
  await s.permissions.setRole(ctx, leadership, bo.email, "contributor");
  await s.permissions.setRole(ctx, leadership, cy.email, "viewer");
  await s.permissions.setRole(ctx, board, ana.email, "admin");
  await s.permissions.setRole(ctx, INSTALL, dan.email, "member");
  await s.core.save(bo, { bundle: leadership, summary: "sync: board call", sourceId: "doc:call-1", changes: [{ path: "raw/2026-12-04-call.md", content: "Transcript: we agreed the plan.\n", baseRevision: null }, { path: "memory/plan.md", content: page("Plan", "We agreed the plan.", ["raw/2026-12-04-call.md"]), baseRevision: null }] }, ai);
  await s.core.save(bo, { bundle: leadership, summary: "save: pricing", changes: [{ path: "memory/pricing.md", content: page("Pricing", "Per seat, **monthly**. Unicode ✓  ."), baseRevision: null }, { path: "memory/people/ana.md", content: page("Ana", "Runs leadership."), baseRevision: null }] }, ai);
  await s.core.save(ana, { bundle: board, summary: "save: minutes", changes: [{ path: "memory/minutes.md", content: page("Minutes", "Board minutes."), baseRevision: null }] }, ai);
  const personal = (await s.core.listBundles(ana)).find((b) => b.personal)!.id; // ana's personal bundle
  await s.core.save(ana, { bundle: personal, summary: "save: my notes", changes: [{ path: "memory/notes.md", content: page("My notes", "Private thoughts.") , baseRevision: null }] }, ai);
  return { ...s, leadership, board, personal };
}

const page = (title: string, body: string, sources = ["session:2026-12-04"]) =>
  `---\ntype: reference\ntitle: "${title}"\ndescription: "About ${title.toLowerCase()}."\nsources:\n${sources.map((x) => `  - ${x}`).join("\n")}\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n\n${body}\n`;

async function refused(promise: Promise<unknown>, code?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err as { name?: string; code?: string; message?: string },
  );
  expect(error, "expected a refusal").not.toBeNull();
  expect(error!.name).toBe("Refused");
  if (code) expect(error!.code).toBe(code);
  return error!;
}

/** Downloads everything as zip bytes, the way the web app does. */
async function downloadZip(core: Core, who: Principal): Promise<Uint8Array> {
  const d = await core.downloadEverything(who);
  return new Uint8Array(await new Response(zipStream(d.entries, now())).arrayBuffer());
}

function archiveOf(bytes: Uint8Array): RestoreArchive {
  const opened = openUpload(bytes);
  if ("problem" in opened) throw new Error(opened.problem);
  return opened.archive;
}

/** A RestoreArchive from plain files, for hand-made (hostile) archives. */
function archive(files: Record<string, string>): RestoreArchive {
  return { files: Object.entries(files).map(([path, text]) => ({ path, size: new TextEncoder().encode(text).length })), text: async (p) => files[p]! };
}

const manifest = (bundles: object[], extra: object = {}) => JSON.stringify({ format: "10x-wiki-export", formatVersion: 1, exportedAt: "2026-12-05T09:00:00.000Z", bundles, ...extra });

for (const [name, make] of adapters) {
  describe(`S7 export: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
      clock = Date.parse("2026-12-05T09:00:00Z");
    });

    it("only install admins download, see the last download, get a clone link or restore", async () => {
      const s = await sourceInstall(make);
      for (const who of [ana, bo, cy, dan]) {
        expect((await refused(s.core.downloadEverything(who), "read_only")).message).toBe("Only an install admin can do that.");
        await refused(s.core.lastDownload(who), "read_only");
        await refused(s.core.downloadReminder(who), "read_only");
        await refused(s.core.cloneLink(who, s.leadership), "read_only");
        await refused(s.core.restoreBundle(who, archive({}), null), "read_only");
      }
      await refused(s.core.downloadEverything(eve), "not_a_member");
      await refused(s.core.cloneLink(eve, s.leadership), "not_a_member");
      await refused(s.core.restoreBundle(eve, archive({}), null), "not_a_member");
      // Nothing above was recorded: refusals come before the audit entry.
      expect((await s.core.auditLog(sam, { actions: ["downloaded", "clone_link", "restored"] })).entries).toEqual([]);
    });

    it("downloads every bundle, personal ones included, with the manifest and the audit log, recorded first", async () => {
      const s = await sourceInstall(make);
      const bytes = await downloadZip(s.core, sam);
      const zip = openZip(bytes, { entries: 1000 });
      const paths = zip.files.map((f) => f.path);
      expect(paths.slice(0, 2)).toEqual(["README.txt", "manifest.json"]);
      expect(paths[paths.length - 1]).toBe("audit-log.json");
      const m = JSON.parse(await zip.text("manifest.json"));
      expect(m).toMatchObject({ format: "10x-wiki-export", formatVersion: 1, version: "test", exportedBy: sam.email });
      const byName = Object.fromEntries(m.bundles.map((b: { name: string }) => [b.name, b]));
      expect(Object.keys(byName).sort()).toEqual(["Board", "Leadership", `Personal (${ana.email})`]);
      expect(byName.Leadership).toMatchObject({ folder: "bundles/leadership", description: "Decisions", audience: "Leadership team", owner: sam.id, personal: false });
      expect(byName.Leadership.members).toEqual([
        { email: ana.email, role: "admin" },
        { email: bo.email, role: "contributor" },
        { email: cy.email, role: "viewer" },
      ]);
      const mine = byName[`Personal (${ana.email})`];
      expect(mine).toMatchObject({ personal: true, owner: ana.id, folder: "bundles/personal-ana-example-com" });
      expect(mine.description).toBe(PERSONAL.description);
      expect(m.installMembers.map((x: { email: string }) => x.email)).toEqual(expect.arrayContaining([sam.email, dan.email, ana.email]));

      // Every current file of every bundle, byte for byte.
      for (const [bundle, folder] of [[s.leadership, "bundles/leadership"], [s.board, "bundles/board"], [s.personal, mine.folder]] as const) {
        const exp = await s.storage.export({ principal: sam, credential: null }, bundle);
        const want: [string, string][] = [];
        for await (const f of exp.files()) want.push([`${folder}/${f.path}`, f.content]);
        expect(want.length).toBeGreaterThan(2);
        for (const [path, content] of want) expect(await zip.text(path)).toBe(content);
        expect(paths.filter((p) => p.startsWith(`${folder}/`)).sort()).toEqual(want.map(([p]) => p).sort());
        expect(byName[(await s.storage.listBundles({ principal: sam, credential: null })).find((b) => b.id === bundle)!.name].at).toBe(exp.at);
      }
      expect(await zip.text("bundles/leadership/raw/2026-12-04-call.md")).toBe("Transcript: we agreed the plan.\n");

      // The audit log is in the zip, and holds this download.
      const log = JSON.parse(await zip.text("audit-log.json")).entries;
      expect(log[0]).toMatchObject({ action: "downloaded", actor: sam.email, failedOf: null });
      expect(await s.core.lastDownload(sam)).toEqual({ time: "2026-12-05T09:00:00.000Z", by: sam.email });
      // Downloading gives no role on any bundle (D31).
      await refused(s.core.read(sam, s.leadership, "memory/plan.md"), "no_access");
    });

    it("a download that stops part-way is noted in the audit log and doesn't count as the last one", async () => {
      const s = await sourceInstall(make);
      await downloadZip(s.core, sam);
      clock += 3 * 24 * 3600 * 1000;
      const d = await s.core.downloadEverything(sam);
      const it = d.entries[Symbol.asyncIterator]();
      await it.next(); // README
      await it.return!(undefined); // the person cancels
      const log = (await s.core.auditLog(sam, { actions: ["downloaded"] })).entries;
      expect(log.map((x) => [x.time, x.failedOf !== null])).toEqual([
        ["2026-12-08T09:00:00.000Z", true],
        ["2026-12-08T09:00:00.000Z", false],
        ["2026-12-05T09:00:00.000Z", false],
      ]);
      expect(log[0]!.failedOf).toBe(log[1]!.id);
      expect((await s.core.lastDownload(sam))!.time).toBe("2026-12-05T09:00:00.000Z");
    });

    it("reminds install admins after seven days, and when there was never a download", async () => {
      const s = await sourceInstall(make);
      expect(await s.core.downloadReminder(sam)).toEqual({ last: null, days: null });
      await downloadZip(s.core, sam);
      expect(await s.core.downloadReminder(sam)).toBeNull();
      clock += 6 * 24 * 3600 * 1000;
      expect(await s.core.downloadReminder(sam)).toBeNull();
      clock += 1 * 24 * 3600 * 1000;
      expect(await s.core.downloadReminder(sam)).toEqual({ last: { time: "2026-12-05T09:00:00.000Z", by: sam.email }, days: 7 });
    });

    it("gate A5: a bundle restores from the download into an empty install, as one change, with roles for members", async () => {
      const s = await sourceInstall(make);
      const bytes = await downloadZip(s.core, sam);
      const want = new Map<string, string>();
      for await (const f of (await s.storage.export({ principal: sam, credential: null }, s.leadership)).files()) want.set(f.path, f.content);

      if (name !== "memory") await reset(); // the target is another, empty install
      const t = await install(make);
      const tctx = { principal: sam, credential: null };
      await t.permissions.setRole(tctx, INSTALL, sam.email, "admin");
      await t.permissions.setRole(tctx, INSTALL, bo.email, "member"); // bo is here; ana and cy aren't
      expect(await t.core.allBundles(sam)).toEqual([]);

      const choose = await t.core.restoreBundle(sam, archiveOf(bytes), null);
      expect(choose.kind).toBe("choose");
      if (choose.kind !== "choose") return;
      expect(choose.bundles.map((b) => b.name).sort()).toEqual(["Board", "Leadership", `Personal (${ana.email})`]);

      const r = await t.core.restoreBundle(sam, archiveOf(bytes), "bundles/leadership");
      expect(r.kind).toBe("restored");
      if (r.kind !== "restored") return;
      expect(r).toMatchObject({ renamedFrom: null, pages: 3, sources: 1, contentWritten: true });
      expect(r.bundle).toMatchObject({ name: "Leadership", description: "Decisions", audience: "Leadership team", personal: false });
      expect(r.roles).toEqual([{ email: bo.email, role: "contributor" }]);
      expect(r.skipped).toEqual([
        { email: ana.email, role: "admin" },
        { email: cy.email, role: "viewer" },
      ]);

      // The same files: pages and sources byte for byte; the index rebuilt to the same. The log
      // starts again with the restore, and the zip's log is kept as a source (AI-L3): its
      // lines would otherwise read as if 10x Wiki wrote them here.
      const got = new Map<string, string>();
      for await (const f of (await t.storage.export(tctx, r.bundle.id)).files()) got.set(f.path, f.content);
      expect([...got.keys()].sort()).toEqual([...want.keys(), "raw/restored-log-2026-12-05.md"].sort());
      for (const [path, content] of want) {
        if (path === "memory/log.md") continue;
        expect(got.get(path), path).toBe(content);
      }
      expect(got.get("raw/restored-log-2026-12-05.md")).toBe(want.get("memory/log.md"));
      const log = got.get("memory/log.md")!;
      expect(log.split("\n").filter((l) => l.startsWith("- "))).toEqual([
        `- **members** roles restored for ${bo.email} as contributor: membership changed (sam)`,
        "- **restore** from a download of 2026-12-05: 3 pages, 1 source (sam)",
      ]);

      // One change for the content, then one line for the roles; bo reads and searches it; sam has no role (D31).
      const history = await t.core.changes(bo, { bundles: [r.bundle.id] });
      expect(history.changes.map((c) => c.meta.summary)).toEqual([`members: roles restored for ${bo.email} as contributor`, "restore: from a download of 2026-12-05"]);
      expect(history.changes[1]!.paths).toEqual([...want.keys(), "raw/restored-log-2026-12-05.md"].sort());
      expect((await t.core.read(bo, r.bundle.id, "memory/pricing.md")).content).toBe(want.get("memory/pricing.md"));
      expect((await t.core.search(bo, "monthly")).map((h) => h.path)).toEqual(["memory/pricing.md"]);
      await refused(t.core.read(sam, r.bundle.id, "memory/plan.md"), "no_access");

      // Recorded: the restore, then the role.
      const audit = (await t.core.auditLog(sam)).entries;
      expect(audit.map((x) => [x.action, x.bundleName, x.subject])).toEqual([
        ["bundle_role", "Leadership", bo.email],
        ["restored", "Leadership", null],
      ]);

      // Restoring the same bundle again: a new bundle with a dated name, nothing existing touched.
      const again = await t.core.restoreBundle(sam, archiveOf(bytes), "bundles/leadership");
      if (again.kind !== "restored") throw new Error("expected a restore");
      expect(again.bundle.name).toBe("Leadership (restored 5 Dec 2026)");
      expect(again.renamedFrom).toBe("Leadership");
      expect(again.bundle.id).not.toBe(r.bundle.id);
      expect((await t.core.changes(bo, { bundles: [r.bundle.id] })).changes).toHaveLength(2);
    });

    it("a personal bundle restores as personal with its owner; access to it is recorded as personal", async () => {
      const s = await sourceInstall(make);
      const bytes = await downloadZip(s.core, sam);
      if (name !== "memory") await reset();
      const t = await install(make);
      const tctx = { principal: sam, credential: null };
      await t.permissions.setRole(tctx, INSTALL, sam.email, "admin");
      await t.permissions.setRole(tctx, INSTALL, ana.email, "member");
      const r = await t.core.restoreBundle(sam, archiveOf(bytes), "bundles/personal-ana-example-com");
      if (r.kind !== "restored") throw new Error("expected a restore");
      expect(r.bundle).toMatchObject({ personal: true, owner: ana.id });
      expect(r.roles).toEqual([{ email: ana.email, role: "admin" }]);
      // It is ana's personal bundle here: she sees it as hers, with the personal wording, and no second one is made.
      const hers = (await t.core.listBundles(ana)).filter((b) => b.personal);
      expect(hers.map((b) => b.id)).toEqual([r.bundle.id]);
      expect(hers[0]!.description).toBe(PERSONAL.description);
      expect((await t.core.read(ana, r.bundle.id, "memory/notes.md")).content).toContain("Private thoughts.");
      const audit = (await t.core.auditLog(sam)).entries;
      expect(audit.every((x) => x.personal)).toBe(true);
      expect(audit.find((x) => x.action === "restored")?.subject).toBe(ana.email); // whose notes they are
      // Personal: no membership line in its history (D37), only the restore.
      expect((await t.core.changes(ana, { bundles: [r.bundle.id] })).changes.map((c) => c.meta.summary)).toEqual(["restore: from a download of 2026-12-05"]);
    });

    it("refuses a personal bundle whose owner isn't a member now, and creates nothing (review AZ3)", async () => {
      const s = await sourceInstall(make);
      const bytes = await downloadZip(s.core, sam);
      if (name !== "memory") await reset();
      const t = await install(make);
      const tctx = { principal: sam, credential: null };
      await t.permissions.setRole(tctx, INSTALL, sam.email, "admin");
      const before = (await t.storage.listBundles(tctx)).length;
      const err = await refused(t.core.restoreBundle(sam, archiveOf(bytes), "bundles/personal-ana-example-com"), "bad_format");
      expect(err.message).toContain(`personal memory bank of ${ana.email}, who isn't a member`);
      expect((await t.storage.listBundles(tctx)).length).toBe(before);
      // Once invited, the same restore works, and it is hers.
      await t.permissions.setRole(tctx, INSTALL, ana.email, "member");
      const r = await t.core.restoreBundle(sam, archiveOf(bytes), "bundles/personal-ana-example-com");
      expect(r.kind === "restored" && r.bundle.owner).toBe(ana.id);
    });

    it("refuses a malformed or hostile archive in plain words, and creates nothing", async () => {
      const s = await install(make);
      const ctx = { principal: sam, credential: null };
      await s.permissions.setRole(ctx, INSTALL, sam.email, "admin");
      const one = (files: Record<string, string>, extra: object = {}) =>
        archive({ "manifest.json": manifest([{ folder: "bundles/a", name: "A", description: "", audience: "", owner: sam.id, personal: false, members: [] }], extra), ...files });
      const cases: [string, RestoreArchive, RegExp][] = [
        ["no manifest", archive({ "bundles/a/memory/x.md": page("X", "x") }), /no manifest\.json/],
        ["not ours", archive({ "manifest.json": JSON.stringify({ hello: 1 }) }), /wasn't made by 10x Wiki/],
        ["damaged manifest", archive({ "manifest.json": "{nope" }), /damaged/],
        ["newer format", archive({ "manifest.json": manifest([], { formatVersion: 2 }) }), /newer version/],
        ["a folder outside bundles/", archive({ "manifest.json": manifest([{ folder: "../etc", name: "A", members: [] }]) }), /can't read/],
        ["a file outside memory/ and raw/", one({ "bundles/a/secrets.txt": "x" }), /Pages go under memory\/ and sources under raw\//],
        ["a hidden file", one({ "bundles/a/memory/.env": "x" }), /hidden files/],
        ["an oversized page", one({ "bundles/a/memory/big.md": page("Big", "x".repeat(300 * 1024)) }), /too large/],
        ["a page breaking the page rules", one({ "bundles/a/memory/bad.md": "no frontmatter here" }), /don't follow the page rules[\s\S]*frontmatter/],
        ["a page citing a missing source", one({ "bundles/a/memory/p.md": page("P", "x", ["raw/missing.md"]) }), /aren't in the zip/],
        ["a lying size", { ...one({ "bundles/a/memory/x.md": page("X", "x") }), text: async () => { throw new Error("it unpacks to more than it says. It looks like a zip bomb."); } }, /zip bomb/],
      ];
      for (const [label, a, why] of cases) {
        const err = await refused(s.core.restoreBundle(sam, a, null), "bad_format");
        expect(err.message, label).toMatch(why);
      }
      const many: Record<string, string> = {};
      for (let i = 0; i < 5001; i++) many[`bundles/a/raw/f${i}.md`] = "x";
      expect((await refused(s.core.restoreBundle(sam, one(many), null))).message).toMatch(/at most 5000/);
      expect(await s.core.allBundles(sam)).toEqual([]);
      expect((await s.core.auditLog(sam)).entries).toEqual([]);
    });

    it("the clone link is install admins only, recorded first, read-only and gives the whole history", async () => {
      const s = await sourceInstall(make);
      if (!s.storage.capabilities.clones) {
        expect((await refused(s.core.cloneLink(sam, s.leadership), "bad_format")).message).toMatch(/no history/);
        return;
      }
      await refused(s.core.cloneLink(sam, "artifacts:b-doesnotexist00"), "not_found");
      const link = await s.core.cloneLink(sam, s.leadership);
      expect(link.bundle.name).toBe("Leadership");
      // Ten minutes (review ID7), by the store's own clock.
      expect(Date.parse(link.expiresAt) - Date.now()).toBeLessThanOrEqual((CLONE_SECONDS + 100) * 1000);
      expect(Date.parse(link.expiresAt) - Date.now()).toBeGreaterThan((CLONE_SECONDS - 100) * 1000);
      const audit = (await s.core.auditLog(sam, { actions: ["clone_link"] })).entries;
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ action: "clone_link", bundleName: "Leadership", scope: s.leadership, personal: false, actor: sam.email });
      expect(JSON.stringify(audit)).not.toContain(link.token);

      // git's first request for a clone: the refs, with the history's head.
      const head = (await s.core.changes(bo, { bundles: [s.leadership], limit: 1 })).changes[0]!.id;
      const refs = await fetch(`${link.remote}/info/refs?service=git-upload-pack`, { headers: { authorization: `Bearer ${link.token}` } });
      expect(refs.status).toBe(200);
      expect(new TextDecoder().decode(await refs.arrayBuffer())).toContain(head);
      // Without the token, nothing.
      expect((await fetch(`${link.remote}/info/refs?service=git-upload-pack`)).status).toBeGreaterThanOrEqual(400);
      // Read-only: a push is refused.
      const push = await fetch(`${link.remote}/info/refs?service=git-receive-pack`, { headers: { authorization: `Bearer ${link.token}` } });
      expect(push.status).toBeGreaterThanOrEqual(400);
    });
  });
}

describe("restore needs a plain bundle store", () => {
  it("nothing is created when the manifest lists no bundles", async () => {
    const s = await install(adapters[0]![1]);
    await s.permissions.setRole({ principal: sam, credential: null }, INSTALL, sam.email, "admin");
    expect((await refused(s.core.restoreBundle(sam, archive({ "manifest.json": manifest([]) }), null), "bad_format")).message).toMatch(/holds no memory banks/);
    const listed: BundleInfo[] = await s.storage.listBundles({ principal: sam, credential: null });
    expect(listed).toEqual([]);
  });
});
