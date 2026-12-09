/**
 * Health-check, stage H1 (docs/HEALTH-CHECK.md 10; D103), through core on
 * both adapter sets: the in-memory adapters, and the Cloudflare ones
 * (Artifacts on its local simulator, search and its notes in a Durable
 * Object, settings and the audit log in the member registry). The same
 * tests pass unchanged on both (HT10).
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { createCore, MAX_FINDINGS, type Principal } from "@10x-wiki/core";
import { handleWeb } from "@10x-wiki/surface-web";
import { INSTALL, type Audit, type Identity, type Permissions, type Search, type Settings, type Storage } from "@10x-wiki/interfaces";
import type { Env } from "./env";

const e = env as Env;
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const ana = person("ana"); // admin of the bundle
const bo = person("bo"); // viewer
const sam = person("sam"); // install admin, no role on the bundle
const ai = { trigger: "ai" } as const;
const web = { trigger: "web" } as const;
const identity = { storageCredential: async () => null } as unknown as Identity;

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

/** A search that keeps no notes, as native search (Drive) would: core reads storage instead. */
const nativeOf = (s: Search): Search => ({ capabilities: { native: true }, index: (u) => s.index(u), format: (b) => s.format(b), query: (c, t, b, l) => s.query(c, t, b, l), notes: async () => null });

let run = 0;
async function install(make: Adapters, o: { native?: boolean } = {}) {
  const a = make();
  let clock = new Date("2026-12-01T10:00:00Z");
  const search = o.native ? nativeOf(a.search) : a.search;
  const core = createCore({ version: "t", identity, ...a, search, now: () => clock });
  const ctx = { principal: sam, credential: null };
  const suffix = `${++run}-${Math.random().toString(36).slice(2, 6)}`; // repos outlive a test on the simulator
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  const bundle = (await a.storage.createBundle(ctx, { name: `Ops ${suffix}`, description: "Operations", audience: "Staff" })).id;
  const hidden = (await a.storage.createBundle(ctx, { name: `Board ${suffix}`, description: "Board", audience: "Board" })).id;
  await a.permissions.setRole(ctx, bundle, ana.email, "admin");
  await a.permissions.setRole(ctx, bundle, bo.email, "viewer");
  await a.permissions.setRole(ctx, hidden, sam.email, "admin");
  return { ...a, core, bundle, hidden, suffix, at: (iso: string) => (clock = new Date(iso)) };
}

const fm = (title: string, extra = "", sources = "  - session:2026-12-01") =>
  `---\ntype: reference\ntitle: "${title}"\ndescription: "About ${title.toLowerCase()}."\nsources:\n${sources}\n${extra}---\n\n# ${title}\n\n`;
const codes = (r: { findings: readonly { code: string; path: string | null }[] }) => r.findings.map((f) => `${f.code} ${f.path ?? "-"}`).sort();

