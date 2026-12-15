/**
 * The skills bank, stage SK1 (docs/SKILLS-BANK.md 7; D131–D138), through
 * core on both adapter sets: the in-memory adapters, and the Cloudflare
 * ones (Artifacts on its local simulator, search and locks in Durable
 * Objects, the member registry and its settings).
 *
 * SKT1 kind, SKT2 one per install, SKT3 every member reads, SKT4 drafts are
 * private, SKT5 generic paths closed, SKT6 undo can't publish, SKT7 format
 * errors through saveDraft, SKT15 generated files, SKT18 reach. The format
 * rules themselves (SKT7, SKT8) are in packages/core/src/skill-format.test.ts.
 *
 * Publishing is SK2. Here a publish is made as SK2 will make it: a change
 * of kind "publish" straight to storage, which also drops CATALOG.md so the
 * catalog must be rebuilt from history (SKT15).
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { CATALOG, Refused, RESOLVER, SKILLS_BANK_KEY, SKILLS_LOG, createCore, type Principal, type SkillFile } from "@10x-wiki/core";
import { INSTALL, type Audit, type Identity, type Permissions, type Reach, type Search, type Settings, type Storage } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin; makes the bank and is its first admin
const ana = person("ana"); // contributor in the bank
const cy = person("cy"); // another contributor
const bo = person("bo"); // install member, no role in the bank
const ivy = person("ivy"); // install admin, no role in the bank (D31)
const zed = person("zed"); // not a member
const ai = { trigger: "ai" } as const;
const web = { trigger: "web" } as const;
const identity = { storageCredential: async () => null } as unknown as Identity;
const reached = (p: Principal, reach: Reach): Principal => ({ ...p, reach });

type Adapters = () => { storage: Storage; permissions: Permissions; audit: Audit; settings: Settings; search: Search; coordination: ReturnType<typeof durableCoordination> | MemoryCoordination };
const adapters: [string, Adapters][] = [
  ["memory", () => ({ storage: new MemoryStorage(), permissions: new MemoryPermissions(), audit: new MemoryAudit(), settings: new MemorySettings(), search: new MemorySearch(), coordination: new MemoryCoordination() })],
  [
    "artifacts + durable objects + member registry",
    () => ({
      storage: new ArtifactsStorage({ artifacts: e.ARTIFACTS, changes: e.CHANGES }),
      permissions: registryPermissions(e.MEMBERS, ""),
      audit: registryAudit(e.MEMBERS),
      settings: registrySettings(e.MEMBERS),
      search: durableSearch(e.SEARCH),
      coordination: durableCoordination(e.LOCKS),
    }),
  ],
];

const SECRET = "DRAFT-ONLY-TEXT-41c9"; // in drafts only: must never reach a viewer
const skillMd = (name: string, o: { owner?: string; body?: string } = {}) =>
  `---
name: ${name}
description: "Reviews this week's pipeline. Use when someone asks for a pipeline review."
metadata:
  use_when: "Someone asks for a pipeline review or a forecast check."
  dont_use_when: "A question about one deal."
  owner: "${o.owner ?? "ana@example.com"}"
---

${o.body ?? `# ${name}\n\n1. Read the pipeline page.\n`}`;
const files = (name: string, o: { owner?: string; body?: string } = {}): SkillFile[] => [{ path: "SKILL.md", content: skillMd(name, o) }];

let run = 0;
async function install(make: Adapters) {
  const a = make();
  const core = createCore({ version: "t", identity, ...a, now: () => new Date("2026-12-14T10:00:00Z") });
  const ctx = { principal: sam, credential: null };
  const suffix = `${++run}-${Math.random().toString(36).slice(2, 6)}`; // repos outlive a test on the simulator
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  await a.permissions.setRole(ctx, INSTALL, ivy.email, "admin");
  for (const who of [ana, cy, bo]) await a.permissions.setRole(ctx, INSTALL, who.email, "member");
  const ops = (await core.createBundle(sam, { name: `Ops ${suffix}`, description: "Day-to-day running.", audience: "Staff", firstAdmin: sam.email })).bundle.id;
  await core.save(sam, { bundle: ops, summary: "save: rota", changes: [{ path: "memory/rota.md", content: "---\ntype: reference\ntitle: Rota\ndescription: Who works when.\n---\n\n# Rota\n" }] }, web);
  const { bundle } = await core.createSkillsBank(sam);
  const bank = bundle.id;
  await core.setBundleRole(sam, bank, ana.email, "contributor");
  await core.setBundleRole(sam, bank, cy.email, "contributor");
  /** A publish as SK2 makes it: skills/<name>/ written in a change of kind "publish". */
  const publish = async (name: string, content = skillMd(name)) => {
    const sctx = { principal: sam, credential: null };
    const existing = await a.storage.read(sctx, bank, `skills/${name}/SKILL.md`);
    const catalog = await a.storage.read(sctx, bank, CATALOG);
    return a.storage.applyChange(sctx, bank, {
      edits: [{ path: `skills/${name}/SKILL.md`, content, baseRevision: existing?.revision ?? null }, ...(catalog ? [{ path: CATALOG, delete: true as const, baseRevision: catalog.revision }] : [])],
      meta: { actor: sam.id, onBehalfOf: null, trigger: "web", time: "2026-12-14T10:00:00.000Z", sourceId: null, summary: `publish ${name}`, kind: "publish" },
    });
  };
  const file = async (path: string) => (await a.storage.read(ctx, bank, path))?.content ?? null;
  return { ...a, core, ctx, ops, bank, bundle, publish, file, suffix };
}

