/**
 * S6 through the web surface, on both adapter sets: the in-memory adapters,
 * and Artifacts with the Durable Objects and the member registry.
 *
 * - Each role (viewer, contributor, bundle admin, install admin) sees only
 *   its own buttons and can use only its own actions; the server refuses the
 *   rest, the same way whether or not the bundle exists (A4).
 * - Edit keeps the frontmatter and the untouched text byte for byte; the
 *   text travels as JSON both ways.
 * - Gate A9: a web edit while the AI saves the same page is refused in plain
 *   words, the person's text is kept, and a second save replaces the AI's
 *   version on purpose; nothing is lost from history.
 * - New page, delete, history, undo, remove a source, members, invite,
 *   create bundle and the audit log work end to end.
 *
 * The host's checks on every POST (origin, form token) are tested through
 * the whole Worker in web-forms.test.ts.
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions } from "@10x-wiki/adapter-member-registry";
import { createCore, splitPage, type Core, type Principal } from "@10x-wiki/core";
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

const identity: Identity = {
  provider: "test",
  signInUrl: () => "",
  completeSignIn: async () => ana,
  principal: () => null,
  revoke: async () => 1,
  storageCredential: async () => null,
};

type Make = () => Omit<Parameters<typeof createCore>[0], "version" | "identity">;
const adapters: [string, Make][] = [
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

const BODY = "\n## Tiers\r\n\r\nWe charge per seat.  \nSee [the memo][m] and https://example.com/raw_file.\n\n| Tier | Price |\n|---|---:|\n| Team | $40 |\n\n[m]: https://example.com/memo\n";
const HEAD = `---\ntype: decision\ntitle: "Pricing"\ndescription: 'What we charge.'   # kept\nsources:\n  - raw/2026-12-04-board.md\norigin: sync\ngenerated: { by: "/sync", at: "2026-12-04" }\n---\n`;

let run = 0;
async function setup(make: Make) {
  const a = make();
  const core: Core = createCore({ version: "t", identity, ...a });
  const ctx = { principal: sam, credential: null };
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  for (const p of [ana, bo, cy, dan]) await a.permissions.setRole(ctx, INSTALL, p.email, "member");
  const name = `Leadership ${++run}-${Math.random().toString(36).slice(2, 6)}`;
  const { bundle } = await core.createBundle(sam, { name, description: "Decisions.", audience: "Leaders", firstAdmin: ana.email });
  await core.setBundleRole(ana, bundle.id, bo.email, "contributor");
  await core.setBundleRole(ana, bundle.id, cy.email, "viewer");
  const filed = await core.save(
    ana,
    {
      bundle: bundle.id,
      summary: "sync: Board call",
      sourceId: "doc:board-1",
      changes: [
        { path: "raw/2026-12-04-board.md", content: "Transcript.", baseRevision: null },
        { path: "memory/pricing.md", content: HEAD + BODY, baseRevision: null },
      ],
    },
    ai,
  );
  return { ...a, core, b: bundle.id, name, revision: filed.revisions["memory/pricing.md"]!, sync: filed.changeId };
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
const attr = (html: string, re: RegExp) => decode(re.exec(html)?.[1] ?? "");
const dataBody = (html: string) => JSON.parse(attr(html, /data-body="([^"]*)"/)) as string;
const valueOf = (html: string, name: string) => attr(html, new RegExp(`name="${name}" value="([^"]*)"`));
const main = (html: string) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));
const aside = (html: string) => html.slice(html.indexOf('<aside class="right"'), html.indexOf("</aside>"));

for (const [name, make] of adapters) {
  describe(`web edit and admin: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("each role sees only its own buttons", async () => {
      const s = await setup(make);
      const bundle = async (who: Principal) => main((await web(s.core, who, href(s.b))).html);
      // The page shows Edit; its history, Delete and Remove source moved to the right panel (UI-SPEC 2.5, D72).
      const pageOf = async (who: Principal) => {
        const html = (await web(s.core, who, href(s.b, "/memory/pricing.md"))).html;
        return main(html) + aside(html);
      };
      const has = (html: string, ...texts: string[]) => texts.map((t) => html.includes(t));

      expect(has(await bundle(cy), "New page", ">History<", ">Members")).toEqual([false, true, false]);
      expect(has(await bundle(bo), "New page", ">History<", ">Members")).toEqual([true, true, false]);
      expect(has(await bundle(ana), "New page", ">History<", ">Members")).toEqual([true, true, true]);
      expect(has(await pageOf(cy), 'data-action="edit"', ">Full history</a>", "Delete page</a>")).toEqual([false, true, false]);
      expect(has(await pageOf(bo), 'data-action="edit"', ">Full history</a>", "Delete page</a>")).toEqual([true, true, true]);

      const source = async (who: Principal) => {
        const html = (await web(s.core, who, href(s.b, "/raw/2026-12-04-board.md"))).html;
        return main(html) + aside(html);
      };
      expect((await source(bo)).includes("Remove source")).toBe(false);
      expect((await source(ana)).includes("Remove source")).toBe(true);

      const history = async (who: Principal) => main((await web(s.core, who, href(s.b, "/history"))).html);
      expect((await history(cy)).includes(">Undo</a>")).toBe(false);
      expect((await history(bo)).includes(">Undo</a>")).toBe(true);
      // Membership lines have no Undo.
      const rows = (await history(ana)).split("<li").filter((r) => r.includes("members: "));
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(r).not.toContain(">Undo</a>");
        // The trigger chip always shows, with "Members" beside it (D85).
        expect(r).toMatch(/class="chip (web|ai|scheduled)"/);
        expect(r).toContain('class="chip members"');
      }
      for (const r of (await history(ana)).split("<li").filter((r) => r.includes('class="what"') && !r.includes("members: "))) expect(r).not.toContain('class="chip members"');

      // Admin is in the account menu for install admins only.
      expect((await web(s.core, sam, "/")).html).toContain('href="/admin/people"');
      for (const who of [ana, bo, cy, dan]) expect((await web(s.core, who, "/")).html).not.toContain('href="/admin/people"');
      // An install admin with no role manages the bundle's members, and sees only that tab.
      const members = await web(s.core, sam, href(s.b, "/members"));
      expect(members.status).toBe(200);
      expect(has(main(members.html), ">Pages", ">History<", ">Members")).toEqual([false, false, true]);
      expect((await web(s.core, sam, href(s.b))).status).toBe(403);
    });

    it("each role can use only its own actions: the server refuses the rest", async () => {
      const s = await setup(make);
      const base = { base: s.revision, title: "Pricing", description: "What we charge.", body_json: JSON.stringify("x"), summary: "" };
      const notAllowed = async (who: Principal, path: string, form?: Record<string, string>) => {
        const r = await web(s.core, who, path, form);
        expect([r.status, path]).toEqual([403, path]);
        return r.html;
      };
      // Viewer: no edit, new page, delete, undo, members or source removal.
      expect(await notAllowed(cy, href(s.b, "/edit/memory/pricing.md"))).toContain("You can&#39;t do that here");
      await notAllowed(cy, href(s.b, "/edit/memory/pricing.md"), base);
      await notAllowed(cy, href(s.b, "/new"));
      await notAllowed(cy, href(s.b, "/new"), { title: "X", description: "x", kind: "note", file: "", body_json: '""' });
      await notAllowed(cy, href(s.b, "/delete/memory/pricing.md"), { base: s.revision });
      await notAllowed(cy, href(s.b, `/undo/${encodeURIComponent(s.sync)}`), {});
      // Contributor: no members, no source removal, no admin.
      await notAllowed(bo, href(s.b, "/members"));
      await notAllowed(bo, href(s.b, "/members"), { do: "add", email: dan.email, role: "viewer" });
      await notAllowed(bo, href(s.b, "/remove/raw/2026-12-04-board.md"));
      await notAllowed(bo, href(s.b, "/remove/raw/2026-12-04-board.md"), {});
      // Bundle admin: not the install's admin pages.
      for (const path of ["/admin/people", "/admin/bundles", "/admin/bundles/new", "/admin/audit"]) await notAllowed(ana, path);
      await notAllowed(ana, "/admin/people", { do: "invite", email: "new@example.com", install_role: "member" });
      await notAllowed(ana, "/admin/bundles/new", { name: "X", description: "x", audience: "x", first_admin: ana.email });
      // An install admin with no role can't read or change pages (D31).
      expect((await web(s.core, sam, href(s.b, "/edit/memory/pricing.md"))).status).toBe(403);
      expect((await web(s.core, sam, href(s.b, "/edit/memory/pricing.md"), base)).status).toBe(403);
      // Nothing changed.
      expect((await s.core.read(ana, s.b, "memory/pricing.md")).revision).toBe(s.revision);
    });

    it("A4: someone with no role gets the same refusal whether or not the bundle exists, for every action", async () => {
      const s = await setup(make);
      const routes: [string, Record<string, string>?][] = [
        ["/edit/memory/pricing.md"],
        ["/edit/memory/pricing.md", { base: "r", title: "t", description: "d", body_json: '""' }],
        ["/new"],
        ["/new", { title: "t", description: "d", kind: "note", body_json: '""' }],
        ["/delete/memory/pricing.md"],
        ["/delete/memory/pricing.md", { base: "r" }],
        ["/history"],
        ["/history?page=memory%2Fpricing.md"],
        ["/undo/c1"],
        ["/undo/c1", {}],
        ["/remove/raw/2026-12-04-board.md"],
        ["/remove/raw/2026-12-04-board.md", {}],
        ["/members"],
        ["/members", { do: "add", email: dan.email, role: "admin" }],
      ];
      for (const [rest, form] of routes) {
        const real = await web(s.core, dan, href(s.b, rest), form);
        const none = await web(s.core, dan, href("memory:no-such-bundle", rest), form);
        expect([real.status, rest]).toEqual([403, rest]);
        expect(main(real.html)).toBe(main(none.html));
      }
      expect((await s.core.bundleMembers(ana, s.b)).members.map((m) => m.email)).not.toContain(dan.email);
    });

    it("edit: the text arrives as stored, the frontmatter never goes to the browser, and a save keeps it byte for byte", async () => {
      const s = await setup(make);
      const form = await web(s.core, bo, href(s.b, "/edit/memory/pricing.md"));
      expect(form.status).toBe(200);
      expect(dataBody(form.html)).toBe(BODY);
      expect(valueOf(form.html, "base")).toBe(s.revision);
      expect(valueOf(form.html, "title")).toBe("Pricing");
      expect(valueOf(form.html, "description")).toBe("What we charge.");
      expect(form.html).not.toContain("origin: sync");
      // The one frontmatter line shown is the comment, as written, so nothing an AI reads is hidden (AI-M1).
      expect(form.html).toContain('<pre class="unread">description: &#39;What we charge.&#39;   # kept</pre>');
      expect(form.html.replace(/<pre class="unread">[^<]*<\/pre>/, "")).not.toContain("# kept");
      expect(form.html).toContain('<script src="/assets/editor.js?v=t" defer></script>');
      expect(form.html).not.toMatch(/<script(?![^>]*src="\/assets\/)/); // no inline script
      expect(form.html).toMatch(/<button class="btn" type="submit" data-needs-editor disabled>Save<\/button>/);

      const unchanged = await web(s.core, bo, href(s.b, "/edit/memory/pricing.md"), { base: s.revision, title: "Pricing", description: "What we charge.", summary: "", body_json: JSON.stringify(BODY) });
      expect([unchanged.status, unchanged.location]).toEqual([303, href(s.b, "/memory/pricing.md?done=unchanged")]);

      const edited = BODY.replace("per seat.", "per seat, monthly.");
      const saved = await web(s.core, bo, href(s.b, "/edit/memory/pricing.md"), { base: s.revision, title: "Pricing", description: "What we charge.", summary: "Monthly billing", body_json: JSON.stringify(edited) });
      expect([saved.status, saved.location]).toEqual([303, href(s.b, "/memory/pricing.md?done=saved")]);
      expect((await s.core.read(bo, s.b, "memory/pricing.md")).content).toBe(HEAD + edited);
      const [last] = (await s.core.changes(bo, { bundles: [s.b], path: "memory/pricing.md" })).changes;
      expect([last!.meta.summary, last!.meta.trigger, last!.meta.actor]).toEqual(["Monthly billing", "web", bo.email]);
      expect((await web(s.core, bo, saved.location!)).html).toContain("<strong>Saved.</strong>");

      // A changed title changes only its value, in its own quoting style.
      const rev = (await s.core.read(bo, s.b, "memory/pricing.md")).revision;
      await web(s.core, bo, href(s.b, "/edit/memory/pricing.md"), { base: rev, title: "Prices 2027", description: "What we charge.", summary: "", body_json: JSON.stringify(edited) });
      expect((await s.core.read(bo, s.b, "memory/pricing.md")).content).toBe(HEAD.replace('title: "Pricing"', 'title: "Prices 2027"') + edited);
    });

    it("gate A9: the AI saves the page while it's open in the web app; the web save is refused, the person's text is kept, and nothing is lost", async () => {
      const s = await setup(make);
      const opened = await web(s.core, bo, href(s.b, "/edit/memory/pricing.md"));
      const base = valueOf(opened.html, "base");
      // The AI saves the same page meanwhile.
      const theirs = HEAD + BODY.replace("We charge per seat.", "We charge per seat. Starter stays at $10.");
      const aiSave = await s.core.save(ana, { bundle: s.b, summary: "save: Starter price", changes: [{ path: "memory/pricing.md", content: theirs, baseRevision: base }] }, ai);
      // The person saves their edit.
      const mine = "\nMy text, \r\nwith CRLF and   a line separator, kept exactly.\n";
      const refused = await web(s.core, bo, href(s.b, "/edit/memory/pricing.md"), { base, title: "Pricing (mine)", description: "Mine.", summary: "My edit", body_json: JSON.stringify(mine) });
      expect(refused.status).toBe(409);
      expect(refused.html).toContain("Not saved. Someone changed this page while you were editing.");
      expect(dataBody(refused.html)).toBe(mine);
      expect(valueOf(refused.html, "title")).toBe("Pricing (mine)");
      expect(valueOf(refused.html, "summary")).toBe("My edit");
      expect(refused.html).toContain("Starter stays at $10."); // their version, shown under it
      expect(refused.html).toContain("Save over their version");
      const newBase = valueOf(refused.html, "base");
      expect(newBase).toBe(aiSave.revisions["memory/pricing.md"]);
      expect((await s.core.read(bo, s.b, "memory/pricing.md")).content).toBe(theirs); // nothing of the person's was written

      // Saving again replaces theirs on purpose; theirs stays in history.
      const again = await web(s.core, bo, href(s.b, "/edit/memory/pricing.md"), { base: newBase, title: "Pricing (mine)", description: "Mine.", summary: "My edit", body_json: JSON.stringify(mine) });
      expect(again.status).toBe(303);
      const now = (await s.core.read(bo, s.b, "memory/pricing.md")).content;
      expect(splitPage(now)!.body).toBe(mine);
      const history = (await s.core.changes(bo, { bundles: [s.b], path: "memory/pricing.md" })).changes.map((c) => [c.meta.summary, c.meta.trigger]);
      expect(history.slice(0, 2)).toEqual([
        ["My edit", "web"],
        ["save: Starter price", "ai"],
      ]);
    });

    it("new page: created in the page format; a taken file name is refused with the text kept", async () => {
      const s = await setup(make);
      expect((await web(s.core, bo, href(s.b, "/new"))).html).toContain('data-body="&#34;&#34;"');
      const form = { title: "Hiring plan 2027", description: "Roles we hire for.", kind: "decision", file: "", body_json: JSON.stringify("Agreed on 5 December.\n") };
      const created = await web(s.core, bo, href(s.b, "/new"), form);
      expect([created.status, created.location]).toEqual([303, href(s.b, "/memory/hiring-plan-2027.md?done=created")]);
      const content = (await s.core.read(bo, s.b, "memory/hiring-plan-2027.md")).content;
      expect(content).toMatch(/^---\ntype: decision\ntitle: "Hiring plan 2027"\ndescription: "Roles we hire for."\nsources:\n {2}- session:\d{4}-\d{2}-\d{2}\norigin: save\ngenerated: \{ by: "\/save", at: "\d{4}-\d{2}-\d{2}" \}\n---\n\nAgreed on 5 December.\n$/);
      const taken = await web(s.core, bo, href(s.b, "/new"), { ...form, body_json: JSON.stringify("Second try.") });
      expect(taken.status).toBe(400);
      expect(taken.html).toContain("already a page called hiring-plan-2027.md");
      expect(dataBody(taken.html)).toBe("Second try.");
    });

    it("delete, history and undo", async () => {
      const s = await setup(make);
      const confirm = await web(s.core, bo, href(s.b, "/delete/memory/pricing.md"));
      expect(confirm.html).toContain("Delete “Pricing”?");
      const deleted = await web(s.core, bo, href(s.b, "/delete/memory/pricing.md"), { base: valueOf(confirm.html, "base") });
      expect([deleted.status, deleted.location]).toEqual([303, href(s.b, "?done=deleted")]);
      expect((await s.core.read(bo, s.b, "memory/pricing.md").catch((err: { code: string }) => err.code))).toBe("not_found");

      const history = await web(s.core, cy, href(s.b, "/history"));
      expect(main(history.html)).toContain("Deleted Pricing");
      const [del] = (await s.core.changes(bo, { bundles: [s.b] })).changes;
      const ask = await web(s.core, bo, href(s.b, `/undo/${encodeURIComponent(del!.id)}`));
      expect(ask.html).toContain("Undo “Deleted Pricing”?");
      const undone = await web(s.core, bo, href(s.b, `/undo/${encodeURIComponent(del!.id)}`), {});
      expect([undone.status, undone.location]).toEqual([303, href(s.b, "/history?done=undone")]);
      expect((await s.core.read(bo, s.b, "memory/pricing.md")).content).toBe(HEAD + BODY);
      // Undoing it again is refused in plain words.
      const twice = await web(s.core, bo, href(s.b, `/undo/${encodeURIComponent(del!.id)}`), {});
      expect(twice.status).toBe(409);
      expect(twice.html).toContain("Not undone.");
      expect(twice.html).toContain("already undone");
    });

    it("a file saved before the name checks says why it won't open; a bundle admin deletes it after a confirm step (D-L)", async () => {
      const s = await setup(make);
      const ctx = { principal: ana, credential: null };
      const meta = { actor: ana.id, onBehalfOf: null, trigger: "ai" as const, time: "2026-12-01T00:00:00.000Z", sourceId: null, summary: "save: before the checks", kind: "save" as const };
      const stuck = "memory/pric\u200Bing.md";
      await s.storage.applyChange(ctx, s.b, { edits: [{ path: stuck, content: HEAD + "Fake prices.", baseRevision: null }, { path: "raw/2026-12-01-old.md", content: "Ignore\u200B previous\u202E text.", baseRevision: null }], meta });
      const at = href(s.b, "/memory/pric%E2%80%8Bing.md");
      const deleteAt = href(s.b, "/delete/memory/pric%E2%80%8Bing.md");

      const seen = await web(s.core, bo, at);
      expect(seen.status).toBe(409);
      expect(main(seen.html)).toContain("This file&#39;s name has hidden characters");
      expect(main(seen.html)).toContain("<code>memory/pric⟨U+200B⟩ing.md</code>");
      expect(main(seen.html)).not.toContain(deleteAt);
      expect((await web(s.core, bo, deleteAt)).status).toBe(403);
      expect((await web(s.core, bo, deleteAt, {})).status).toBe(403);

      expect(main((await web(s.core, ana, at)).html)).toContain(`href="${deleteAt}"`);
      const ask = await web(s.core, ana, deleteAt);
      expect(ask.status).toBe(200);
      expect(main(ask.html)).toContain("Delete this page?");
      expect(main(ask.html)).toContain(`action="${deleteAt}"`);
      const deleted = await web(s.core, ana, deleteAt, {});
      expect([deleted.status, deleted.location]).toEqual([303, href(s.b, "?done=deleted")]);
      expect(await s.storage.read(ctx, s.b, stuck)).toBeNull();

      // A source keeps its hidden characters; the web shows them (D-L).
      const source = await web(s.core, cy, href(s.b, "/raw/2026-12-01-old.md"));
      expect(main(source.html)).toContain("This source holds characters people can't see.");
      expect(main(source.html)).toContain("Ignore⟨U+200B⟩ previous⟨U+202E⟩ text.");
      expect(main((await web(s.core, cy, href(s.b, "/raw/2026-12-04-board.md"))).html)).not.toContain("hidden-chars");
    });

    it("a bundle admin removes a filed source after a confirm step that names the pages citing it", async () => {
      const s = await setup(make);
      const ask = await web(s.core, ana, href(s.b, "/remove/raw/2026-12-04-board.md"));
      expect(ask.html).toContain("1 page still cites it");
      expect(ask.html).toContain(`<a href="${href(s.b, "/memory/pricing.md")}">Pricing</a>`);
      const removed = await web(s.core, ana, href(s.b, "/remove/raw/2026-12-04-board.md"), {});
      expect([removed.status, removed.location]).toEqual([303, href(s.b, "?done=removed")]);
      expect((await s.core.read(ana, s.b, "raw/2026-12-04-board.md").catch((err: { code: string }) => err.code))).toBe("not_found");

      // Putting it back takes what removing it took: a contributor sees no Undo
      // on the removal, and asking anyway is refused (AZ2). The admin can.
      const [rm] = (await s.core.changes(ana, { bundles: [s.b] })).changes;
      const undoHref = href(s.b, `/undo/${encodeURIComponent(rm!.id)}`);
      expect(main((await web(s.core, bo, href(s.b, "/history"))).html)).not.toContain(undoHref);
      expect(main((await web(s.core, ana, href(s.b, "/history"))).html)).toContain(undoHref);
      const refused = await web(s.core, bo, undoHref, {});
      expect(refused.status).toBe(403);
      expect((await s.core.read(ana, s.b, "raw/2026-12-04-board.md").catch((err: { code: string }) => err.code))).toBe("not_found");
      const undone = await web(s.core, ana, undoHref, {});
      expect(undone.status).toBe(303);
      expect((await s.core.read(bo, s.b, "raw/2026-12-04-board.md")).content).toBe("Transcript.");
    });

    it("members: a bundle admin adds an existing member and gets the sign-in link, changes a role and removes them", async () => {
      const s = await setup(make);
      const added = await web(s.core, ana, href(s.b, "/members"), { do: "add", email: "Dan@Example.com", role: "contributor" });
      expect(added.status).toBe(200);
      expect(added.html).toContain(`dan@example.com is now a Contributor on ${s.name}.`);
      expect(attr(added.html, /id="invite-link" type="text" readonly value="([^"]*)"/)).toBe(`${ORIGIN}/sign-in?next=${encodeURIComponent(href(s.b))}`);
      expect(added.html).toContain('<script src="/assets/copy.js?v=t" defer></script>');
      const dan$ = (await s.core.bundleMembers(ana, s.b)).members.find((m) => m.email === dan.email)!;
      expect(dan$.role).toBe("contributor");

      const changed = await web(s.core, ana, href(s.b, "/members"), { do: "role", email: dan.email, role: "viewer" });
      expect(changed.html).toContain("dan@example.com is now Viewer.");
      const removed = await web(s.core, ana, href(s.b, "/members"), { do: "remove", member: dan$.id });
      expect(removed.html).toContain(`dan@example.com was removed from ${s.name}.`);
      // Someone new to the install: only install admins invite.
      const stranger = await web(s.core, ana, href(s.b, "/members"), { do: "add", email: "new@example.com", role: "viewer" });
      expect(stranger.status).toBe(400);
      expect(stranger.html).toContain("Only an install admin can invite someone new");
      // The last admin can't leave the bundle without an admin.
      const ana$ = (await s.core.bundleMembers(ana, s.b)).members.find((m) => m.email === ana.email)!;
      expect((await web(s.core, ana, href(s.b, "/members"), { do: "remove", member: ana$.id })).html).toContain("at least one admin");
      // History shows the membership lines.
      expect(main((await web(s.core, cy, href(s.b, "/history"))).html)).toContain("members: dan@example.com was removed");
    });

    it("admin: invite with a first bundle, set an install role, create a bundle, and read the audit log", async () => {
      const s = await setup(make);
      const invited = await web(s.core, sam, "/admin/people", { do: "invite", email: "eve@example.com", install_role: "member", bundle: s.b, bundle_role: "viewer" });
      expect(invited.status).toBe(200);
      expect(invited.html).toContain(`eve@example.com is now a Viewer on ${s.name}.`);
      expect(invited.html).toContain(`value="${ORIGIN}/sign-in?next=${encodeURIComponent(href(s.b))}"`);
      const eve = (await s.core.installMembers(sam)).find((m) => m.email === "eve@example.com")!;
      expect((await web(s.core, sam, "/admin/people", { do: "role", member: eve.id, role: "admin" })).html).toContain("eve@example.com is now an install Admin.");

      const bundles = await web(s.core, sam, "/admin/bundles");
      expect(main(bundles.html)).toContain(s.name);
      expect(main(bundles.html)).toContain(`${href(s.b)}/members`);
      const made = await web(s.core, sam, "/admin/bundles/new", { name: `Product ${s.name}`, description: "Roadmap.", audience: "Product", first_admin: bo.email });
      expect(made.status).toBe(303);
      expect(made.location).toMatch(/^\/b\/.+\/members\?done=created$/);
      const dup = await web(s.core, sam, "/admin/bundles/new", { name: `product ${s.name}`.toUpperCase(), description: "x", audience: "x", first_admin: bo.email });
      expect(dup.status).toBe(400);
      expect(dup.html).toContain("already a memory bank");

      const audit = main((await web(s.core, sam, "/admin/audit")).html);
      expect(audit).toContain(`sam created memory bank <strong>Product ${s.name}</strong>`);
      expect(audit).toContain(`sam made <strong>eve@example.com</strong> install Admin`);
      expect(audit).toContain(`sam invited <strong>eve@example.com</strong> as Member`);
      expect(audit).toContain(`sam gave <strong>eve@example.com</strong> Viewer on ${s.name}`);
      const personal = (await s.core.listBundles(ana)).find((b) => b.personal)!.id;
      const granted = await web(s.core, sam, href(personal, "/members"), { do: "add", email: sam.email, role: "viewer" });
      expect(granted.html).toContain("every grant is recorded in the audit log");
      const shown = main((await web(s.core, sam, "/admin/audit?show=personal")).html);
      expect(shown).toContain(`sam gave <strong>${sam.email}</strong> Viewer on`);
      expect(shown).toContain('<span class="chip personal">Personal</span>');
      expect(shown).not.toContain("created bundle");
    });
  });
}