for (const [name, make] of adapters) {
  describe(`health_check: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("HT1: a bundle with one of every finding; each found exactly where planted, nothing else", async () => {
      const s = await install(make);
      s.at("2026-01-05T09:00:00Z");
      await s.core.save(ana, { bundle: s.bundle, summary: "save: old policy", changes: [{ path: "memory/old-policy.md", content: `${fm("Old policy")}Travel by train.` }] }, ai);
      s.at("2026-11-01T09:00:00Z");
      await s.core.save(ana, {
        bundle: s.bundle,
        summary: "sync: pricing call",
        sourceId: "doc:pricing-call",
        changes: [
          { path: "raw/2026-11-01-call.md", content: "Pricing call transcript." },
          { path: "raw/2026-11-01-unused.md", content: "Filed, never cited." },
          { path: "memory/pricing.md", content: `${fm("Pricing", "aliases: [Price list]\n", "  - raw/2026-11-01-call.md\n  - raw/2026-12-01-update.md")}Seats cost £10.` },
          { path: "memory/team.md", content: `${fm("Team", "", "  - raw/2026-10-01-missing.md")}Who does what.` },
          { path: "memory/staff.md", content: `${fm("Staff", "aliases: [Team]\n")}Everyone on payroll.` },
          { path: "memory/broken-fm.md", content: "---\ntitle: Broken frontmatter\nthis line is not yaml\n---\n\n# Broken frontmatter\n" },
          { path: "memory/no-desc.md", content: '---\ntype: reference\ntitle: "No description"\nsources:\n  - session:2026-11-01\n---\n\nText.' },
          { path: "memory/long.md", content: `---\ntype: reference\ntitle: "Long"\ndescription: "${"A very long description. ".repeat(10)}"\nsources:\n  - session:2026-11-01\n---\n\nText.` },
          { path: "memory/big.md", content: `${fm("Big")}${"Lots of words here. ".repeat(6000)}` },
          { path: "memory/Meeting Notes.md", content: `${fm("Meeting notes")}Notes.` },
          { path: "memory/obsidian-note.md", content: "# Obsidian note\n\nBack to [[hub]].\n\n> [!tip] A callout\n> Kept as it is.\n" },
          { path: "memory/lonely.md", content: `${fm("Lonely")}Nobody links here.` },
        ],
      }, ai);
      s.at("2026-12-01T09:00:00Z");
      await s.core.save(ana, {
        bundle: s.bundle,
        summary: "sync: price update",
        sourceId: "doc:price-update",
        changes: [
          { path: "raw/2026-12-01-update.md", content: "Prices go up in January." },
          { path: "memory/discounts.md", content: `${fm("Discounts", "", "  - raw/2026-12-01-update.md")}10% for a year.` },
        ],
      }, ai);
      s.at("2026-12-05T09:00:00Z");
      const hub = `${fm("Hub")}[Pricing](pricing.md), [[discounts]], [[old-policy]], [[team]], [[staff]], [[broken-fm]], [[no-desc]], [Long](long.md), [[big]], [[Meeting Notes]], [[obsidian-note]], [[Price list]], and \`[[not a link]]\`.\n\nThe [board's pages](/b/artifacts%3Ab-deadbeef/memory/x.md) are elsewhere.\n`;
      await s.core.save(ana, { bundle: s.bundle, summary: "save: hub", changes: [{ path: "memory/hub.md", content: hub }] }, ai);
      s.at("2026-12-09T09:00:00Z");

      const r = await s.core.healthCheck(ana, s.bundle);
      expect(codes(r)).toEqual([
        "bad-frontmatter memory/broken-fm.md",
        "broken-link memory/hub.md",
        "duplicate-title memory/staff.md",
        "large-page memory/big.md",
        "long-description memory/long.md",
        "missing-field memory/no-desc.md",
        "missing-source memory/team.md",
        "naming memory/Meeting Notes.md",
        "newer-source memory/pricing.md",
        "no-frontmatter -",
        "orphan-page memory/lonely.md",
        "outside-link memory/hub.md",
        "stale-page memory/old-policy.md",
        "unfiled-source raw/2026-11-01-unused.md",
      ]);
      expect(r).toMatchObject({ checkedPages: 13, checkedSources: 3, staleDays: 180, members: 2, counts: { error: 3, warning: 5, info: 6 }, more: 0, generatedAt: "2026-12-09T09:00:00.000Z" });
      expect(r.findings.map((f) => f.severity)).toEqual([...Array(3).fill("error"), ...Array(5).fill("warning"), ...Array(6).fill("info")]);
      const by = (code: string) => r.findings.find((f) => f.code === code)!;
      expect(by("broken-link")).toMatchObject({ fix: { action: "relink", link: "[[Price list]]", to: "memory/pricing.md", becomes: "[[pricing|Price list]]" }, message: expect.stringContaining('write "[[pricing|Price list]]" instead') });
      expect(by("duplicate-title")).toMatchObject({ path: "memory/staff.md", related: ["memory/team.md"] });
      expect(by("missing-field").message).toContain("description");
      expect(by("newer-source").message).toContain("raw/2026-12-01-update.md");
      expect(by("no-frontmatter").count).toBe(1);
      expect(by("stale-page").message).toContain("2026-01-05");

      // The notes rebuilt from storage, and storage read directly, give the same report.
      await s.core.rebuildSearch(ana, s.bundle);
      expect(await s.core.healthCheck(ana, s.bundle)).toEqual(r);
      const native = createCore({ version: "t", identity, storage: s.storage, permissions: s.permissions, audit: s.audit, settings: s.settings, coordination: s.coordination, search: nativeOf(s.search), now: () => new Date("2026-12-09T09:00:00Z") });
      expect(await native.healthCheck(ana, s.bundle)).toEqual(r);
    });

    it("HT2: plain Obsidian notes give no errors, and one no-frontmatter count", async () => {
      const s = await install(make);
      await s.core.save(ana, {
        bundle: s.bundle,
        summary: "Synced from Obsidian",
        changes: [
          { path: "memory/Opening hours.md", content: "# Opening hours\n\nWeekdays 6:00 to 22:00. See [[Rentals]].\n\n> [!note] Bank holidays\n> Closed on 25 December.\n" },
          { path: "memory/Rentals.md", content: "---\ntags: [prices]\n---\nTowels £2. Back to [[Opening hours|hours]] and ![[towel.png]].\n" },
        ],
      }, { trigger: "obsidian", device: "Obsidian on a laptop" });
      const r = await s.core.healthCheck(ana, s.bundle);
      expect(r.counts).toEqual({ error: 0, warning: 0, info: 1 });
      expect(r.findings).toEqual([expect.objectContaining({ code: "no-frontmatter", path: null, count: 1 })]);
    });

    it("HT3: a viewer runs the report; the fix it suggests is refused when they save it; no role, no report", async () => {
      const s = await install(make);
      await s.core.save(ana, { bundle: s.bundle, summary: "save: two", changes: [{ path: "memory/a.md", content: `${fm("A", "aliases: [Price list]\n")}[[b]]` }, { path: "memory/b.md", content: `${fm("B")}[[Price list]] [[a]]` }] }, ai);
      const r = await s.core.healthCheck(bo, s.bundle);
      expect(r.findings).toEqual([expect.objectContaining({ code: "broken-link", path: "memory/b.md", fix: { action: "relink", link: "[[Price list]]", to: "memory/a.md", becomes: "[[a|Price list]]" } })]);
      const page = await s.core.read(bo, s.bundle, "memory/b.md");
      await expect(
        s.core.save(bo, { bundle: s.bundle, summary: "save: health-check: fix link", changes: [{ path: "memory/b.md", content: page.content.replace("[[Price list]]", "[[a]]"), baseRevision: page.revision }] }, ai),
      ).rejects.toMatchObject({ code: "read_only" });
      await expect(s.core.healthCheck(sam, s.bundle)).rejects.toMatchObject({ code: "no_access" });
      await expect(s.core.healthCheck(ana, s.hidden)).rejects.toMatchObject({ code: "no_access" });
    });

    it("HT4: a link to a bundle the person can't see reads exactly as one to a bundle that doesn't exist", async () => {
      const s = await install(make);
      const ghost = s.hidden.replace(/[^:]+$/, "b-00000000");
      await s.core.save(ana, {
        bundle: s.bundle,
        summary: "save: links out",
        changes: [
          { path: "memory/a.md", content: `${fm("A")}[Board](/b/${encodeURIComponent(s.hidden)}/memory/secret.md) [b](b.md)` },
          { path: "memory/b.md", content: `${fm("B")}[Board](/b/${encodeURIComponent(ghost)}/memory/secret.md) [a](a.md) [Self](/b/${encodeURIComponent(s.bundle)}/memory/a.md)` },
        ],
      }, ai);
      const r = await s.core.healthCheck(ana, s.bundle);
      expect(codes(r)).toEqual(["outside-link memory/a.md", "outside-link memory/b.md"]);
      const [a, b] = r.findings;
      expect(a!.message.replace(encodeURIComponent(s.hidden), "ID")).toBe(b!.message.replace(encodeURIComponent(ghost), "ID"));
      expect(a).toMatchObject({ severity: "info", fix: null });
      expect(a!.message).toContain("Links to another memory bank"); // the install's word, filled in
    });

    it("HT5: the safe link fixes, applied as the guide says, are one change; the links work afterwards, and undo puts them back", async () => {
      const s = await install(make);
      await s.core.save(ana, {
        bundle: s.bundle,
        summary: "save: pages",
        changes: [
          { path: "memory/pricing.md", content: `${fm("Pricing", "aliases: [Price list, Rates, Prices]\n")}Seats cost £10. Back to [Hub](hub.md).` },
          { path: "memory/hub.md", content: `${fm("Hub")}See [[Price list]] and [the rates](rates.md#weekends). Also [[sales/q1]] and [Notes](Notes.md).` },
          { path: "memory/sales/q1.md", content: `${fm("Q1")}Weekend: [[Price list#Weekends|weekend rates]]; the [old page](../prices.md). [[hub]]` },
          { path: "memory/Notes.md", content: "# Notes\n\nPlain note, see [[Rates]] and [[hub]].\n\n> [!note] Kept\n> As it is.\n" },
        ],
      }, ai);
      const before = await s.core.healthCheck(ana, s.bundle);
      const fixes = before.findings.filter((f) => f.code === "broken-link").map((f) => ({ path: f.path!, ...f.fix! }));
      expect(fixes).toEqual([
        { path: "memory/hub.md", action: "relink", link: "[[Price list]]", to: "memory/pricing.md", becomes: "[[pricing|Price list]]" },
        { path: "memory/hub.md", action: "relink", link: "rates.md#weekends", to: "memory/pricing.md", becomes: "pricing.md#weekends" },
        { path: "memory/sales/q1.md", action: "relink", link: "[[Price list#Weekends|weekend rates]]", to: "memory/pricing.md", becomes: "[[pricing#Weekends|weekend rates]]" },
        { path: "memory/sales/q1.md", action: "relink", link: "../prices.md", to: "memory/pricing.md", becomes: "../pricing.md" },
        { path: "memory/Notes.md", action: "relink", link: "[[Rates]]", to: "memory/pricing.md", becomes: "[[pricing|Rates]]" },
      ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));

      // As the guide says: that exact text replaces the broken link, nothing else changes; one save.
      const changes = [];
      const reads = new Map<string, Awaited<ReturnType<typeof s.core.read>>>();
      for (const path of new Set(fixes.map((f) => f.path))) reads.set(path, await s.core.read(ana, s.bundle, path));
      for (const [path, page] of reads) {
        let content = page.content;
        for (const f of fixes.filter((x) => x.path === path)) content = f.link.startsWith("[[") ? content.replace(f.link, f.becomes) : content.replace(`](${f.link})`, `](${f.becomes})`);
        changes.push({ path, content, baseRevision: page.revision });
      }
      const fixed = await s.core.save(ana, { bundle: s.bundle, summary: "health-check: mend 5 links", changes }, ai);
      const after = await s.core.healthCheck(ana, s.bundle);
      expect(after.findings.filter((f) => f.code === "broken-link")).toEqual([]);
      expect(after.counts.error).toBe(0);
      expect((await s.core.read(ana, s.bundle, "memory/Notes.md")).content).toBe("# Notes\n\nPlain note, see [[pricing|Rates]] and [[hub]].\n\n> [!note] Kept\n> As it is.\n");
      const log = await s.core.changes(ana, { bundles: [s.bundle], since: "2026-01-01" });
      expect(log.changes.filter((c) => c.meta.summary.startsWith("health-check:")).map((c) => c.paths.filter((p) => !/^memory\/(index|log)\.md$/.test(p)).sort())).toEqual([["memory/Notes.md", "memory/hub.md", "memory/sales/q1.md"]]);

      await s.core.undo(ana, s.bundle, fixed.changeId, web);
      expect(await s.core.healthCheck(ana, s.bundle)).toEqual(before);
    });

    it("H-Q1: a merged duplicate marked replaced_by is no longer a duplicate, an orphan or stale; a mark that names no page is broken", async () => {
      const s = await install(make);
      s.at("2026-01-05T09:00:00Z");
      await s.core.save(ana, {
        bundle: s.bundle,
        summary: "save: two",
        changes: [
          { path: "memory/rentals.md", content: `${fm("Rentals")}Towels £2. [[towels]]` },
          { path: "memory/towels.md", content: `${fm("Rentals")}Towels cost £2. [[rentals]]` },
        ],
      }, ai);
      s.at("2026-12-09T09:00:00Z");
      expect(codes(await s.core.healthCheck(ana, s.bundle))).toEqual(["duplicate-title memory/rentals.md", "stale-page memory/rentals.md", "stale-page memory/towels.md"]);
      const kept = await s.core.read(ana, s.bundle, "memory/rentals.md");
      await s.core.save(ana, {
        bundle: s.bundle,
        summary: "health-check: merge Rentals",
        changes: [
          { path: "memory/rentals.md", content: `${fm("Rentals", "aliases: [Towels]\n")}Towels £2.`, baseRevision: kept.revision },
          { path: "memory/towels.md", content: `${fm("Rentals", "replaced_by: memory/rentals.md\n")}Replaced by [Rentals](rentals.md) on 2026-12-09.\n\nTowels cost £2.`, baseRevision: (await s.core.read(ana, s.bundle, "memory/towels.md")).revision },
          { path: "memory/hub.md", content: `${fm("Hub")}[[rentals]]` },
          { path: "memory/old.md", content: `${fm("Old", 'replaced_by: "[[gone]]"\n')}Text.` },
        ],
      }, ai);
      const r = await s.core.healthCheck(ana, s.bundle);
      expect(codes(r)).toEqual(["broken-link memory/old.md", "orphan-page memory/hub.md"]);
      expect(r.findings.find((f) => f.code === "broken-link")!.message).toBe(`It is marked as replaced by "[[gone]]", which isn't a page in this memory bank.`);
    });

    it("HT8 (H5): a whole vault synced into memory/: sources from the vault's root, folder links, and links by a frontmatter name", async () => {
      const s = await install(make);
      await s.core.save(ana, {
        bundle: s.bundle,
        summary: "save: a vault",
        changes: [
          // A vault's own memory/ folder, synced whole: its notes are at memory/memory/…
          { path: "memory/memory/crm/dana.md", content: "---\ntype: person\ntitle: Dana\ndescription: Dana.\nname: contact-dana\nsources:\n  - session:2026-12-01\n---\nDana. Back to [contacts](./)." },
          { path: "memory/memory/crm/index.md", content: "# Contacts\n\n[[contact-dana]] and [[contact-nobody]]." },
          { path: "memory/outputs/brief.md", content: `${fm("Brief", "", "  - memory/crm/dana.md")}See [the contacts](../memory/crm/) and [nowhere](../memory/gone/).\n\n[[memory/crm/index]]` },
        ],
      }, ai);
      const r = await s.core.healthCheck(ana, s.bundle);
      // The source resolves from the vault's root; the link to a folder of pages isn't broken; a folder with no pages is.
      expect(r.findings.filter((f) => f.code === "missing-source")).toEqual([]);
      const broken = r.findings.filter((f) => f.code === "broken-link").map((f) => [f.path, f.message, f.fix]);
      expect(broken).toEqual([
        ["memory/memory/crm/index.md", 'The link "[[contact-dana]]" goes nowhere: no page has that file name, title or alias. It probably means memory/memory/crm/dana.md, the only page whose frontmatter says name: contact-dana: write "[[dana|contact-dana]]" instead.', { action: "relink", link: "[[contact-dana]]", to: "memory/memory/crm/dana.md", becomes: "[[dana|contact-dana]]" }],
        ["memory/memory/crm/index.md", 'The link "[[contact-nobody]]" goes nowhere: no page has that name.', null],
        ["memory/outputs/brief.md", 'The link "../memory/gone/" goes nowhere: there is no such page.', null],
      ]);
      // Cited from the vault's root, so not an orphan.
      expect(r.findings.some((f) => f.code === "orphan-page" && f.path === "memory/memory/crm/dana.md")).toBe(false);
    });

    it("keeps its notes through source removal and undo, and a source put back keeps its first time", async () => {
      const s = await install(make);
      s.at("2026-01-02T09:00:00Z");
      await s.core.save(ana, { bundle: s.bundle, summary: "save: old", changes: [{ path: "memory/old.md", content: `${fm("Old")}[[call]]` }] }, ai);
      s.at("2026-11-01T09:00:00Z");
      const sync = await s.core.save(ana, {
        bundle: s.bundle,
        summary: "sync: call",
        changes: [
          { path: "raw/2026-11-01-call.md", content: "Transcript." },
          { path: "memory/call.md", content: `${fm("Call", "", "  - raw/2026-11-01-call.md")}[[old]]` },
        ],
      }, ai);
      s.at("2026-12-09T09:00:00Z");
      expect(codes(await s.core.healthCheck(ana, s.bundle))).toEqual(["stale-page memory/old.md"]);
      const removed = await s.core.removeSource(ana, s.bundle, "raw/2026-11-01-call.md", web);
      expect(codes(await s.core.healthCheck(ana, s.bundle))).toEqual(["missing-source memory/call.md", "stale-page memory/old.md"]);
      s.at("2026-12-09T10:00:00Z");
      await s.core.undo(ana, s.bundle, removed.changeId, web);
      expect(codes(await s.core.healthCheck(ana, s.bundle))).toEqual(["stale-page memory/old.md"]); // not newer-source: it's the same source
      await s.core.undo(ana, s.bundle, sync.changeId, web);
      expect(codes(await s.core.healthCheck(ana, s.bundle))).toEqual(["broken-link memory/old.md", "orphan-page memory/old.md", "stale-page memory/old.md", "unfiled-source raw/2026-11-01-call.md"]);
    });

    it("brings an index from before notes up to date first (D43)", async () => {
      const s = await install(make);
      await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [{ path: "memory/a.md", content: `${fm("A")}[[missing]]` }] }, ai);
      await s.search.index({ bundle: s.bundle, changeId: null, upserts: [], deletes: [], replace: true, format: 3 }); // an old index: no notes
      expect(codes(await s.core.healthCheck(ana, s.bundle))).toEqual(["broken-link memory/a.md", "orphan-page memory/a.md"]);
      expect((await s.search.notes({ principal: ana, credential: null }, s.bundle))!.map((n) => n.path)).toEqual(["memory/a.md"]);
    });

    it("filters by check and folder, caps at 200, and counts everything", async () => {
      const s = await install(make);
      // Brings the new bundle's index up to date while it is empty, so the save below writes the
      // notes and the report reads them, instead of rebuilding 100 pages from storage (slow on the simulator).
      expect(await s.core.healthCheck(ana, s.bundle)).toMatchObject({ checkedPages: 0, findings: [] });
      const changes = Array.from({ length: 100 }, (_, i) => ({ path: `memory/${i < 50 ? "people" : "places"}/p-${i}.md`, content: `${fm(`P ${i}`)}[[nowhere-${i}]] [[gone-${i}]] [[lost-${i}]]` }));
      await s.core.save(ana, { bundle: s.bundle, summary: "save: many", changes }, ai);
      const all = await s.core.healthCheck(ana, s.bundle);
      expect(all).toMatchObject({ counts: { error: 300, warning: 100, info: 0 }, more: 200 });
      expect(all.findings).toHaveLength(MAX_FINDINGS);
      expect(all.findings.every((f) => f.severity === "error")).toBe(true);
      const people = await s.core.healthCheck(ana, s.bundle, { codes: ["orphan-page"], pathPrefix: "people/" });
      expect(people).toMatchObject({ checkedPages: 50, counts: { error: 0, warning: 50, info: 0 }, more: 0 });
      expect(people.findings.every((f) => f.code === "orphan-page" && f.path!.startsWith("memory/people/"))).toBe(true);
      await expect(s.core.healthCheck(ana, s.bundle, { codes: ["nope"] })).rejects.toMatchObject({ code: "bad_format" });
      await expect(s.core.healthCheck(ana, s.bundle, { pathPrefix: "../raw" })).rejects.toMatchObject({ code: "bad_format" });
    });

    it("H-Q2: a bundle admin sets the stale threshold, and the audit log records it", async () => {
      const s = await install(make);
      s.at("2026-10-01T09:00:00Z");
      await s.core.save(ana, { bundle: s.bundle, summary: "save: a", changes: [{ path: "memory/a.md", content: `${fm("A")}[[b]]` }, { path: "memory/b.md", content: `${fm("B")}[[a]]` }] }, ai);
      s.at("2026-12-09T09:00:00Z");
      expect(await s.core.healthCheck(ana, s.bundle)).toMatchObject({ staleDays: 180, findings: [] });
      await expect(s.core.setStaleDays(bo, s.bundle, 30)).rejects.toMatchObject({ code: "read_only" });
      await expect(s.core.setStaleDays(ana, s.bundle, 0)).rejects.toMatchObject({ code: "bad_format" });
      expect(await s.core.setStaleDays(ana, s.bundle, 30)).toBe(30);
      expect(codes(await s.core.healthCheck(bo, s.bundle))).toEqual(["stale-page memory/a.md", "stale-page memory/b.md"]);
      expect(await s.core.setStaleDays(ana, s.bundle, null)).toBe(180);
      expect(codes(await s.core.healthCheck(bo, s.bundle))).toEqual([]);
      const log = await s.audit.list({ principal: sam, credential: null });
      expect(log.entries.filter((x) => x.action === "setting_changed").map((x) => [x.actor, x.scope])).toEqual([
        [ana.email, s.bundle],
        [ana.email, s.bundle],
      ]);
      // The install's audit log says what changed, and where.
      const page = await handleWeb(new Request("https://wiki.example/admin/audit"), { core: s.core, principal: sam, csrf: "c".repeat(43), version: "t", mcpUrl: "https://wiki.example/mcp" });
      expect(await page.text()).toContain(`ana changed when pages in <strong>Ops ${s.suffix}</strong> count as out of date`);
    });
  });
}
