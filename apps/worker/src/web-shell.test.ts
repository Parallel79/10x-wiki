/**
 * The app shell's left panel (UI-SPEC stage 1), through the web surface and
 * core on the in-memory adapters:
 *
 * - the panel lists every bundle the person can read, and only those;
 * - folders come from page paths, and the server opens the way to the
 *   current page;
 * - GET /b/<bundle>/tree?folder= returns one level, authorised by core: a
 *   missing bundle and one with no role get the same answer (A4), and POST
 *   gets 405;
 * - pages carry only our own script files, and no style attribute;
 * - a viewer's pages don't load the editor.
 *
 * Its markup alone (sorting, paging, escaping) is tested in
 * packages/surfaces/web/src/shell.test.ts.
 */
import { describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "@10x-wiki/adapter-memory";
import { createCore, type Core, type Principal } from "@10x-wiki/core";
import { CSP, handleWeb } from "@10x-wiki/surface-web";
import type { Identity } from "@10x-wiki/interfaces";

const ORIGIN = "https://wiki.test";
const CSRF = "s".repeat(43);
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin
const ana = person("ana"); // admin of Leadership and of Board
const bo = person("bo"); // contributor in Leadership
const cy = person("cy"); // viewer in Leadership
const dan = person("dan"); // install member, no bundle role
const ai = { trigger: "ai" } as const;

const identity: Identity = {
  provider: "test",
  signInUrl: () => "",
  completeSignIn: async () => ana,
  principal: () => null,
  revoke: async () => 0,
  storageCredential: async () => null,
};

const page = (title: string) =>
  `---\ntype: note\ntitle: "${title}"\ndescription: "About ${title.toLowerCase()}."\nsources:\n  - session:2026-12-04\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n\n${title}.\n`;

async function install() {
  const storage = new MemoryStorage();
  const permissions = new MemoryPermissions();
  const core = createCore({ version: "t", identity, permissions, storage, search: new MemorySearch(), coordination: new MemoryCoordination(), audit: new MemoryAudit() });
  const ctx = { principal: sam, credential: null };
  await permissions.setRole(ctx, "install", sam.email, "admin");
  for (const p of [ana, bo, cy, dan]) await permissions.setRole(ctx, "install", p.email, "member");
  const leadership = (await storage.createBundle(ctx, { name: "Leadership", description: "Decisions.", audience: "Leaders" })).id;
  const board = (await storage.createBundle(ctx, { name: "Board", description: "Board only.", audience: "Board" })).id;
  await permissions.setRole(ctx, leadership, ana.email, "admin");
  await permissions.setRole(ctx, leadership, bo.email, "contributor");
  await permissions.setRole(ctx, leadership, cy.email, "viewer");
  await permissions.setRole(ctx, board, ana.email, "admin");
  const files: Record<string, string> = {
    "memory/pricing.md": "Pricing",
    "memory/people/ana-ruiz.md": "Ana Ruiz",
    "memory/people/sam-lee.md": "Sam Lee",
    "memory/projects/atlas/plan.md": "Atlas plan",
    "memory/projects/atlas/risks.md": "Atlas risks",
    "memory/decisions/seats.md": "Seat pricing",
  };
  await core.save(
    ana,
    {
      bundle: leadership,
      summary: "sync: Kickoff",
      sourceId: "doc:kickoff",
      changes: [{ path: "raw/2026-12-02-kickoff.md", content: "Kickoff call.", baseRevision: null }, ...Object.entries(files).map(([path, title]) => ({ path, content: page(title), baseRevision: null }))],
    },
    ai,
  );
  await core.save(ana, { bundle: board, summary: "save: Target", changes: [{ path: "memory/target.md", content: page("Acquisition target"), baseRevision: null }] }, ai);
  return { core, leadership, board };
}

async function get(core: Core, who: Principal, path: string, init: RequestInit = {}) {
  const res = await handleWeb(new Request(new URL(path, ORIGIN), init), { core, principal: who, csrf: CSRF, version: "t", mcpUrl: `${ORIGIN}/mcp` });
  return { status: res.status, headers: res.headers, html: await res.text() };
}
const b = (id: string, rest = "") => `/b/${encodeURIComponent(id)}${rest}`;
/** The left panel, cut out of a page. */
const panel = (html: string) => html.slice(html.indexOf('<nav class="left"'), html.indexOf("</nav>", html.indexOf('<nav class="left"')) + 6);
/** Any <script> but one of our own files from /assets, empty, by address. */
const NOT_OUR_SCRIPT = /<script(?! src="\/assets\/[a-z]+\.js\?v=[\w.-]*"(?: defer)?><\/script>)/i;

describe("the left panel (UI-SPEC 2.2)", () => {
  it("lists every bundle the person can read, and only those, their own personal bundle first", async () => {
    const s = await install();
    const forBo = panel((await get(s.core, bo, "/")).html);
    expect(forBo).toContain(`href="${b(s.leadership)}"`);
    expect(forBo).not.toContain(`href="${b(s.board)}"`);
    expect(forBo).not.toContain("Board");
    const items = [...forBo.matchAll(/aria-level="1"[^>]*data-bundle="([^"]+)"/g)].map((m) => m[1]);
    expect(items).toHaveLength(2); // the personal bundle, then Leadership
    expect(items[1]).toBe(s.leadership);
    expect(forBo.indexOf('<span class="chip personal">personal</span>')).toBeLessThan(forBo.indexOf(">Leadership<"));

    const forAna = panel((await get(s.core, ana, "/")).html);
    expect(forAna.indexOf(">Board<")).toBeLessThan(forAna.indexOf(">Leadership<")); // A to Z after the personal one
    // An install admin with no role reads no bundle: only their own.
    const forSam = panel((await get(s.core, sam, "/admin/people")).html);
    expect(forSam).not.toContain("Leadership");
    expect(forSam).not.toContain("Board");
  });

  it("offers New bundle to install admins only, as a plain link to the existing form", async () => {
    const s = await install();
    const forSam = panel((await get(s.core, sam, "/")).html);
    expect(forSam).toContain('<div class="panel-actions" id="panel-actions">');
    expect(forSam).toMatch(/<a class="btn ghost small" id="new-bundle" href="\/admin\/bundles\/new"[^>]*>/);
    // Bundle admins and everyone else: no New bundle, and the row stays hidden until the script finds a bundle they can write in.
    for (const who of [ana, bo, cy, dan]) {
      const nav = panel((await get(s.core, who, b(s.leadership))).html);
      expect(nav).not.toContain('id="new-bundle"');
      expect(nav).toContain('<div class="panel-actions" id="panel-actions" hidden>');
    }
    // The form itself still refuses anyone but an install admin.
    expect((await get(s.core, ana, "/admin/bundles/new")).status).toBe(403);
  });

  it("builds folders from page paths, and opens the way to the current page", async () => {
    const s = await install();
    const res = await get(s.core, bo, b(s.leadership, "/memory/projects/atlas/plan.md"));
    expect(res.status).toBe(200);
    const nav = panel(res.html);
    expect(nav).toContain(`<a class="row l3" href="${b(s.leadership)}/memory/projects/atlas/plan.md" aria-current="page">`);
    expect(nav).toMatch(/aria-expanded="true" data-kind="folder" data-bundle="[^"]+" data-folder="projects"/);
    expect(nav).toMatch(/aria-expanded="true" data-kind="folder" data-bundle="[^"]+" data-folder="projects\/atlas"/);
    expect(nav).toMatch(/aria-expanded="false" data-kind="folder" data-bundle="[^"]+" data-folder="people"/);
    expect(nav).not.toContain("Ana Ruiz"); // a closed folder's level isn't sent
    expect(nav).toContain(">Pricing<");
    expect(nav).toContain(">Atlas risks<");
    // Folders first, A to Z; then pages, A to Z by title.
    const top = [...nav.matchAll(/aria-level="2"[^>]*data-(?:folder|path)="([^"]+)"/g)].map((m) => m[1]);
    expect(top).toEqual(["decisions", "people", "projects", "memory/pricing.md"]);
    // Never in the tree: the index, the log and raw/ (UI-SPEC answers 1 and 2).
    expect(nav).not.toMatch(/memory\/index\.md|memory\/log\.md|raw\//);
    // The description is the tooltip.
    expect(nav).toContain('title="About atlas plan."');
  });

  it("scopes Enter in the panel's search to the current bundle, with one click to all bundles", async () => {
    const s = await install();
    expect(panel((await get(s.core, bo, b(s.leadership))).html)).toContain(`<input type="hidden" name="b" value="${s.leadership}">`);
    expect(panel((await get(s.core, bo, "/")).html)).not.toContain('name="b"');
    const results = await get(s.core, bo, `/search?q=atlas&b=${s.leadership}`);
    expect(results.html).toContain('<a href="/search?q=atlas">Search all memory banks</a>');
  });

  it("marks a viewer's bundle, and a viewer's pages don't load the editor (answer 4)", async () => {
    const s = await install();
    const forCy = await get(s.core, cy, b(s.leadership, "/memory/pricing.md"));
    expect(panel(forCy.html)).toContain('<span class="chip role" title="You can read and search here. Ask a memory bank admin to change pages.">Viewer</span>');
    expect(forCy.html).not.toContain("editor.js");
    expect(forCy.html).toContain('<script src="/assets/shell.js?v=t"></script>');
    const forBo = await get(s.core, bo, b(s.leadership, "/edit/memory/pricing.md"));
    expect(forBo.html).toContain('<script src="/assets/editor.js?v=t" defer></script>');
    expect(panel(forBo.html)).toContain(`href="${b(s.leadership)}/memory/pricing.md" aria-current="page"`);
  });

  it("gives each person their own key for the panel's remembered state, without their email", async () => {
    const s = await install();
    const key = async (who: Principal) => /<meta name="wiki-user" content="([0-9a-f]+)">/.exec((await get(s.core, who, "/")).html)?.[1];
    const [k1, k2] = [await key(bo), await key(cy)];
    expect(k1).toMatch(/^[0-9a-f]{16}$/);
    expect(k2).toMatch(/^[0-9a-f]{16}$/);
    expect(k1).not.toBe(k2);
    expect(await key(bo)).toBe(k1);
  });
});

describe("GET /b/<bundle>/tree (UI-SPEC answer 3)", () => {
  it("returns one level at a time, as list items", async () => {
    const s = await install();
    const level = async (folder: string) => {
      const res = await get(s.core, bo, `${b(s.leadership, "/tree")}?folder=${encodeURIComponent(folder)}`);
      expect(res.status).toBe(200);
      expect(res.html).not.toMatch(/<html|<nav|<main/);
      return res.html;
    };
    const top = await level("");
    expect([...top.matchAll(/data-(?:folder|path)="([^"]+)"/g)].map((m) => m[1])).toEqual(["decisions", "people", "projects", "memory/pricing.md"]);
    expect(top).toContain('aria-level="2"');
    expect(top).not.toContain("Ana Ruiz");
    const people = await level("people");
    expect(people).toContain(">Ana Ruiz<");
    expect(people).toContain(">Sam Lee<");
    expect(people).toContain('aria-level="3"');
    const projects = await level("projects");
    expect(projects).toContain('data-folder="projects/atlas"');
    expect(projects).not.toContain("Atlas plan"); // that's the next level
    expect(await level("projects/atlas")).toContain('aria-level="4"');
    expect(await level("nowhere")).toContain("No pages here");
  });

  it("has the strict headers, and refuses POST", async () => {
    const s = await install();
    const res = await get(s.core, bo, `${b(s.leadership, "/tree")}?folder=`);
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const post = await get(s.core, bo, `${b(s.leadership, "/tree")}?folder=`, { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET");
  });

  it("answers a bundle that doesn't exist and one you have no role on the same way (A4)", async () => {
    const s = await install();
    const board = await get(s.core, bo, `${b(s.board, "/tree")}?folder=`);
    const missing = await get(s.core, bo, `${b("no-such-bundle", "/tree")}?folder=`);
    expect(board.status).toBe(403);
    expect([missing.status, missing.html]).toEqual([board.status, board.html]);
    expect(board.html).not.toContain("Acquisition target");
    // Someone with no role in Leadership gets the same for it too.
    const dans = await get(s.core, dan, `${b(s.leadership, "/tree")}?folder=people`);
    expect(dans.status).toBe(403);
    expect(dans.html).not.toContain("Ana Ruiz");
    // Malformed input is answered alike for every bundle.
    for (const q of ["?folder=..", "?folder=people/../..", "?folder=%2Fetc", "?after=-1", "?after=x"]) {
      const a = await get(s.core, bo, b(s.board, "/tree") + q);
      const c = await get(s.core, bo, b(s.leadership, "/tree") + q);
      expect([q, a.status, a.html]).toEqual([q, 404, c.html]);
    }
    expect((await get(s.core, bo, b(s.leadership, "/tree/memory/people"))).status).toBe(404);
  });
});

describe("POST /b/<bundle>/folder: New folder (D174)", () => {
  /** A POST as the host hands it over, after its origin and token checks. */
  async function post(core: Core, who: Principal, path: string, fields: Record<string, string>, json = true) {
    const res = await handleWeb(new Request(new URL(path, ORIGIN), { method: "POST", headers: json ? { accept: "application/json" } : {} }), { core, principal: who, csrf: CSRF, version: "t", mcpUrl: `${ORIGIN}/mcp`, form: new URLSearchParams({ csrf: CSRF, ...fields }) });
    return { status: res.status, headers: res.headers, text: await res.text() };
  }

  it("makes the folder at once; it shows in the tree and the panel, empty, and stays", async () => {
    const s = await install();
    const made = await post(s.core, bo, b(s.leadership, "/folder"), { parent: "", name: "clients" });
    expect(made.status).toBe(200);
    expect(made.headers.get("content-type")).toContain("application/json");
    expect(made.headers.get("cache-control")).toBe("no-store, private");
    expect(JSON.parse(made.text)).toEqual({ state: "created", folder: "clients" });
    expect(JSON.parse((await post(s.core, bo, b(s.leadership, "/folder"), { parent: "clients", name: "acme" })).text)).toEqual({ state: "created", folder: "clients/acme" });
    const top = (await get(s.core, bo, `${b(s.leadership, "/tree")}?folder=`)).html;
    expect([...top.matchAll(/data-(?:folder|path)="([^"]+)"/g)].map((m) => m[1])).toEqual(["clients", "decisions", "people", "projects", "memory/pricing.md"]);
    const clients = (await get(s.core, bo, `${b(s.leadership, "/tree")}?folder=clients`)).html;
    expect(clients).toContain('data-folder="clients/acme"');
    expect((await get(s.core, bo, `${b(s.leadership, "/tree")}?folder=clients/acme`)).html).toContain("No pages here");
    // The page's own panel lists it too, and its form carries the session's token.
    const nav = panel((await get(s.core, bo, b(s.leadership))).html);
    expect(nav).toContain('data-folder="clients"');
    expect(nav).toContain(`<input type="hidden" name="csrf" value="${CSRF}">`);
    expect(nav).not.toContain(".keep");
  });

  it("says why not: a folder that's there, a bad name, a viewer; the same for no role and no bundle (A4)", async () => {
    const s = await install();
    const answer = async (who: Principal, bundle: string, fields: Record<string, string>) => {
      const res = await post(s.core, who, b(bundle, "/folder"), fields);
      return { status: res.status, ...(JSON.parse(res.text) as { state: string; message?: string }) };
    };
    expect(await answer(bo, s.leadership, { parent: "", name: "people" })).toMatchObject({ status: 400, state: "bad_format", message: expect.stringContaining("already a folder called people") });
    for (const name of ["People", "q1 plans", "..", ".keep", ""]) expect(await answer(bo, s.leadership, { parent: "", name })).toMatchObject({ status: 400, state: "bad_format" });
    expect(await answer(bo, s.leadership, { parent: "../raw", name: "x" })).toMatchObject({ status: 400 });
    expect(await answer(cy, s.leadership, { parent: "", name: "clients" })).toMatchObject({ status: 403, state: "read_only" });
    const noRole = await answer(bo, s.board, { parent: "", name: "clients" });
    expect(noRole).toMatchObject({ status: 403, state: "no_access" });
    expect(await answer(bo, "no-such-bundle", { parent: "", name: "clients" })).toEqual(noRole);
    expect((await get(s.core, ana, `${b(s.board, "/tree")}?folder=`)).html).not.toContain("clients");
  });

  it("refuses GET; a POST without the JSON header goes back to the bundle", async () => {
    const s = await install();
    const res = await get(s.core, bo, b(s.leadership, "/folder"));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    const plain = await post(s.core, bo, b(s.leadership, "/folder"), { parent: "", name: "clients" }, false);
    expect(plain.status).toBe(303);
    expect(plain.headers.get("location")).toBe(b(s.leadership));
  });

  it("a folder's .keep isn't a page: opening it answers as a page that isn't there", async () => {
    const s = await install();
    await post(s.core, bo, b(s.leadership, "/folder"), { parent: "", name: "clients" });
    const keep = await get(s.core, bo, b(s.leadership, "/memory/clients/.keep"));
    const missing = await get(s.core, bo, b(s.leadership, "/memory/clients/nothing.md"));
    expect(keep.status).toBe(404);
    expect(keep.status).toBe(missing.status);
    expect(keep.html).toContain("no page memory/clients/.keep");
    // History names the folder, not its .keep.
    const history = (await get(s.core, bo, b(s.leadership, "/history"))).html;
    expect(history).toContain("Folder clients");
    expect(history).not.toContain("clients/.keep");
  });
});

/** The right panel, cut out of a page. */
const right = (html: string) => html.slice(html.indexOf('<aside class="right"'), html.indexOf("</aside>", html.indexOf('<aside class="right"')) + 8);

describe("the right panel (UI-SPEC 2.5)", () => {
  it("is a landmark outside the page, closed until opened, with a toggle in the header and a shortcuts list", async () => {
    const s = await install();
    const html = (await get(s.core, bo, b(s.leadership, "/memory/pricing.md"))).html;
    expect(right(html)).toMatch(/^<aside class="right" id="right" aria-labelledby="right-h">.*<h2 id="right-h">Page and memory bank<\/h2>/s);
    expect(html.indexOf('<aside class="right"')).toBeGreaterThan(html.indexOf("</main>"));
    expect(html).toContain('id="btn-right" aria-controls="right"');
    expect(html).toContain('<dialog class="dialog" id="keys" aria-labelledby="keys-h">');
    expect(html).not.toContain("right-open"); // opened by shell.js (remembered on a desktop) or by #right
  });

  it("shows a page's history, Undo and Delete by the role table, and the bundle's log", async () => {
    const s = await install();
    await s.core.editPage(bo, { bundle: s.leadership, path: "memory/pricing.md", baseRevision: (await s.core.read(bo, s.leadership, "memory/pricing.md")).revision, title: "Pricing", description: "About pricing.", body: "Per seat.\n", summary: "Monthly billing" }, { trigger: "web" });
    const forCy = right((await get(s.core, cy, b(s.leadership, "/memory/pricing.md"))).html);
    const forBo = right((await get(s.core, bo, b(s.leadership, "/memory/pricing.md"))).html);
    for (const r of [forCy, forBo]) {
      expect(r).toContain('<span class="what">Monthly billing</span>');
      expect(r).toContain(`href="${b(s.leadership, "/history")}?page=memory%2Fpricing.md">Full history</a>`);
      expect(r).toContain('<p class="path">memory/pricing.md</p>');
      expect(r).toContain("Written by 10x Wiki after every change.");
      expect(r).toMatch(/<li><time datetime="\d{4}-\d{2}-\d{2}">[^<]+<\/time> · [a-z]+ Monthly billing/);
      expect(r).not.toContain("Members</a>");
    }
    expect([forCy.includes("/undo/"), forCy.includes("Delete page"), forCy.includes("New page")]).toEqual([false, false, false]);
    expect([forBo.includes("/undo/"), forBo.includes("Delete page"), forBo.includes("New page")]).toEqual([true, true, true]);
    expect(right((await get(s.core, ana, b(s.leadership))).html)).toContain(`href="${b(s.leadership, "/members")}"`);
  });

  it("offers Remove source on a source to bundle admins only", async () => {
    const s = await install();
    const src = b(s.leadership, "/raw/2026-12-02-kickoff.md");
    expect(right((await get(s.core, bo, src)).html)).not.toContain("Remove source");
    expect(right((await get(s.core, ana, src)).html)).toContain(`href="${b(s.leadership, "/remove/raw/2026-12-02-kickoff.md")}"`);
  });

  it("is the same for a bundle that doesn't exist and one you have no role on (A4), and empty outside a bundle", async () => {
    const s = await install();
    const empty = right((await get(s.core, bo, "/")).html);
    expect(empty).toContain("Open a memory bank or a page");
    for (const rest of ["", "/memory/target.md", "/raw/x.md", "/history"]) {
      const real = right((await get(s.core, bo, b(s.board, rest))).html);
      const none = right((await get(s.core, bo, b("memory:no-such-bundle", rest))).html);
      expect([rest, real]).toEqual([rest, none]);
      expect(real).toBe(empty);
    }
  });
});

describe("no page carries a style attribute or inline script (UI-SPEC 4)", () => {
  it("on every kind of page, for every role", async () => {
    const s = await install();
    for (const [who, path] of [
      [bo, "/"],
      [bo, b(s.leadership)],
      [bo, b(s.leadership, "/memory/people/ana-ruiz.md")],
      [bo, b(s.leadership, "/edit/memory/people/ana-ruiz.md")],
      [bo, b(s.leadership, "/new")],
      [bo, b(s.leadership, "/history")],
      [bo, b(s.leadership, "/raw/2026-12-02-kickoff.md")],
      [cy, b(s.leadership, "/memory/pricing.md")],
      [ana, b(s.leadership, "/members")],
      [sam, "/admin/people"],
      [bo, "/search?q=atlas"],
      [bo, b(s.board)],
      [bo, b(s.leadership, "/memory/nope.md")],
      [bo, `${b(s.leadership, "/tree")}?folder=people`],
    ] as const) {
      const res = await get(s.core, who, path);
      expect(res.html, path).not.toMatch(NOT_OUR_SCRIPT);
      expect(res.html, path).not.toMatch(/\sstyle=|<style/i);
      expect(res.html, path).not.toMatch(/\son[a-z]+=/i);
    }
  });
});
