/**
 * What an install calls a bundle (D75), through the web and MCP surfaces and
 * core on the in-memory adapters:
 *
 * - by default people see "memory bank", and no page's visible text says
 *   "bundle" (addresses, class names and data attributes keep it);
 * - only an install admin can change the words, in Admin → Settings; each
 *   change is in the audit log first; bad words are refused and change
 *   nothing; Go back restores the default;
 * - core's refusals carry the chosen word, in the web app and over MCP;
 * - connected AI apps are told the word; tool names stay as they are.
 */
import { describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { createCore, type Core, type Principal } from "@10x-wiki/core";
import { handleWeb } from "@10x-wiki/surface-web";
import { wordsNote } from "@10x-wiki/surface-mcp";
import type { Identity } from "@10x-wiki/interfaces";

const ORIGIN = "https://wiki.test";
const CSRF = "s".repeat(43);
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin, admin of Leadership
const bo = person("bo"); // contributor in Leadership
const cy = person("cy"); // viewer in Leadership
const dan = person("dan"); // install member, no role
const ai = { trigger: "ai" } as const;
const identity: Identity = { provider: "test", signInUrl: () => "", completeSignIn: async () => sam, principal: () => null, revoke: async () => 0, storageCredential: async () => null };
const page = (title: string) => `---\ntype: note\ntitle: "${title}"\ndescription: "About ${title.toLowerCase()}."\nsources:\n  - raw/call.md\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n\n${title}.\n`;

async function install() {
  const storage = new MemoryStorage();
  const permissions = new MemoryPermissions();
  const settings = new MemorySettings();
  const audit = new MemoryAudit();
  const core = () => createCore({ version: "t", identity, permissions, storage, search: new MemorySearch(), coordination: new MemoryCoordination(), audit, settings });
  const ctx = { principal: sam, credential: null };
  await permissions.setRole(ctx, "install", sam.email, "admin");
  for (const p of [bo, cy, dan]) await permissions.setRole(ctx, "install", p.email, "member");
  const leadership = (await storage.createBundle(ctx, { name: "Leadership", description: "Decisions.", audience: "Leaders" })).id;
  await permissions.setRole(ctx, leadership, sam.email, "admin");
  await permissions.setRole(ctx, leadership, bo.email, "contributor");
  await permissions.setRole(ctx, leadership, cy.email, "viewer");
  await core().save(sam, { bundle: leadership, summary: "sync: Call", sourceId: "doc:call", changes: [{ path: "raw/call.md", content: "Call.", baseRevision: null }, { path: "memory/pricing.md", content: page("Pricing"), baseRevision: null }] }, ai);
  return { core, settings, audit, leadership };
}

// A fresh core per request, as in the Worker.
async function web(core: () => Core, who: Principal, path: string, form?: Record<string, string>) {
  const res = await handleWeb(new Request(new URL(path, ORIGIN), form ? { method: "POST" } : {}), {
    core: core(),
    principal: who,
    csrf: CSRF,
    ...(form ? { form: new URLSearchParams({ csrf: CSRF, ...form }) } : {}),
    version: "t",
    mcpUrl: `${ORIGIN}/mcp`,
  });
  return { status: res.status, html: await res.text() };
}
const b = (id: string, rest = "") => `/b/${encodeURIComponent(id)}${rest}`;

/** What a person reads: text, and the words in titles, labels and placeholders. Not addresses, classes or data attributes. */
function visible(html: string): string {
  const words = [...html.matchAll(/\s(?:title|aria-label|placeholder|alt)="([^"]*)"/g)].map((m) => m[1]);
  const text = html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;/g, "'");
  return `${text} ${words.join(" ")}`;
}

