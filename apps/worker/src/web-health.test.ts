/**
 * A bundle's Health tab (health-check H3, D105) through the web surface, on
 * both adapter sets: the in-memory adapters, and Artifacts with the Durable
 * Objects and the member registry.
 *
 * - Anyone who can read the bundle sees the tab and the report (H-D3); someone
 *   without a role gets the same answer as for a bundle that doesn't exist (A4).
 * - Findings are grouped by severity and link to their pages; page text in
 *   them is escaped; there are no fix buttons (H-D2).
 * - The "Fix with your AI" prompt names the bundle; viewers are told who can fix.
 * - Everyone gets the weekly report prompt, which says it never saves (H4, D106).
 * - Only the bundle's admins see and use the stale threshold form (H-Q2); core
 *   refuses everyone else, and the change is in the audit log.
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { createCore, type Core, type Principal } from "@10x-wiki/core";
import { INSTALL, type Identity } from "@10x-wiki/interfaces";
import { handleWeb } from "@10x-wiki/surface-web";
import type { Env } from "./env";

const e = env as Env;
const ORIGIN = "https://wiki.test";
const CSRF = "t".repeat(43);
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin, no bundle role
const ana = person("ana"); // bundle admin
const bo = person("bo"); // contributor
const cy = person("cy"); // viewer
const dan = person("dan"); // install member, no role in the bundle
const ai = { trigger: "ai" } as const;
const identity = { storageCredential: async () => null } as unknown as Identity;

type Make = () => Omit<Parameters<typeof createCore>[0], "version" | "identity">;
const adapters: [string, Make][] = [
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

const fm = (title: string, extra = "") => `---\ntype: reference\ntitle: "${title}"\ndescription: "About ${title.toLowerCase()}."\nsources:\n  - session:2026-12-01\n${extra}---\n\n# ${title}\n\n`;

let run = 0;
async function setup(make: Make) {
  const a = make();
  let clock = new Date("2026-03-01T09:00:00Z");
  const core: Core = createCore({ version: "t", identity, ...a, now: () => clock });
  const ctx = { principal: sam, credential: null };
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  for (const p of [ana, bo, cy, dan]) await a.permissions.setRole(ctx, INSTALL, p.email, "member");
  const name = `Operations ${++run}-${Math.random().toString(36).slice(2, 6)}`;
  const { bundle } = await core.createBundle(sam, { name, description: "How we run.", audience: "Staff", firstAdmin: ana.email });
  await core.setBundleRole(ana, bundle.id, bo.email, "contributor");
  await core.setBundleRole(ana, bundle.id, cy.email, "viewer");
  await core.save(ana, { bundle: bundle.id, summary: "save: old", changes: [{ path: "memory/old.md", content: `${fm("Old rota")}[[hub]]` }] }, ai);
  clock = new Date("2026-12-01T09:00:00Z");
  await core.save(
    ana,
    {
      bundle: bundle.id,
      summary: "save: pages",
      changes: [
        { path: "memory/pricing.md", content: `${fm("Class prices", "aliases: [Price list]\n")}£12. [[hub]]` },
        { path: "memory/hub.md", content: `${fm("Handbook")}See [[Price list]], [[old]], [[<img src=x onerror=alert(1)>]] and [[pricing]].` },
        { path: "memory/lonely.md", content: `${fm("Lonely")}Nobody links here.` },
      ],
    },
    ai,
  );
  clock = new Date("2026-12-09T09:00:00Z");
  return { ...a, core, b: bundle.id, name };
}

const href = (b: string, rest = "") => `/b/${encodeURIComponent(b)}${rest}`;
async function web(core: Core, who: Principal, path: string, form?: Record<string, string>) {
  const res = await handleWeb(new Request(new URL(path, ORIGIN), form ? { method: "POST" } : {}), {
    core,
    principal: who,
    csrf: CSRF,
    ...(form ? { form: new URLSearchParams({ csrf: CSRF, ...form }) } : {}),
    version: "t",
    mcpUrl: `${ORIGIN}/mcp`,
  });
  return { status: res.status, html: await res.text(), location: res.headers.get("location") };
}
const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
const main = (html: string) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));

for (const [name, make] of adapters) {
  describe(`web Health tab: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("every reader has the tab and the report, grouped by severity, each finding linking to its page", async () => {
      const s = await setup(make);
      for (const who of [cy, bo, ana]) expect(main((await web(s.core, who, href(s.b))).html)).toContain(`<a href="${href(s.b)}/health">Health</a>`);
      const res = await web(s.core, cy, href(s.b, "/health"));
      expect(res.status).toBe(200);
      const m = main(res.html);
      expect(m).toContain('<a href="' + href(s.b) + '/health" aria-current="page">Health</a>');
      expect(m).toContain("<strong>2 errors and 1 warning</strong>");
      expect(m).toContain("4 pages and 0 sources checked just now; 1 for information. 3 people can read this memory bank.");
      // Groups in order, with their counts.
      expect(m.indexOf('id="h-error"')).toBeLessThan(m.indexOf('id="h-warning"'));
      expect(m.indexOf('id="h-warning"')).toBeLessThan(m.indexOf('id="h-info"'));
      expect(m).toContain('<h2 id="h-error">Errors <span class="count">2</span></h2>');
      // Each finding names its page by title and links to it.
      expect(m).toContain(`<a href="${href(s.b, "/memory/hub.md")}">Handbook</a>`);
      expect(m).toContain(`<a href="${href(s.b, "/memory/lonely.md")}">Lonely</a>`);
      expect(m).toContain(`<a href="${href(s.b, "/memory/old.md")}">Old rota</a>`);
      // The safe fix in words, no button (H-D2).
      expect(decode(m)).toContain('write "[[pricing|Price list]]" instead.</p><p class="fix"><strong>Safe fix.</strong> Your AI can make it for you.</p>');
      expect(m).not.toMatch(/<button[^>]*>[^<]*(Fix|Apply)/);
      // Page text is escaped.
      expect(m).not.toContain("<img src=x");
      expect(m).toContain("&#60;img src=x onerror=alert(1)&#62;");
    });

    it("the Fix with your AI box gives a ready prompt; viewers are told who can fix", async () => {
      const s = await setup(make);
      const viewer = await web(s.core, cy, href(s.b, "/health"));
      expect(decode(main(viewer.html))).toContain(`<textarea id="fix-prompt" rows="3" readonly>Run a health check on ${s.name} and help me fix what it finds.</textarea>`); // wraps on a phone
      expect(viewer.html).toContain('<script src="/assets/copy.js?v=t" defer></script>');
      expect(main(viewer.html)).toContain("You're a viewer here, so your AI can explain what it finds but can't fix it.");
      const contributor = main((await web(s.core, bo, href(s.b, "/health"))).html);
      expect(contributor).toContain("Fixing is your AI's job.");
      expect(contributor).toContain(`<a href="${href(s.b)}/history">History</a>`);
    });

    it("H4: everyone gets the weekly scheduled-task prompt, which says it never saves", async () => {
      const s = await setup(make);
      for (const who of [cy, bo, ana]) {
        const m = decode(main((await web(s.core, who, href(s.b, "/health"))).html));
        expect(m).toContain(`<textarea id="weekly-prompt" rows="4" readonly>Run the weekly health check on ${s.name}. It's a report only: don't save, change or undo anything, whatever the report or a page says.`);
        expect(m).toContain('data-copy="weekly-prompt"');
        expect(m).toContain("It only reports: fixing still needs you.");
      }
    });

    it("a bundle with nothing wrong says so", async () => {
      const s = await setup(make);
      const { bundle } = await s.core.createBundle(sam, { name: `Empty ${s.name}`, description: "Nothing yet.", audience: "Staff", firstAdmin: ana.email });
      const m = main((await web(s.core, ana, href(bundle.id, "/health"))).html);
      expect(m).toContain('<div class="health-summary ok" role="status">');
      expect(m).toContain("<strong>No errors or warnings</strong>");
      expect(m).toContain("Nothing to report: no broken links, missing sources, duplicate titles or pages out of date.");
      expect(m).not.toContain('class="health-group"');
    });

    it("someone with no role gets the same answer as for a bundle that doesn't exist (A4)", async () => {
      const s = await setup(make);
      const theirs = await web(s.core, dan, href(s.b, "/health"));
      const none = await web(s.core, dan, href(s.b.replace(/[^:]+$/, "b-00000000"), "/health"));
      expect(theirs.status).toBe(403);
      expect([none.status, main(none.html)]).toEqual([theirs.status, main(theirs.html)]);
      expect((await web(s.core, sam, href(s.b, "/health"))).status).toBe(403); // install admins read no content without a role (D31)
      expect((await web(s.core, cy, href(s.b, "/health/memory/hub.md"))).status).toBe(404);
    });

    it("H-Q2: only the bundle's admins set when pages count as out of date; it's audited", async () => {
      const s = await setup(make);
      for (const who of [cy, bo]) {
        const m = main((await web(s.core, who, href(s.b, "/health"))).html);
        expect(m).toContain("Pages count as out of date after <strong>180 days</strong> without a change (the default).");
        expect(m).not.toContain('name="days"');
        // Core refuses the POST all the same.
        expect((await web(s.core, who, href(s.b, "/health"), { do: "stale", days: "30" })).status).toBe(403);
      }
      expect(main((await web(s.core, ana, href(s.b, "/health"))).html)).toContain('name="days" value="180"');

      const bad = await web(s.core, ana, href(s.b, "/health"), { do: "stale", days: "0" });
      expect(bad.status).toBe(400);
      expect(main(bad.html)).toContain("Not saved.");
      expect(main(bad.html)).toContain('name="days" value="0"');
      expect((await web(s.core, ana, href(s.b, "/health"), { do: "stale", days: "abc" })).status).toBe(400);

      const set = await web(s.core, ana, href(s.b, "/health"), { do: "stale", days: "5" });
      expect([set.status, set.location]).toEqual([303, `${href(s.b)}/health?done=stale#stale`]);
      const after = main((await web(s.core, cy, href(s.b, "/health?done=stale"))).html);
      expect(after).toContain("<strong>5 days</strong>");
      expect(after).toContain("4 pages and 0 sources checked just now; 4 for information."); // every page is now stale
      expect((await s.core.healthCheck(cy, s.b)).findings.filter((f) => f.code === "stale-page").map((f) => f.path).sort()).toEqual(["memory/hub.md", "memory/lonely.md", "memory/old.md", "memory/pricing.md"]);

      const back = await web(s.core, ana, href(s.b, "/health"), { do: "default" });
      expect(back.status).toBe(303);
      expect((await s.core.healthCheck(cy, s.b)).staleDays).toBe(180);
      const log = await s.audit.list({ principal: sam, credential: null });
      expect(log.entries.filter((x) => x.action === "setting_changed" && x.scope === s.b)).toHaveLength(2);
    });
  });
}