async function refusal(p: Promise<unknown>): Promise<Refused> {
  try {
    await p;
  } catch (error) {
    if (error instanceof Refused) return error;
    throw error;
  }
  throw new Error("expected a refusal");
}

for (const [name, make] of adapters) {
  describe(`skills bank: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("SKT1: the bank lists with kind skills, a memory bank with none; settings name it", async () => {
      const s = await install(make);
      const all = await s.storage.listBundles(s.ctx);
      expect(all.find((b) => b.id === s.bank)?.kind).toBe("skills");
      expect(all.find((b) => b.id === s.ops)).not.toHaveProperty("kind");
      expect((await s.settings.all(s.ctx))[SKILLS_BANK_KEY]).toBe(s.bank);
      // Its first admin, and a membership line in its own log at the root: no memory/ files there.
      expect((await s.core.bundleMembers(sam, s.bank)).members.find((m) => m.email === sam.email)?.role).toBe("admin");
      expect(await s.file(SKILLS_LOG)).toContain("ana@example.com is now Contributor");
      expect((await s.storage.list(s.ctx, s.bank, "memory/")).length).toBe(0);
      expect(await s.file(CATALOG)).toContain("No skills are published yet.");
      expect(await s.file(RESOLVER)).toContain("No skills are published yet.");
      // The audit log has it, as for any bundle.
      expect((await s.core.auditLog(sam)).entries.some((x) => x.action === "bundle_created" && x.bundleName === s.bundle.name)).toBe(true);
    });

    it("SKT2: a second skills bank is refused, by any install admin; only install admins make one", async () => {
      const s = await install(make);
      expect((await refusal(s.core.createSkillsBank(sam))).message).toMatch(/already has a skills bank/);
      expect((await refusal(s.core.createSkillsBank(ivy))).message).toMatch(/already has a skills bank/);
      // A fresh core (a new request) reads the same from settings.
      const fresh = createCore({ version: "t", identity, ...s });
      expect((await refusal(fresh.createSkillsBank(ivy))).message).toMatch(/already has a skills bank/);
      expect((await refusal(fresh.createSkillsBank(ana))).code).toBe("read_only");
      expect((await s.storage.listBundles(s.ctx)).filter((b) => b.kind === "skills" && b.id === s.bank)).toHaveLength(1);
    });

    it("SKT3: every install member reads published skills with no role; a non-member gets not_a_member and nothing", async () => {
      const s = await install(make);
      await s.publish("weekly-pipeline-review");
      for (const who of [bo, ivy, ana, sam]) {
        const list = await s.core.listSkills(who);
        expect(list.bank).toBe(s.bank);
        expect(list.skills.map((k) => k.name)).toEqual(["weekly-pipeline-review"]);
      }
      expect((await s.core.listSkills(bo)).role).toBe("viewer");
      const z = await refusal(s.core.listSkills(zed));
      expect(z.code).toBe("not_a_member");
    });

    it("SKT4: drafts are private: a viewer and an install admin with no role see no draft anywhere", async () => {
      const s = await install(make);
      await s.publish("board-pack");
      await s.core.saveDraft(ana, { name: "secret-plan", files: files("secret-plan", { body: SECRET }), summary: "First go" }, ai);
      const mine = await s.core.listSkills(ana);
      expect(mine.drafts?.map((d) => d.name)).toEqual(["secret-plan"]);
      expect(mine.skills.map((k) => k.name)).toEqual(["board-pack"]);
      for (const who of [bo, ivy]) {
        const list = await s.core.listSkills(who);
        expect(list.drafts).toBeUndefined();
        expect(JSON.stringify(list)).not.toContain("secret-plan");
        expect(JSON.stringify(list)).not.toContain(SECRET);
      }
      for (const path of [CATALOG, RESOLVER]) {
        expect(await s.file(path)).not.toContain("secret-plan");
        expect(await s.file(path)).toContain("board-pack");
      }
      // The brief and list_bundles don't show the bank at all (SKT5), so no draft is there either.
      expect(JSON.stringify(await s.core.brief(bo))).not.toContain("secret-plan");
    });

    it("SKT5: every generic path refuses the bank, and their lists leave it out", async () => {
      const s = await install(make);
      await s.publish("weekly-pipeline-review");
      const draft = await s.core.saveDraft(ana, { name: "new-skill", files: files("new-skill") }, ai);
      const said = /skills bank.*list_skills and get_skill/;
      const closed: [string, () => Promise<unknown>][] = [
        ["read", () => s.core.read(sam, s.bank, "memory/index.md")],
        ["read a skill", () => s.core.read(sam, s.bank, "skills/weekly-pipeline-review/SKILL.md")],
        ["save", () => s.core.save(sam, { bundle: s.bank, summary: "x", changes: [{ path: "memory/x.md", content: "# x\n" }] }, ai)],
        ["undo", () => s.core.undo(sam, s.bank, draft.changeId!, ai)],
        ["web undo", () => s.core.undo(sam, s.bank, draft.changeId!, web)],
        ["search", () => s.core.search(sam, "pipeline", [s.bank])],
        ["search_sources", () => s.core.searchSources(sam, "pipeline", [s.bank])],
        ["changes", () => s.core.changes(sam, { bundles: [s.bank] })],
        ["health_check", () => s.core.healthCheck(sam, s.bank)],
        ["audience", () => s.core.audience(sam, s.bank)],
        ["sync changes", () => s.core.syncChanges(sam, s.bank, null)],
        ["sync read", () => s.core.syncRead(sam, s.bank, ["x.md"])],
        ["sync save", () => s.core.syncSave(sam, { bundle: s.bank, changes: [{ path: "x.md", content: "# x\n", baseRevision: null }] } as never, { trigger: "obsidian" })],
        ["web editor", () => s.core.editPage(sam, { bundle: s.bank, path: "memory/x.md", baseRevision: "r", title: "x", description: "x", body: "x" }, web)],
        ["web new page", () => s.core.createPage(sam, { bundle: s.bank, type: "reference", title: "x", description: "x", body: "x" }, web)],
        ["web delete", () => s.core.deletePage(sam, { bundle: s.bank, path: "memory/x.md", baseRevision: "r" }, web)],
        ["remove source", () => s.core.removeSource(sam, s.bank, "raw/x.md", web)],
        ["cited by", () => s.core.citedBy(sam, s.bank, "raw/x.md")],
        ["delete stuck", () => s.core.deleteStuck(sam, s.bank, "memory/x.md", web)],
        ["rebuild search", () => s.core.rebuildSearch(sam, s.bank)],
        ["stale days", () => s.core.setStaleDays(sam, s.bank, 30)],
      ];
      for (const [label, call] of closed) {
        const r = await refusal(call());
        expect({ label, code: r.code }).toEqual({ label, code: "bad_format" });
        expect(r.message).toMatch(said);
        expect(r.message).not.toContain("\u0001"); // the install's words are filled in
      }
      // Lists leave it out.
      expect((await s.core.listBundles(sam)).map((b) => b.id)).not.toContain(s.bank);
      expect((await s.core.brief(sam)).bundles.map((b) => b.id)).not.toContain(s.bank);
      expect((await s.core.syncVaults(sam)).map((v) => v.id)).not.toContain(s.bank);
      expect((await s.core.changes(sam)).changes.map((c) => c.bundle)).not.toContain(s.bank);
      expect((await s.core.search(sam, "pipeline")).map((h) => h.bundle)).not.toContain(s.bank);
      const sources = await s.core.searchSources(sam, "pipeline").catch((x: unknown) => x);
      expect(JSON.stringify(sources)).not.toContain(s.bank);
      // Install admins still see it in Admin → Bundles, as the skills bank.
      expect((await s.core.allBundles(sam)).find((o) => o.bundle.id === s.bank)?.bundle.kind).toBe("skills");
    });

    it("SKT6: a contributor's undo of a publish, through MCP or the web, is refused and the skill is unchanged", async () => {
      const s = await install(make);
      await s.publish("weekly-pipeline-review");
      const v2 = await s.publish("weekly-pipeline-review", skillMd("weekly-pipeline-review", { body: "# v2\n" }));
      for (const acting of [ai, web]) {
        const r = await refusal(s.core.undo(ana, s.bank, v2.changeId, acting));
        expect(r.code).toBe("bad_format");
      }
      expect(await s.file("skills/weekly-pipeline-review/SKILL.md")).toContain("# v2");
      // A bank admin's undo is refused too: rollback (SK2) is the only way back.
      expect((await refusal(s.core.undo(sam, s.bank, v2.changeId, web))).code).toBe("bad_format");
    });

    it("SKT7: format errors refuse an AI's draft with each reason; the web takes hidden characters out (D87)", async () => {
      const s = await install(make);
      const bad = skillMd("pipeline").replace("metadata:\n", "allowed-tools: Bash\nstatus: published\nmetadata:\n").replace(/^ {2}dont_use_when: .*\n/m, "");
      const r = await refusal(s.core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: bad }, { path: "run.sh", content: "x" }] }, ai));
      expect(r.code).toBe("bad_format");
      expect(r.message).toMatch(/^Nothing was saved/);
      for (const why of [/allowed-tools isn't allowed/, /"status" can't be at the top/, /metadata.dont_use_when is missing/, /run.sh: Skills hold Markdown files only/]) expect(r.message).toMatch(why);
      // The owner must be an install member.
      expect((await refusal(s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline", { owner: "zed@example.com" }) }, ai))).message).toMatch(/owner \(zed@example.com\) isn't a member/);
      // Hidden characters: an AI is refused, a person in the web app has them taken out.
      const hidden = files("pipeline", { body: "Step one\u200b, quietly.\n" });
      expect((await refusal(s.core.saveDraft(ana, { name: "pipeline", files: hidden }, ai))).message).toMatch(/SKILL.md: /);
      const saved = await s.core.saveDraft(ana, { name: "pipeline", files: hidden }, web);
      expect(saved.changeId).not.toBeNull();
      expect(await s.file("drafts/skills/pipeline/SKILL.md")).toContain("Step one, quietly.");
      expect(await s.file("drafts/skills/pipeline/SKILL.md")).not.toContain("\u200b");
      expect((await s.storage.list(s.ctx, s.bank, "drafts/")).length).toBe(1);
    });

    it("drafts: one per skill, replaced whole, stale when moved on, discarded by an author or an admin", async () => {
      const s = await install(make);
      const first = await s.core.saveDraft(ana, { name: "pipeline", files: [...files("pipeline"), { path: "tests.md", content: "## Ask for a review\n" }], summary: "Start" }, ai);
      expect(first.draftRevision).toMatch(/^d[0-9a-f]{16}$/);
      // A second contributor must name the revision they read.
      expect((await refusal(s.core.saveDraft(cy, { name: "pipeline", files: files("pipeline") }, ai))).code).toBe("stale");
      const second = await s.core.saveDraft(cy, { name: "pipeline", files: files("pipeline", { body: "# Better\n" }), draftRevision: first.draftRevision }, ai);
      expect(await s.file("drafts/skills/pipeline/tests.md")).toBeNull(); // left out: removed
      expect(await s.file("drafts/skills/pipeline/SKILL.md")).toContain("# Better");
      expect((await refusal(s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline"), draftRevision: first.draftRevision }, ai))).code).toBe("stale");
      // The same files again change nothing.
      expect((await s.core.saveDraft(cy, { name: "pipeline", files: files("pipeline", { body: "# Better\n" }), draftRevision: second.draftRevision }, ai)).changeId).toBeNull();
      // A summary only core writes is refused.
      expect((await refusal(s.core.saveDraft(cy, { name: "pipeline", files: files("pipeline"), draftRevision: second.draftRevision, summary: "discard: pipeline" }, ai))).code).toBe("bad_format");
      // A viewer can't draft or discard.
      expect((await refusal(s.core.saveDraft(bo, { name: "other", files: files("other") }, ai))).code).toBe("read_only");
      // Someone who didn't write it can't discard it; an author can.
      await s.core.saveDraft(ana, { name: "solo", files: files("solo") }, ai);
      const solo = (await s.core.listSkills(ana)).drafts!.find((d) => d.name === "solo")!;
      expect((await refusal(s.core.discardDraft(cy, { name: "solo", draftRevision: solo.draftRevision }, ai))).code).toBe("read_only");
      expect((await s.core.discardDraft(ana, { name: "solo", draftRevision: solo.draftRevision }, ai)).draftRevision).toBeNull();
      expect(await s.storage.list(s.ctx, s.bank, "drafts/skills/solo/")).toEqual([]);
      // An admin can discard anyone's.
      await s.core.discardDraft(sam, { name: "pipeline", draftRevision: second.draftRevision }, web);
      expect((await s.core.listSkills(ana)).drafts).toEqual([]);
      // Every change is in the bank's log, with its kind.
      const log = (await s.file(SKILLS_LOG))!;
      expect(log).toContain("**draft** Start: draft of pipeline started");
      expect(log).toContain("draft of solo discarded");
      const kinds = (await s.storage.listChanges(s.ctx, s.bank)).changes.map((c) => c.meta.kind);
      expect(kinds.filter((k) => k === "draft").length).toBe(5);
    });

    it("SKT15: generated files are never written by a caller, and are rebuilt from history when missing", async () => {
      const s = await install(make);
      for (const path of ["../../CATALOG.md", "../RESOLVER.md", "CATALOG.md", "log.md"]) {
        expect((await refusal(s.core.saveDraft(ana, { name: "pipeline", files: [...files("pipeline"), { path, content: "x" }] }, ai))).code).toBe("bad_format");
      }
      for (const path of [CATALOG, RESOLVER, SKILLS_LOG]) {
        expect((await refusal(s.core.save(sam, { bundle: s.bank, summary: "x", changes: [{ path, content: "x" }] }, ai))).code).toBe("bad_format");
      }
      // A publish that drops the catalog: the next change rebuilds it from skills/ and history, with versions.
      await s.publish("weekly-pipeline-review");
      await s.publish("weekly-pipeline-review", skillMd("weekly-pipeline-review", { body: "# v2\n" }));
      await s.publish("board-pack");
      expect(await s.file(CATALOG)).toBeNull();
      const listed = await s.core.listSkills(bo);
      expect(listed.skills.map((k) => [k.name, k.version, k.approvedBy, k.approvedAt])).toEqual([
        ["board-pack", 1, sam.id, "2026-12-14"],
        ["weekly-pipeline-review", 2, sam.id, "2026-12-14"],
      ]);
      await s.core.saveDraft(ana, { name: "pipeline", files: files("pipeline") }, ai);
      expect(await s.file(CATALOG)).toContain("| weekly-pipeline-review | 2 |");
      expect(await s.file(RESOLVER)).toContain("**board-pack** (v1)");
      // Not ours (no note): rebuilt, not trusted.
      const cat = (await s.storage.read(s.ctx, s.bank, CATALOG))!;
      await s.storage.applyChange(s.ctx, s.bank, {
        edits: [{ path: CATALOG, content: '<!-- 10x-skill {"name":"fake","version":9} -->\n', baseRevision: cat.revision }],
        meta: { actor: "x", onBehalfOf: null, trigger: "web", time: "2026-12-14T10:00:00.000Z", sourceId: null, summary: "outside", kind: "draft" },
      });
      expect((await s.core.listSkills(bo)).skills.map((k) => k.name)).toEqual(["board-pack", "weekly-pipeline-review"]);
    });

    it("SKT18: reach: a connection without the bank gets nothing and is told why; a default connection reads and a contributor there can draft", async () => {
      const s = await install(make);
      await s.publish("weekly-pipeline-review");
      const personal = (await s.core.listBundles(ana)).find((b) => b.personal)!.id;
      const without = reached(ana, { read: [s.ops], write: [] });
      const list = await s.core.listSkills(without);
      expect(list.skills).toEqual([]);
      expect(list.drafts).toBeUndefined();
      expect(list.notGiven).toMatch(/wasn't given the skills bank/);
      expect((await refusal(s.core.saveDraft(without, { name: "pipeline", files: files("pipeline") }, ai))).code).toBe("no_access");
      // The D89 default: read everything, change the personal bundle.
      const usual = reached(ana, { read: "all", write: [personal] });
      expect((await s.core.listSkills(usual)).skills.map((k) => k.name)).toEqual(["weekly-pipeline-review"]);
      const saved = await s.core.saveDraft(usual, { name: "pipeline", files: files("pipeline") }, ai);
      expect(saved.changeId).not.toBeNull();
      expect((await s.core.listSkills(usual)).drafts?.map((d) => d.name)).toEqual(["pipeline"]);
      // A viewer on a default connection reads, and can't draft.
      const boUsual = reached(bo, { read: "all", write: [] });
      expect((await s.core.listSkills(boUsual)).skills).toHaveLength(1);
      expect((await refusal(s.core.saveDraft(boUsual, { name: "x", files: files("x") }, ai))).code).toBe("read_only");
    });

    it("fails closed when settings can't be read, and says nothing about the bank to a memory-bank call", async () => {
      const s = await install(make);
      const broken: Settings = { all: async () => Promise.reject(new Error("down")), set: async () => undefined };
      const core = createCore({ version: "t", identity, ...s, settings: broken });
      expect((await refusal(core.read(sam, s.ops, "memory/rota.md"))).code).toBe("unavailable");
      expect((await refusal(core.listSkills(bo))).code).toBe("unavailable");
    });
  });
}