describe("what people call bundles (D75)", () => {
  it("says memory bank by default on every page, never bundle, and never shows a marker", async () => {
    const s = await install();
    const pages: [Principal, string][] = [
      [bo, "/"],
      [bo, b(s.leadership)],
      [bo, b(s.leadership, "/memory/pricing.md")],
      [bo, b(s.leadership, "/edit/memory/pricing.md")],
      [bo, b(s.leadership, "/new")],
      [bo, b(s.leadership, "/history")],
      [bo, b(s.leadership, "/raw/call.md")],
      [bo, b(s.leadership, "/members")],
      [cy, b(s.leadership, "/memory/pricing.md")],
      [bo, `/search?q=pricing&b=${encodeURIComponent(s.leadership)}`],
      [bo, `/leave?to=${encodeURIComponent("https://example.com/")}`],
      [dan, b(s.leadership)],
      [bo, "/nowhere"],
      [sam, b(s.leadership, "/members")],
      [sam, "/admin/people"],
      [sam, "/admin/bundles"],
      [sam, "/admin/bundles/new"],
      [sam, "/admin/audit"],
      [sam, "/admin/download"],
      [sam, "/admin/restore"],
    ];
    for (const [who, path] of pages) {
      const { html } = await web(s.core, who, path);
      expect(html, path).not.toContain("\u0001");
      expect(visible(html).match(/\bbundles?\b/gi), `${who.email} ${path}`).toBeNull();
    }
    // Settings is the one page that names the technical word, to say where it stays.
    const settings = visible((await web(s.core, sam, "/admin/settings")).html);
    expect(settings.match(/\bbundles?\b/gi)).toEqual(["bundle"]);
    expect(settings).toContain('The technical name stays "bundle", from the Open Knowledge Format');
    const home = await web(s.core, bo, "/");
    expect(home.html).toMatch(/<title>Your memory banks[^<]*<\/title>/);
    expect(home.html).toContain("<h1>Your memory banks</h1>");
    expect(home.html).toContain('data-one="memory bank"');
  });

  it("lets only an install admin change the words; the change is audited and shows on the next page", async () => {
    const s = await install();
    for (const who of [bo, cy, dan]) {
      expect((await web(s.core, who, "/admin/settings")).status).toBe(403);
      expect((await web(s.core, who, "/admin/settings", { do: "terms", one: "team space", many: "team spaces" })).status).toBe(403);
    }
    expect(await s.settings.all({ principal: sam, credential: null })).toEqual({});

    const saved = await web(s.core, sam, "/admin/settings", { do: "terms", one: "  team   space ", many: "team spaces" });
    expect(saved.status).toBe(200);
    expect(saved.html).toContain("Everyone sees “team space” from their next page.");
    expect(saved.html).toContain('value="team space"');
    expect(saved.html).toContain("<h2>What people call team spaces</h2>");
    expect(saved.html).toContain("Go back to “memory bank”");
    expect(await s.settings.all({ principal: sam, credential: null })).toEqual({ terms: JSON.stringify({ one: "team space", many: "team spaces" }) });
    const [entry] = (await s.audit.list({ principal: sam, credential: null })).entries;
    expect(entry).toMatchObject({ action: "setting_changed", actor: sam.email, scope: "install", subject: null, failedOf: null });
    expect((await web(s.core, sam, "/admin/audit")).html).toContain("sam changed what team spaces are called");

    // Everyone's pages now say it, capitalised where a sentence starts.
    const home = await web(s.core, bo, "/");
    expect(home.html).toContain("<h1>Your team spaces</h1>");
    expect(home.html).toContain("2 team spaces</span>"); // their personal one and Leadership
    const viewer = await web(s.core, cy, b(s.leadership, "/memory/pricing.md"));
    expect(viewer.html).toContain("Ask a team space admin to change pages.");
    expect(viewer.html).toContain("<h2 id=\"right-h\">Page and team space</h2>");
    // Core's refusals carry it too (A4: the same words for a bundle that exists and one that doesn't).
    expect((await web(s.core, dan, b(s.leadership))).html).toContain("You don&#39;t have access to that team space, or it doesn&#39;t exist");
    expect((await web(s.core, dan, b("missing-bundle"))).html).toContain("You don&#39;t have access to that team space, or it doesn&#39;t exist");
    // Addresses and machine names keep "bundle".
    expect(home.html).toContain(`href="${b(s.leadership)}"`);
    expect(home.html).toContain('data-kind="bundle"');
  });

  it("refuses words it can't use, changing nothing, and goes back to the default", async () => {
    const s = await install();
    await web(s.core, sam, "/admin/settings", { do: "terms", one: "notebook", many: "notebooks" });
    const bad = await web(s.core, sam, "/admin/settings", { do: "terms", one: "x", many: "<b>wiki</b>" });
    expect(bad.status).toBe(400);
    expect(bad.html).toContain("Not saved.");
    expect(bad.html).toContain("The name for one needs 2 to 30 characters.");
    expect(bad.html).toContain('value="&#60;b&#62;wiki&#60;/b&#62;"'); // what was typed comes back, escaped
    expect(bad.html).toContain("<h2>What people call notebooks</h2>"); // still the saved words
    expect((await web(s.core, bo, "/")).html).toContain("<h1>Your notebooks</h1>");

    const back = await web(s.core, sam, "/admin/settings", { do: "reset" });
    expect(back.status).toBe(200);
    expect(back.html).toContain("Everyone sees “memory bank” from their next page.");
    expect(back.html).not.toContain("Go back to");
    expect(await s.settings.all({ principal: sam, credential: null })).toEqual({});
    expect((await web(s.core, bo, "/")).html).toContain("<h1>Your memory banks</h1>");
    expect((await s.audit.list({ principal: sam, credential: null })).entries.filter((e) => e.action === "setting_changed")).toHaveLength(2);
  });

  it("refuses over core as well as in the form: only install admins, and only good words", async () => {
    const s = await install();
    await expect(s.core().setTerms(bo, { one: "team space", many: "team spaces" })).rejects.toMatchObject({ code: "read_only" });
    await expect(s.core().setTerms(sam, { one: "", many: "x" })).rejects.toMatchObject({ code: "bad_format" });
    expect(await s.core().terms(bo)).toEqual({ one: "memory bank", many: "memory banks" });
  });

  it("tells connected AI apps the word, and keeps tool names", async () => {
    expect(wordsNote({ one: "memory bank", many: "memory banks" })).toBe(
      'In this 10x Wiki, people call bundles "memory banks" (one: "memory bank"). Say "memory bank" and "memory banks" to people wherever these tools and guides say bundle. Tool names and fields keep "bundle".',
    );
    const s = await install();
    await s.core().setTerms(sam, { one: "notebook", many: "notebooks" });
    // A refusal an AI passes on uses the word.
    await expect(s.core().read(dan, s.leadership, "memory/pricing.md")).rejects.toThrow("You don't have access to that notebook, or it doesn't exist.");
  });
});
