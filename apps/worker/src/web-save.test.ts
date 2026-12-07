/**
 * Edit in place (UI-SPEC 2.3, 2.4): the page carries its own form, and the
 * shell script saves it through the same route with Accept:
 * application/json. The answer is one short line of JSON for every state.
 * The person's text is never in the answer and never lost: it stays in
 * their tab, and a refused save writes nothing.
 *
 * Without that header the route behaves exactly as before (web-edit.test.ts,
 * gate A9).
 */
import { describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "@10x-wiki/adapter-memory";
import { createCore, Refused, type Core, type Principal } from "@10x-wiki/core";
import { CSP, handleWeb } from "@10x-wiki/surface-web";
import type { Identity } from "@10x-wiki/interfaces";

const ORIGIN = "https://wiki.test";
const CSRF = "s".repeat(43);
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam");
const ana = person("ana");
const bo = person("bo"); // contributor
const cy = person("cy"); // viewer
const dan = person("dan"); // no role
const ai = { trigger: "ai" } as const;
const identity: Identity = { provider: "test", signInUrl: () => "", completeSignIn: async () => ana, principal: () => null, revoke: async () => 0, storageCredential: async () => null };

const HEAD = `---\ntype: note\ntitle: "Pricing"\ndescription: "What we charge."\nsources:\n  - session:2026-12-04\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n`;
const BODY = "\nWe charge per seat.\n";

async function install() {
  const storage = new MemoryStorage();
  const permissions = new MemoryPermissions();
  const core = createCore({ version: "t", identity, permissions, storage, search: new MemorySearch(), coordination: new MemoryCoordination(), audit: new MemoryAudit() });
  const ctx = { principal: sam, credential: null };
  await permissions.setRole(ctx, "install", sam.email, "admin");
  for (const p of [ana, bo, cy, dan]) await permissions.setRole(ctx, "install", p.email, "member");
  const b = (await storage.createBundle(ctx, { name: "Leadership", description: "Decisions.", audience: "Leaders" })).id;
  await permissions.setRole(ctx, b, ana.email, "admin");
  await permissions.setRole(ctx, b, bo.email, "contributor");
  await permissions.setRole(ctx, b, cy.email, "viewer");
  await core.save(ana, { bundle: b, summary: "save: Pricing", changes: [{ path: "memory/pricing.md", content: HEAD + BODY, baseRevision: null }] }, ai);
  const revision = (await core.read(ana, b, "memory/pricing.md")).revision;
  return { core, b, revision };
}

const href = (b: string, rest = "") => `/b/${encodeURIComponent(b)}${rest}`;
async function get(core: Core, who: Principal, path: string) {
  const res = await handleWeb(new Request(new URL(path, ORIGIN)), { core, principal: who, csrf: CSRF, version: "t", mcpUrl: `${ORIGIN}/mcp` });
  return { status: res.status, html: await res.text() };
}
async function save(core: Core, who: Principal, bundle: string, fields: Record<string, string>, accept = "application/json") {
  const res = await handleWeb(new Request(new URL(href(bundle, "/edit/memory/pricing.md"), ORIGIN), { method: "POST", headers: { accept } }), {
    core,
    principal: who,
    csrf: CSRF,
    form: new URLSearchParams({ csrf: CSRF, ...fields }),
    version: "t",
    mcpUrl: `${ORIGIN}/mcp`,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, json: res.headers.get("content-type")?.startsWith("application/json") ? (JSON.parse(text) as Record<string, string>) : null };
}
const fields = (base: string, body = BODY, title = "Pricing") => ({ base, title, description: "What we charge.", summary: "", body_json: JSON.stringify(body) });

describe("the page carries its own form (UI-SPEC 2.3)", () => {
  it("for contributors only: the reading view, the editor and its form, posting to the edit route", async () => {
    const s = await install();
    const forBo = (await get(s.core, bo, href(s.b, "/memory/pricing.md"))).html;
    expect(forBo).toContain(`<form class="page-form" id="edit-form" method="post" action="${href(s.b, "/edit/memory/pricing.md")}" novalidate data-inplace>`);
    expect(forBo).toContain('<main class="main in-place" id="page"');
    expect(forBo).toContain(`name="base" value="${s.revision}"`);
    expect(forBo).toContain('<script src="/assets/editor.js?v=t" defer></script>');
    expect(forBo).not.toMatch(/origin: save|generated:|^---$/m); // values only, never the YAML (D47)
    const forCy = (await get(s.core, cy, href(s.b, "/memory/pricing.md"))).html;
    for (const absent of ["edit-form", "editor.js", 'data-action="edit"', "data-body", 'class="why edit"']) expect([absent, forCy.includes(absent)]).toEqual([absent, false]);
    expect(forCy).toContain('<span class="chip role" title="You can read and search here. Ask a memory bank admin to change pages.">Viewer</span>');
  });

  it("opens in edit mode at the edit address", async () => {
    const s = await install();
    const html = (await get(s.core, bo, href(s.b, "/edit/memory/pricing.md"))).html;
    expect(html).toContain('<main class="main in-place editing" id="page"');
    expect(html).toContain("<title>Edit Pricing · 10x Wiki</title>");
  });

  it("shows every property; only title and description have a pencil, the rest are locked", async () => {
    const s = await install();
    const html = (await get(s.core, bo, href(s.b, "/memory/pricing.md"))).html;
    expect(html).toContain("<summary>All properties (6)</summary>");
    const all = html.slice(html.indexOf("All properties"), html.indexOf("</details>", html.indexOf("All properties")));
    expect(all.match(/class="why edit"/g)).toHaveLength(2);
    expect(all.match(/class="why" data-tip="Kept exactly as filed\. Ask your AI to change it\."/g)).toHaveLength(4);
    expect(all).toContain('<span class="key">origin</span></dt><dd>save</dd>');
    expect(all).toContain('<span class="kv">by: /save</span><span class="kv">at: 2026-12-04</span>');
  });
});

describe("the JSON save answer (UI-SPEC 2.4)", () => {
  it("saved, then unchanged; the new revision is the next base, so a second save isn't stale against yourself", async () => {
    const s = await install();
    const first = await save(s.core, bo, s.b, fields(s.revision, BODY.replace("seat.", "seat, monthly.")));
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ state: "saved", by: bo.email, trigger: "web" });
    expect(first.json!.revision).toBe((await s.core.read(bo, s.b, "memory/pricing.md")).revision);
    expect(first.headers.get("content-security-policy")).toBe(CSP);
    expect(first.headers.get("cache-control")).toBe("no-store, private");
    const second = await save(s.core, bo, s.b, fields(first.json!.revision!, BODY.replace("seat.", "seat, yearly.")));
    expect(second.json!.state).toBe("saved");
    const same = await save(s.core, bo, s.b, fields(second.json!.revision!, BODY.replace("seat.", "seat, yearly.")));
    expect(same.json).toMatchObject({ state: "unchanged", revision: second.json!.revision });
  });

  it("stale (A9): their version, rendered and sanitised, and the base to save over it; nothing of the person's written", async () => {
    const s = await install();
    const theirs = HEAD + "\nWe charge per seat. Starter stays at $10. <script>x()</script>\n";
    const aiSave = await s.core.save(ana, { bundle: s.b, summary: "save: Starter price", changes: [{ path: "memory/pricing.md", content: theirs, baseRevision: s.revision }] }, ai);
    const refused = await save(s.core, bo, s.b, fields(s.revision, "\nMine.\n"));
    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ state: "stale", by: ana.email, trigger: "ai", revision: aiSave.revisions["memory/pricing.md"] });
    expect(refused.json!.theirsHtml).toContain("Starter stays at $10.");
    expect(refused.json!.theirsHtml).not.toContain("<script");
    expect(refused.text).not.toContain("Mine."); // the person's text stays in their tab
    expect((await s.core.read(bo, s.b, "memory/pricing.md")).content).toBe(theirs);
    const over = await save(s.core, bo, s.b, fields(refused.json!.revision!, "\nMine.\n"));
    expect(over.json!.state).toBe("saved");
  });

  it("read-only for a viewer; no access for no role, the same as for a bundle that doesn't exist (A4)", async () => {
    const s = await install();
    const viewer = await save(s.core, cy, s.b, fields(s.revision));
    expect([viewer.status, viewer.json!.state]).toEqual([403, "read_only"]);
    const none = await save(s.core, dan, s.b, fields(s.revision));
    const missing = await save(s.core, dan, "memory:no-such-bundle", fields(s.revision));
    expect([none.status, none.json!.state]).toEqual([403, "no_access"]);
    expect(missing.text).toBe(none.text);
  });

  it("bad format: core's own words", async () => {
    const s = await install();
    const res = await save(s.core, bo, s.b, fields(s.revision, BODY, "  "));
    expect([res.status, res.json!.state]).toEqual([400, "bad_format"]);
    expect(res.json!.message).toMatch(/title/i);
  });

  it("deleted while editing; the text didn't arrive", async () => {
    const s = await install();
    await s.core.deletePage(ana, { bundle: s.b, path: "memory/pricing.md", baseRevision: s.revision }, ai);
    const gone = await save(s.core, bo, s.b, fields(s.revision));
    expect([gone.status, gone.json!.state]).toEqual([409, "deleted"]);
    const noBody = await save(s.core, bo, s.b, { base: s.revision, title: "Pricing", description: "x", summary: "", body_json: "not json" });
    expect([noBody.status, noBody.json!.state]).toEqual([400, "no_body"]);
  });

  it("busy and storage not answering", async () => {
    const s = await install();
    for (const [code, state, status] of [
      ["locked", "locked", 409],
      ["unavailable", "unavailable", 503],
    ] as const) {
      const core: Core = { ...s.core, editPage: async () => Promise.reject(new Refused(code, "No.")) };
      const res = await save(core, bo, s.b, fields(s.revision));
      expect([res.status, res.json]).toEqual([status, { state }]);
    }
  });

  it("without the JSON header, the route answers as it always did", async () => {
    const s = await install();
    const res = await save(s.core, bo, s.b, fields(s.revision, BODY.replace("seat.", "seat!")), "text/html");
    expect([res.status, res.headers.get("location")]).toEqual([303, href(s.b, "/memory/pricing.md?done=saved")]);
  });
});
