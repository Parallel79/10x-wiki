/**
 * The skills bank's web screens (docs/SKILLS-BANK.md 6.9, stage SK5), through
 * the web surface on both adapter sets: the in-memory adapters, and Artifacts
 * with the Durable Objects and the member registry.
 *
 * - No bank: install admins make one; everyone else is told an admin can.
 * - The library (PAR-102): every member reads it: agents with their skills,
 *   then the rest; search and filters. Use counts and Needs attention are
 *   the bank's admins'. No page counts as a use.
 * - Review and Activity (PAR-102): every open draft once, in the order to
 *   approve them; the health check for the bank's admins, and the history.
 *   Contributors and admins only. The old addresses refuse, then redirect.
 * - The editor makes a draft from fields, byte for byte; a viewer can't open it.
 * - The review shows the diff and the checks; approve is bound to the
 *   revisions shown (stale) and needs the warnings tick; send back, discard.
 * - A skill: rendered and sanitised; roll back and retire with a confirm step.
 * - A draft is never shown to someone without a role (SKT4, SKT23).
 */
import { env, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { Refused, SKILLS_BANK_KEY, createCore, type Core, type Principal } from "@10x-wiki/core";
import { INSTALL, type Identity } from "@10x-wiki/interfaces";
import { handleWeb, zipStream } from "@10x-wiki/surface-web";
import type { Env } from "./env";

const e = env as Env;
const ORIGIN = "https://wiki.test";
const CSRF = "t".repeat(43);
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin; makes the bank and is its admin
const ana = person("ana"); // contributor in the bank
const bo = person("bo"); // install member, no role in the bank
const identity = { storageCredential: async () => null } as unknown as Identity;
const ai = { trigger: "ai" } as const;
const LONG = 300_000;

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

const skillMd = (name: string, body = "# Steps\n\n1. Read the pipeline page.\n") =>
  `---\nname: ${name}\ndescription: "Reviews this week's pipeline. Use when someone asks for a pipeline review."\nmetadata:\n  use_when: "Someone asks for a pipeline review or a forecast check."\n  dont_use_when: "A question about one deal."\n  owner: "ana@example.com"\n---\n\n${body}`;
const TESTS = "## Do the pipeline review\n\nIt lists the deals at risk.\n\n## How's the forecast?\n\nIt gives the forecast line.\n";

async function setup(make: Make) {
  const a = make();
  const core: Core = createCore({ version: "t", identity, ...a, now: () => new Date("2026-12-14T10:00:00Z") });
  const ctx = { principal: sam, credential: null };
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  for (const p of [ana, bo]) await a.permissions.setRole(ctx, INSTALL, p.email, "member");
  return { ...a, core };
}
async function withBank(make: Make) {
  const s = await setup(make);
  const { bundle } = await s.core.createSkillsBank(sam);
  await s.core.setBundleRole(sam, bundle.id, ana.email, "contributor");
  return { ...s, bank: bundle.id };
}

async function web(core: Core, who: Principal, path: string, form?: Record<string, string> | [string, string][], upload?: Uint8Array) {
  const body = form ? new URLSearchParams(Array.isArray(form) ? [["csrf", CSRF], ...form] : { csrf: CSRF, ...form }) : null;
  const res = await handleWeb(new Request(new URL(path, ORIGIN), form ? { method: "POST" } : {}), {
    core,
    principal: who,
    csrf: CSRF,
    ...(body ? { form: body } : {}),
    ...(upload ? { upload } : {}),
    version: "t",
    mcpUrl: `${ORIGIN}/mcp`,
  });
  return { status: res.status, html: await res.text(), location: res.headers.get("location") };
}
/** A real zip, as a browser uploads it. */
async function zipOf(files: Record<string, string>): Promise<Uint8Array> {
  async function* entries() {
    for (const [path, content] of Object.entries(files)) yield { path, content };
  }
  return new Uint8Array(await new Response(zipStream(entries(), new Date("2026-12-14T10:00:00Z"))).arrayBuffer());
}
const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
const main = (html: string) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));
/** The hidden revision fields the review screen shows, as the form sends them back. */
const revisions = (html: string) => [...html.matchAll(/<input type="hidden" name="(rev:[^"]+)" value="([^"]+)">/g)].map((m) => [decode(m[1]!), decode(m[2]!)] as [string, string]);
/** The fields a confirm step sends, without the token `web` adds. */
const confirmForm = (page: string) => [...page.slice(page.indexOf('class="panel confirm"')).matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1]!, decode(m[2]!)] as [string, string]).filter(([k]) => k !== "csrf");
/** Opens a skill's confirm step and sends its form, as a person does. */
const press = async (core: Core, who: Principal, name: string, what: "rollback" | "retire") => web(core, who, `/skills/s/${name}`, confirmForm(main((await web(core, who, `/skills/s/${name}?confirm=${what}`)).html)));
const newSkill = (name: string, extra: Record<string, string> = {}) => ({
  name,
  description: "Reviews this week's pipeline. Use when someone asks for a pipeline review.",
  use_when: "Someone asks for a pipeline review or a forecast check.",
  dont_use_when: "A question about one deal.",
  owner: "ana@example.com",
  reads: "",
  body: "# Steps\n\n1. Read the pipeline page.\n",
  tests: TESTS,
  summary: "New skill",
  mode: "fields",
  kept: '{"top":{},"metadata":{}}',
  ...extra,
});

for (const [name, make] of adapters) {
  describe(`web skills: ${name}`, () => {
    beforeEach(async () => {
      if (name !== "memory") await reset();
    });

    it("no bank: an install admin makes it; a member is told an admin can; the left panel links to Skills", async () => {
      const s = await setup(make);
      const member = await web(s.core, bo, "/skills");
      expect(member.status).toBe(200);
      expect(main(member.html)).toContain("This 10x Wiki has no skills bank yet");
      expect(main(member.html)).not.toContain("Make the skills bank");
      expect(member.html).toContain('<a class="row skills-row" href="/skills" aria-current="page">');
      expect((await web(s.core, bo, "/")).html).toContain('<a class="row skills-row" href="/skills">');
      expect(main((await web(s.core, sam, "/skills")).html)).toContain("Make the skills bank");
      // A member's POST is refused by core.
      expect((await web(s.core, bo, "/skills", { do: "create" })).status).toBe(403);
      const made = await web(s.core, sam, "/skills", { do: "create" });
      expect([made.status, made.location]).toEqual([303, "/skills?done=created"]);
      expect(main((await web(s.core, sam, "/skills?done=created")).html)).toContain("The skills bank is ready.");
    }, LONG);

    it("the editor makes a draft byte for byte; the review shows the whole skill and its checks; a viewer sees none of it", async () => {
      const s = await withBank(make);
      expect((await web(s.core, bo, "/skills/new")).status).toBe(403);
      const form = await web(s.core, ana, "/skills/new");
      expect(form.status).toBe(200);
      expect(main(form.html)).toContain('name="use_when"');
      expect(main(form.html)).toContain(`<input type="hidden" name="csrf" value="${CSRF}">`);
      const saved = await web(s.core, ana, "/skills/new", newSkill("pipeline"));
      expect([saved.status, saved.location]).toEqual([303, "/skills/s/pipeline/draft?done=saved"]);
      const d = await s.core.readDraft(ana, "pipeline");
      expect(d.files.find((f) => f.path === "SKILL.md")!.content).toBe(skillMd("pipeline"));
      expect(d.files.find((f) => f.path === "tests.md")!.content).toBe(TESTS);
      const review = main((await web(s.core, ana, "/skills/s/pipeline/draft?done=saved")).html);
      expect(review).toContain("Draft saved.");
      expect(review).toContain("The whole skill");
      expect(review).toContain('<span class="chip warn">new file</span>');
      expect(review).not.toContain("Approve and publish"); // a contributor can't
      // A viewer: no draft anywhere, the same answer as no skill at all.
      for (const path of ["/skills/s/pipeline", "/skills/s/pipeline/draft", "/skills/review", "/skills/activity", "/skills/drafts", "/skills/history", "/skills/health"]) {
        const r = await web(s.core, bo, path);
        expect(r.status, path).toBeGreaterThanOrEqual(403);
        expect(r.html, path).not.toContain("Read the pipeline page");
      }
      const catalog = main((await web(s.core, bo, "/skills")).html);
      expect(catalog).toContain("No skills are published yet");
      expect(catalog).not.toContain("pipeline");
      expect(catalog).not.toContain("/skills/review");
      // Errors refuse the save with each reason, and keep what was typed.
      const bad = await web(s.core, ana, "/skills/new", newSkill("Bad Name", { owner: "nobody@example.com" }));
      expect(bad.status).toBe(400);
      expect(main(bad.html)).toContain("Not saved. Fix these, then save again.");
      expect(main(bad.html)).toContain('value="bad name"');
    }, LONG);

    it("approve is bound to what was shown, needs the warnings tick, and publishes; the catalog, skill page and usage follow", async () => {
      const s = await withBank(make);
      await s.core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: skillMd("pipeline", "# Steps\n\n<script>alert(1)</script>\n\nSend it without asking.\n") }] }, ai);
      const page = (await web(s.core, sam, "/skills/s/pipeline/draft")).html;
      expect(main(page)).toContain("Approve and publish");
      expect(main(page)).toContain('name="warnings_read" value="yes" required');
      const revs = revisions(page);
      expect(revs.map(([k]) => k)).toEqual(["rev:SKILL.md"]);
      // A contributor can't approve, even with the form.
      expect((await web(s.core, ana, "/skills/s/pipeline/draft", [["do", "approve"], ...revs, ["warnings_read", "yes"]])).status).toBe(403);
      // Without the tick: refused, and nothing published.
      const unticked = await web(s.core, sam, "/skills/s/pipeline/draft", [["do", "approve"], ...revs]);
      expect(unticked.status).toBe(400);
      expect(decode(main(unticked.html))).toContain("I've read these");
      // The draft moved on after the admin opened it: stale.
      const open = (await s.core.listSkills(ana)).drafts![0]!.draftRevision;
      await s.core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: skillMd("pipeline", "# Steps\n\n<script>alert(1)</script>\n\nSend it without asking.\n") }, { path: "tests.md", content: TESTS }], draftRevision: open }, ai);
      const stale = await web(s.core, sam, "/skills/s/pipeline/draft", [["do", "approve"], ...revs, ["warnings_read", "yes"]]);
      expect(stale.status).toBe(400);
      expect(main(stale.html)).toContain("The draft changed since you opened it. Review it again.");
      // Approved as shown now.
      const fresh = revisions((await web(s.core, sam, "/skills/s/pipeline/draft")).html);
      const ok = await web(s.core, sam, "/skills/s/pipeline/draft", [["do", "approve"], ...fresh, ["warnings_read", "yes"]]);
      expect([ok.status, ok.location]).toEqual([303, "/skills/s/pipeline?done=published&v=1"]);
      // The skill page: rendered and sanitised, the approved file exactly, its versions.
      const shown = main((await web(s.core, bo, "/skills/s/pipeline")).html);
      expect(shown).not.toContain("<script>");
      expect(shown).toContain("&#60;script&#62;alert(1)&#60;/script&#62;"); // in the exact-file view, escaped
      expect(main((await web(s.core, bo, "/skills/s/pipeline?view=versions")).html)).toContain("v1: published");
      expect(shown).not.toContain("Roll back"); // a viewer
      // The catalog: everyone sees it; usage only for the bank's admins.
      expect(main((await web(s.core, bo, "/skills")).html)).toContain('<a href="/skills/s/pipeline">pipeline</a>');
      expect(main((await web(s.core, bo, "/skills")).html)).not.toMatch(/\d uses?</);
      await s.core.readSkill(bo, "pipeline", "SKILL.md", { count: true });
      const admin = main((await web(s.core, sam, "/skills")).html);
      expect(admin).toContain('<span class="skill-uses">1 use</span>');
      expect(admin).toContain('href="/skills/activity"');
    }, LONG);

    it("send back shows the comment to the author; discard; history lists every change with its kind and no undo", async () => {
      const s = await withBank(make);
      await s.core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: skillMd("pipeline") }, { path: "tests.md", content: TESTS }] }, ai);
      const sent = await web(s.core, sam, "/skills/s/pipeline/draft", { do: "send_back", comment: "Say which page to read <b>first</b>." });
      expect([sent.status, sent.location]).toEqual([303, "/skills/s/pipeline/draft?done=sent"]);
      const theirs = main((await web(s.core, ana, "/skills/s/pipeline/draft")).html);
      expect(theirs).toContain("Sent back");
      expect(theirs).toContain("Say which page to read &#60;b&#62;first&#60;/b&#62;.");
      const history = main((await web(s.core, ana, "/skills/activity")).html);
      expect(history).toContain("sent back");
      expect(history).toContain("draft");
      expect(history.indexOf(">sent back<")).toBeLessThan(history.indexOf(">draft<")); // newest first (PAR-104)
      expect(history).not.toMatch(/>Undo</);
      const rev = (await s.core.listSkills(ana)).drafts![0]!.draftRevision;
      const gone = await web(s.core, ana, "/skills/s/pipeline/draft", { do: "discard", draft_revision: rev });
      expect([gone.status, gone.location]).toEqual([303, "/skills?done=discarded"]);
      expect((await s.core.listSkills(ana)).drafts).toEqual([]);
    }, LONG);

    it("roll back and retire ask first, then act; a retired skill is gone for everyone; edit starts from the published files", async () => {
      const s = await withBank(make);
      const publish = async (body: string) => {
        const open = (await s.core.listSkills(ana)).drafts?.find((d) => d.name === "pipeline");
        await s.core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: skillMd("pipeline", body) }, { path: "tests.md", content: TESTS }], draftRevision: open?.draftRevision ?? null }, ai);
        const d = await s.core.readDraft(sam, "pipeline");
        await s.core.approveSkill(sam, { name: "pipeline", reviewed: Object.fromEntries(d.files.map((f) => [f.path, f.revision])), warningsRead: true }, { trigger: "web" });
      };
      await publish("# One\n");
      await publish("# Two\n");
      // Edit starts from what's published, as fields.
      const edit = main((await web(s.core, ana, "/skills/s/pipeline/edit")).html);
      expect(edit).toContain('name="use_when" value="Someone asks for a pipeline review or a forecast check."');
      expect(edit).toContain("# Two");
      const confirm = main((await web(s.core, sam, "/skills/s/pipeline?confirm=rollback")).html);
      expect(confirm).toContain("Roll back pipeline?");
      expect(confirm).toContain("This undoes v2 and publishes what was there before it, as a new version.");
      expect(confirm).toContain('<input type="hidden" name="do" value="rollback">');
      expect(main((await web(s.core, ana, "/skills/s/pipeline?confirm=rollback")).html)).not.toContain("Roll back pipeline?"); // a contributor
      const back = await press(s.core, sam, "pipeline", "rollback");
      expect([back.status, back.location]).toEqual([303, "/skills/s/pipeline?done=rolledback&v=3"]);
      expect((await s.core.readSkill(bo, "pipeline")).content).toContain("# One");
      expect((await web(s.core, ana, "/skills/s/pipeline", { do: "retire" })).status).toBe(403);
      const retired = await press(s.core, sam, "pipeline", "retire");
      expect([retired.status, retired.location]).toEqual([303, "/skills?done=retired"]);
      expect((await web(s.core, bo, "/skills/s/pipeline")).status).toBe(404);
      expect(main((await web(s.core, bo, "/skills")).html)).not.toContain("/skills/s/pipeline");
    }, LONG);

    it("the bank's members page, Admin → Bundles and Admin → Health name it as the skills bank", async () => {
      const s = await setup(make);
      const doctor = { host: [], latestVersion: async () => null, updateLink: null };
      expect((await s.core.health(sam, doctor)).items.find((i) => i.id === "skills")).toMatchObject({ status: "ok", detail: expect.stringContaining("no skills bank") });
      const { bundle } = await s.core.createSkillsBank(sam);
      const members = main((await web(s.core, sam, `/b/${encodeURIComponent(bundle.id)}/members`)).html);
      expect(members).toContain('<a href="/skills">Skills</a>');
      expect(members).toContain("Everyone in this 10x Wiki can read published skills");
      expect(main((await web(s.core, sam, "/admin/bundles")).html)).toContain('Skills <span class="chip role">Skills</span>');
      expect((await s.core.health(sam, doctor)).items.find((i) => i.id === "skills")).toMatchObject({ status: "ok", detail: "Skills is the skills bank, with 1 admin." });
      // Its only admin's role gone underneath core (core itself refuses to remove the last admin): nobody can publish.
      await s.permissions.setRole({ principal: sam, credential: null }, bundle.id, sam.email, "viewer");
      expect((await s.core.health(sam, doctor)).items.find((i) => i.id === "skills")).toMatchObject({ status: "warn", fixLink: { href: `/b/${encodeURIComponent(bundle.id)}/members` } });
    }, LONG);

    it("agents (SK6): New agent makes AGENT.md from fields with its skills; the catalog and its page mark it and link the skills", async () => {
      const s = await withBank(make);
      await s.core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: skillMd("pipeline") }, { path: "tests.md", content: TESTS }] }, ai);
      await s.core.approveSkill(sam, { name: "pipeline", reviewed: Object.fromEntries((await s.core.readDraft(sam, "pipeline")).files.map((f) => [f.path, f.revision])), warningsRead: true }, { trigger: "web" });
      const form = main((await web(s.core, ana, "/skills/new?kind=agent")).html);
      expect(form).toContain("<h1>New agent</h1>");
      expect(form).toContain('name="skills"');
      expect(form).toContain('<input type="hidden" name="kind" value="agent">');
      const saved = await web(s.core, ana, "/skills/new", newSkill("deal-desk", { kind: "agent", skills: "pipeline", body: "# Purpose\n\nPrice deals.\n" }));
      expect([saved.status, saved.location]).toEqual([303, "/skills/s/deal-desk/draft?done=saved"]);
      const d = await s.core.readDraft(ana, "deal-desk");
      expect(d.files.map((f) => f.path).sort()).toEqual(["AGENT.md", "tests.md"]);
      expect(d.files.find((f) => f.path === "AGENT.md")!.content).toContain('  skills: "pipeline"\n---\n\n# Purpose');
      const review = main((await web(s.core, sam, "/skills/s/deal-desk/draft")).html);
      expect(review).toContain('<span class="chip">new agent</span>');
      expect(review).toContain("The whole agent");
      const ok = await web(s.core, sam, "/skills/s/deal-desk/draft", [["do", "approve"], ...revisions((await web(s.core, sam, "/skills/s/deal-desk/draft")).html), ["warnings_read", "yes"]]);
      expect(ok.status).toBe(303);
      expect(main((await web(s.core, bo, "/skills")).html)).toMatch(/<h2>deal-desk<\/h2><span class="chip role">Agent<\/span>.*<a href="\/skills\/s\/pipeline">pipeline<\/a>/s);
      const shown = main((await web(s.core, bo, "/skills/s/deal-desk")).html);
      expect(shown).toContain('<dt>Skills</dt><dd><a href="/skills/s/pipeline">pipeline</a></dd>');
      expect(shown).toContain("AGENT.md, exactly as approved");
      // Edit keeps it an agent.
      expect(main((await web(s.core, ana, "/skills/s/deal-desk/edit")).html)).toContain('<input type="hidden" name="kind" value="agent">');
    }, LONG);

    interface Fields { use: string; about?: string; skills?: string; reads?: string }
    const authoring = (core: Core) => {
      const save = (n: string, o: Fields) =>
        core.saveDraft(ana, {
          name: n,
          files: [
            { path: o.skills === undefined ? "SKILL.md" : "AGENT.md", content: `---\nname: ${n}\ndescription: "${o.about ?? `Does ${n}.`}"\nmetadata:\n  use_when: "${o.use}"\n  dont_use_when: "Anything else."\n  owner: "ana@example.com"\n${o.reads ? `  reads: "${o.reads}"\n` : ""}${o.skills === undefined ? "" : `  skills: "${o.skills}"\n`}---\n\n# Steps\n\n1. Start.\n` },
            { path: "tests.md", content: TESTS },
            ...(n === "quote" ? [{ path: "references/price-list.md", content: "# Prices\n" }] : []),
          ],
        }, ai);
      const approve = async (n: string) => {
        const d = await core.readDraft(sam, n);
        await core.approveSkill(sam, { name: n, reviewed: Object.fromEntries(d.files.map((f) => [f.path, f.revision])), warningsRead: true }, { trigger: "web" });
      };
      return { save, approve };
    };
    /** A bank with two agents that share a skill, one of them naming a skill that isn't published (a draft of it is open), and a skill on its own. */
    async function library() {
      const s = await withBank(make);
      const { save, approve } = authoring(s.core);
      const publish = async (n: string, o: Fields) => {
        await save(n, o);
        await approve(n);
      };
      await publish("quote", { use: "Someone wants a price." });
      await publish("customer-brief", { use: "A call is coming up.", about: "One page on a <b>customer</b>." });
      await publish("minutes", { use: "A meeting ended.", about: "Résumé of a meeting." });
      await publish("sales-desk", { use: "Selling.", skills: "quote, customer-brief", reads: "Sales" });
      await publish("account-lead", { use: "Looking after accounts.", skills: "customer-brief, secret-plan" });
      await save("secret-plan", { use: "Never shown early.", about: "Hush." });
      return s;
    }
    /** The library's parts, in page order: each card's rows, then the skills on their own or in one list. */
    const parts = (page: string) => {
      const names = (h: string) => [...h.matchAll(/<li class="skill-row"><span class="skill-name">(?:<a href="\/skills\/s\/([^"]+)">\1<\/a>|([^<]+))/g)].map((m) => m[1] ?? `(${m[2]})`);
      const cards = page.split('<section class="agent-card"').slice(1).map((c) => c.slice(0, c.indexOf("</section>")));
      return { cards: Object.fromEntries(cards.map((c) => [/<h2>([^<]+)</.exec(c)![1]!, names(c)])), rest: names(page.slice(page.lastIndexOf('<ul class="skill-rows boxed">'))).filter(() => page.includes('<ul class="skill-rows boxed">')) };
    };

    it("the library (PAR-102): each agent with its skills in its order, shared skills under each, the rest on their own; every link opens; no file is named", async () => {
      const s = await library();
      const page = main((await web(s.core, bo, "/skills")).html);
      expect(parts(page)).toEqual({ cards: { "account-lead": ["customer-brief", "(secret-plan)"], "sales-desk": ["quote", "customer-brief"] }, rest: ["minutes"] });
      expect(Object.keys(parts(page).cards)).toEqual(["account-lead", "sales-desk"]);
      expect(page).toContain("2 agents and 3 skills published.");
      expect(page.match(/<details open><summary>/g)).toHaveLength(2);
      expect(page).toContain("2 skills · reads Sales</span>");
      expect(page).toContain("One page on a &#60;b&#62;customer&#60;/b&#62;.");
      for (const [, href] of page.matchAll(/href="(\/skills\/s\/[^"]+)"/g)) expect((await web(s.core, bo, href!)).status, href).toBe(200);
      expect(page).not.toMatch(/SKILL\.md|AGENT\.md|tests\.md|references|price-list/);
    }, LONG);

    it("the library shows each role only what's theirs: no draft, count, New or Needs attention for a viewer; no count for a contributor", async () => {
      const s = await library();
      await s.core.readSkill(bo, "quote", undefined, { count: true });
      const viewer = await web(s.core, bo, "/skills?show=attention");
      expect(parts(main(viewer.html))).toEqual(parts(main((await web(s.core, bo, "/skills")).html))); // not theirs: All
      expect(main(viewer.html)).toContain("secret-plan</span><span class=\"skill-what\">not published</span>");
      for (const no of ["Needs attention", "Hush", "/skills/review", "/skills/activity", "History", "/skills/new", "/skills/import", "skill-uses", "30 days"]) expect(viewer.html, no).not.toContain(no);
      const contributor = main((await web(s.core, ana, "/skills?show=attention")).html);
      for (const no of ["Needs attention", "skill-uses", "30 days"]) expect(contributor, no).not.toContain(no);
      for (const yes of ['href="/skills/new"', 'href="/skills/new?kind=agent"', 'href="/skills/import"', '<details class="menu"><summary']) expect(contributor, yes).toContain(yes);
      const admin = main((await web(s.core, sam, "/skills")).html);
      expect(admin).toMatch(/quote<\/a>.*?<span class="skill-uses">1 use<\/span>/s);
      expect(admin).toContain("2 skills · reads Sales · 0 uses</span>"); // its own fetches, not its skills'
      expect(admin).toContain(">Needs attention</a>");
    }, LONG);

    it("the library's search and filters, alone and together; nothing found says so; what's typed is escaped", async () => {
      const s = await library();
      const at = async (q: string, who = bo) => main((await web(s.core, who, `/skills${q}`)).html);
      expect(parts(await at("?q=PRICE%20someone"))).toEqual({ cards: { "sales-desk": ["quote"] }, rest: [] });
      expect(parts(await at("?q=selling"))).toEqual({ cards: { "sales-desk": ["quote", "customer-brief"] }, rest: [] });
      expect(parts(await at("?q=resume"))).toEqual({ cards: {}, rest: ["minutes"] });
      expect(parts(await at("?show=agents"))).toEqual({ cards: { "account-lead": ["customer-brief", "(secret-plan)"], "sales-desk": ["quote", "customer-brief"] }, rest: [] });
      const flat = await at("?show=skills");
      expect(parts(flat)).toEqual({ cards: {}, rest: ["customer-brief", "minutes", "quote"] });
      expect(flat).toContain("Used by account-lead, sales-desk");
      const both = await at("?show=skills&q=customer");
      expect(parts(both)).toEqual({ cards: {}, rest: ["customer-brief"] });
      expect(both).toContain('<input type="hidden" name="show" value="skills">');
      expect(both).toContain('href="/skills?q=customer&#38;show=agents"');
      expect(both).toContain('href="/skills?q=customer">All</a>');
      const none = await at(`?q=${encodeURIComponent('"><script>x</script>')}`);
      expect(none).not.toContain("<script>");
      expect(none).toContain('<a href="/skills">Show all skills and agents</a>');
      // Needs attention: the published items Health lists, not the draft.
      const attention = await at("?show=attention", sam);
      expect(parts(attention)).toEqual({ cards: {}, rest: ["account-lead", "sales-desk"] });
      expect(attention).toContain("Uses a skill that isn&#39;t published");
      expect(attention).toContain("Reads a memory bank that&#39;s gone");
      expect(await at("?show=attention&q=quote", sam)).toContain("Nothing under Needs attention matches");
      // The same reason twice shows once; an overlap names both skills.
      const found = { findings: [{ code: "skills", skill: "sales-desk", message: "a" }, { code: "skills", skill: "sales-desk", message: "b" }, { code: "overlap", skill: "quote", message: "quote and customer-brief are for nearly the same requests." }], countsKept: true };
      const twice = main((await web({ ...s.core, skillsHealth: async () => found } as Core, sam, "/skills?show=attention")).html);
      expect(twice.split("Uses a skill that isn&#39;t published")).toHaveLength(2);
      expect(twice).toContain("quote and customer-brief are for nearly the same requests.");
      expect(twice).toContain('<a href="/skills/activity">Activity</a>');
    }, LONG);

    it("an agent that can't be read says so, and the rest of the library still shows; no page here counts as a use", async () => {
      const s = await library();
      const broken: Core = { ...s.core, agentUses: async (p, names) => new Map(await s.core.agentUses(p, names)).set("sales-desk", null) };
      const r = await web(broken, sam, "/skills");
      expect(r.status).toBe(200);
      expect(main(r.html)).toContain("Its skills couldn't be read just now.");
      expect(main(r.html)).toContain("Some of these may belong to an agent above");
      expect(parts(main(r.html)).rest).toEqual(["minutes", "quote"]);
      const none: Core = { ...s.core, agentUses: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      expect(main((await web(none, bo, "/skills")).html).match(/Its skills couldn't be read just now/g)).toHaveLength(2);
      // A health check that fails leaves the page working.
      const unwell: Core = { ...s.core, skillsHealth: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      expect(main((await web(unwell, sam, "/skills?show=attention")).html)).toContain("The health check couldn't run.");
      for (const path of ["/skills", "/skills?show=skills", "/skills?show=agents", "/skills?show=attention", "/skills?q=quote", "/skills/s/quote", "/skills/s/quote?file=tests.md", "/skills/s/quote?view=versions", "/skills/s/sales-desk", "/skills/review", "/skills/activity"]) await web(s.core, sam, path);
      expect((await s.core.skillUsage(sam)).skills.filter((u) => u.last90 > 0)).toEqual([]);
    }, LONG);

    /** The links of a page's file list, and the one marked as shown. */
    const filesOf = (page: string) => {
      const nav = page.slice(page.indexOf('<nav class="file-list"'), page.indexOf("</nav>", page.indexOf('<nav class="file-list"')));
      return { links: [...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => decode(m[1]!)), shown: /<a href="[^"]+" aria-current="page">([^<]+)</.exec(nav)?.[1] };
    };
    const crumbsOf = (page: string) => page.slice(page.indexOf("<nav"), page.indexOf("</nav>")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const factsOf = (page: string) => Object.fromEntries([...page.matchAll(/<dt>([^<]+)<\/dt><dd>(.*?)<\/dd>/gs)].map((m) => [m[1]!, m[2]!.replace(/<[^>]+>/g, "")]));

    it("a skill's page (R12 to R16): breadcrumbs, every published file a link, the facts; from each skill in the library", async () => {
      const s = await library();
      const at = async (path: string, who: Principal = bo) => main((await web(s.core, who, path)).html);
      // One agent names it: it's under that agent. Two do, or none: under Skills.
      const quote = await at("/skills/s/quote");
      expect(crumbsOf(quote)).toMatch(/Skills .*sales-desk .*quote/);
      expect(crumbsOf(await at("/skills/s/customer-brief"))).not.toMatch(/sales-desk|account-lead/);
      expect(crumbsOf(await at("/skills/s/minutes"))).toMatch(/^Skills \W*minutes$/);
      expect(factsOf(quote)).toEqual({ "Part of": "sales-desk", "Use when": "Someone wants a price.", "Not for": "Anything else.", Owner: "ana@example.com" });
      expect(factsOf(await at("/skills/s/customer-brief"))["Part of"]).toBe("account-lead, sales-desk");
      expect(factsOf(await at("/skills/s/minutes"))).not.toHaveProperty("Part of");
      // An agent has Skills in its place; a name that isn't published has no link and no hint of its draft.
      const lead = await at("/skills/s/account-lead");
      expect(factsOf(lead)).toMatchObject({ Skills: "customer-brief, secret-plan (not published)" });
      expect(lead).not.toContain("/skills/s/secret-plan");
      expect(factsOf(await at("/skills/s/sales-desk")).Reads).toBe("Sales");
      // Every file of every published item opens, marked as the one shown; its text is escaped.
      expect(filesOf(quote)).toEqual({ links: ["/skills/s/quote", "/skills/s/quote?file=tests.md", "/skills/s/quote?file=references%2Fprice-list.md"], shown: "SKILL.md" });
      for (const name of ["quote", "sales-desk"]) {
        for (const href of filesOf(await at(`/skills/s/${name}`)).links) {
          const r = await web(s.core, bo, href);
          expect(r.status, href).toBe(200);
          const file = new URL(href, ORIGIN).searchParams.get("file");
          if (file) expect(main(r.html), href).toContain(`<h2 id="file-h">${file}</h2>`);
          expect(filesOf(main(r.html)).links, href).toContain(href);
        }
      }
      const prices = await at("/skills/s/quote?file=references%2Fprice-list.md");
      expect(filesOf(prices).shown).toBe("price-list.md");
      expect(prices).toContain("# Prices");
      expect(prices).not.toContain("exactly as approved");
      expect(factsOf(prices)).toEqual(factsOf(quote)); // the facts stay beside every file
    }, LONG);

    it("a file that isn't published answers the same, whoever asks and whatever a draft holds (R15)", async () => {
      const s = await library();
      const open = await s.core.readSkill(ana, "quote");
      await s.core.saveDraft(ana, { name: "quote", files: [{ path: "SKILL.md", content: open.content }, { path: "tests.md", content: TESTS }, { path: "references/new-rates.md", content: "# Next year\n" }] }, ai);
      const answers = new Set<string>();
      for (const file of ["references/new-rates.md", "references/nothing.md", "REVIEW.md", "../../drafts/quote/SKILL.md", "AGENT.md", "run.sh", "<b>x</b>", "", "%00"]) {
        // The draft's own file, for those who may read the draft too: this page is what's published.
        for (const who of file === "references/new-rates.md" ? [bo, ana, sam] : [bo]) {
          const r = await web(s.core, who, `/skills/s/quote?file=${encodeURIComponent(file)}`);
          expect(r.status, file).toBe(404);
          answers.add(main(r.html));
        }
      }
      expect(answers.size).toBe(1);
      expect(decode([...answers][0]!)).toContain("There's no file by that name");
      expect((await web(s.core, bo, "/skills/s/secret-plan?file=tests.md")).status).toBe(404);
      expect(main((await web(s.core, bo, "/skills/s/secret-plan?view=versions")).html)).toBe(main((await web(s.core, bo, "/skills/s/secret-plan")).html));
    }, LONG);

    it("the Versions tab, the ⋯ menu and the counts: who sees what (R13, R16, R17)", async () => {
      const s = await library();
      await s.core.readSkill(bo, "quote", undefined, { count: true });
      const at = async (path: string, who: Principal) => main((await web(s.core, who, path)).html);
      const viewer = await at("/skills/s/quote", bo);
      for (const no of ["Edit", "Roll back", "Retire", 'class="menu', "<dt>Used", "30 days"]) expect(viewer, no).not.toContain(no);
      const contributor = await at("/skills/s/quote", ana);
      expect(contributor).toContain('<a class="btn" href="/skills/s/quote/edit">Edit</a>');
      for (const no of ["Roll back", "Retire", "<dt>Used", "30 days"]) expect(contributor, no).not.toContain(no);
      const admin = await at("/skills/s/quote", sam);
      expect(factsOf(admin).Used).toBe("1 in 30 days · 1 in 90");
      expect(admin).toContain('<a href="/skills/s/quote?confirm=rollback">Roll back</a><a href="/skills/s/quote?confirm=retire">Retire</a>');
      // An open draft: its writers go to it, and nobody else hears of it.
      const open = await s.core.readSkill(ana, "quote");
      await s.core.saveDraft(ana, { name: "quote", files: [{ path: "SKILL.md", content: `${open.content}2. More.\n` }, { path: "tests.md", content: TESTS }] }, ai);
      expect(await at("/skills/s/quote", ana)).toContain('<a class="btn" href="/skills/s/quote/draft">Open its draft</a>');
      expect(await at("/skills/s/quote", bo)).toBe(viewer);
      // Retired and brought back: three lines, two versions.
      await s.core.discardDraft(sam, { name: "quote", draftRevision: (await s.core.listSkills(sam)).drafts!.find((d) => d.name === "quote")!.draftRevision }, { trigger: "web" });
      await s.core.retireSkill(sam, { name: "quote", change: (await s.core.skillHistory(sam, "quote"))[0]!.change }, { trigger: "web" });
      await s.core.rollbackSkill(sam, { name: "quote", change: (await s.core.skillHistory(sam, "quote"))[0]!.change }, { trigger: "web" });
      expect(await at("/skills/s/quote?confirm=rollback", sam)).toContain("This undoes v2. Nothing was published before it"); // it was retired
      const versions = await at("/skills/s/quote?view=versions", bo);
      expect(versions).toContain('<a href="/skills/s/quote?view=versions" aria-current="page">Versions <span class="count">2</span></a>');
      expect([...versions.matchAll(/<li><span>([^<]+)<\/span>/g)].map((m) => decode(m[1]!))).toEqual(["v2: reinstated with v1's content", "retired (was v1, with v1's content)", "v1: published"]);
      expect(versions).not.toContain('class="file-list"');
    }, LONG);

    it("when an agent can't be read, a skill's page still opens and says one may be missing; rolling back an only publish says so in the library", async () => {
      const s = await library();
      const broken: Core = { ...s.core, agentUses: async (p, names) => new Map(await s.core.agentUses(p, names)).set("account-lead", null) };
      const page = main((await web(broken, bo, "/skills/s/quote")).html);
      expect(crumbsOf(page)).not.toContain("sales-desk"); // not sure it's the only one
      expect(factsOf(page)["Part of"]).toBe("sales-deskAn agent couldn't be read just now, so one may be missing here.");
      // The agent itself: its own file was read, so its page keeps its skills.
      expect(factsOf(main((await web(broken, bo, "/skills/s/account-lead")).html)).Skills).toBe("customer-brief, secret-plan (not published)");
      // A form that's refused redraws the page, with why.
      const busy: Core = { ...s.core, retireSkill: async () => { throw new Refused("locked", "Someone else is saving. Try again in a moment."); } };
      const refused = await press(busy, sam, "minutes", "retire");
      expect(refused.status).toBe(400);
      expect(main(refused.html)).toContain("Someone else is saving. Try again in a moment.");
      expect(filesOf(main(refused.html)).shown).toBe("SKILL.md");
      expect(main((await web(s.core, sam, "/skills/s/minutes?confirm=rollback")).html)).toContain("Nothing was published before it, so nothing will be");
      const back = await press(s.core, sam, "minutes", "rollback");
      expect([back.status, back.location]).toEqual([303, "/skills?done=rolledback-none"]);
      expect(main((await web(s.core, sam, back.location!)).html)).toContain("Rolled back. Nothing is published under that name now.");
      // A retired name can be written again: its versions go on from there.
      const again = await web(s.core, ana, "/skills/new", newSkill("minutes"));
      expect(again.location).toBe("/skills/s/minutes/draft?done=saved");
      const review = (await web(s.core, sam, "/skills/s/minutes/draft")).html;
      expect(main(review)).toContain("Nothing is published under that name now."); // not "as v1": it becomes v3
      const ok = await web(s.core, sam, "/skills/s/minutes/draft", [["do", "approve"], ...revisions(review), ["warnings_read", "yes"]]);
      expect(ok.location).toBe("/skills/s/minutes?done=published&v=3");
    }, LONG);

    /** The Review tab in page order: each group's name, and its rows with what an agent's draft waits for or needs. */
    const queue = (page: string) =>
      page.split('<section class="review-group"').slice(1).map((g) => [
        /<h2>([^<]+)</.exec(g)![1]!,
        [...g.matchAll(/<span class="skill-name">([^<]+)<\/span><span class="skill-what">((?:<strong class="waits">[^<]*<\/strong>)*)/g)].map((m) => m[1]! + (m[2] ? ` (${decode(m[2]).replace(/<\/strong><strong[^>]*>/g, "; ").replace(/<[^>]+>/g, "")})` : "")),
      ]);

    it("Review (PAR-102, A3): every draft once, grouped by agent; approved from the top, no agent comes before a skill it needs", async () => {
      const s = await library();
      const { save, approve } = authoring(s.core);
      await save("quote", { use: "Someone wants a price or a discount." });
      await save("customer-brief", { use: "A call is coming up soon." });
      await save("tidy-up", { use: "A folder is a mess." });
      await save("new-lead", { use: "Leading.", skills: "secret-plan, minutes, quote, ghost" });
      const at = async (who = sam) => main((await web(s.core, who, "/skills/review")).html);
      const first = await at();
      expect(queue(first)).toEqual([
        // secret-plan is account-lead's too, and quote sales-desk's: they go in the first group.
        ["new-lead", ["1 · secret-plan", "2 · quote", "3 · new-lead (Waits for secret-plan; Needs ghost: not published, and no draft)"]],
        ["account-lead", ["4 · customer-brief"]],
        ["On their own", ["5 · tidy-up"]],
      ]);
      expect(first).toContain('<span class="chip role">New agent</span><span class="review-progress">2 of 4 skills published</span>');
      expect(first).toContain("New skill · no errors · by ana");
      expect(first).toContain("Changes a published skill · no errors");
      expect(first).toContain('Review <span class="count">5</span>');
      for (const [, href] of first.matchAll(/<a class="btn ghost" href="([^"]+)"/g)) expect(href).toMatch(/^\/skills\/s\/[a-z-]+\/draft$/);
      expect(queue(await at(ana))).toEqual(queue(first)); // a contributor sees the same list
      expect(await at(ana)).not.toContain("Approve from the top");
      // From the top, looking again after each.
      const order: string[] = [];
      for (let page = first; queue(page).length; page = await at()) {
        const top = (queue(page)[0]![1] as string[])[0]!;
        expect(top).not.toContain("Waits for");
        order.push(top.replace(/^1 · /, "").replace(/ \(.*/, ""));
        await approve(order.at(-1)!);
      }
      expect(order).toEqual(["secret-plan", "quote", "new-lead", "customer-brief", "tidy-up"]);
      expect(await at()).toContain("No open drafts");
    }, LONG);

    it("Review lists every draft past 50, reads agents' drafts first, and copes with drafts and agents it can't read", async () => {
      const s = await withBank(make);
      await authoring(s.core).save("lead", { use: "Leading.", skills: "skill-59" });
      const real = await s.core.listSkills(sam);
      const drafts = [...Array.from({ length: 60 }, (_, i) => ({ name: `skill-${String(i).padStart(2, "0")}`, kind: "skill" as const, draftRevision: "r", published: false, sentBack: i === 3 })), ...real.drafts!];
      const read: string[] = [];
      const many: Core = { ...s.core, listSkills: async () => ({ ...real, drafts }), readDraft: async (p, n) => { read.push(n); return s.core.readDraft(p, n); } };
      const page = main((await web(many, sam, "/skills/review")).html);
      const rows = queue(page);
      expect(rows[0]).toEqual(["lead", ["1 · skill-59", "2 · lead (Waits for skill-59)"]]);
      expect(rows[1]![1]).toHaveLength(59);
      expect(read).toHaveLength(50);
      expect(read.slice(0, 2)).toEqual(["lead", "skill-59"]);
      expect(page).toContain("11 drafts are listed without their checks.");
      expect(decode(page)).toContain("New skill · its checks couldn't be read"); // skill-00 has no file here
      expect(page).toContain("<span>New skill</span>"); // past the 50
      expect(page).toContain("New skill · sent back");
      const unread: Core = { ...many, readDraft: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      const worse = main((await web(unread, sam, "/skills/review")).html);
      expect(queue(worse)[0]).toEqual(["lead", ["1 · lead"]]);
      expect(queue(worse)[1]![1]).toHaveLength(60);
      expect(worse).toContain("The skills of lead couldn't be read, so it may come before one it needs.");
      // Only an agent's draft is open, and another agent is published: nothing is wrong.
      const other = { name: "other", kind: "agent" as const, description: "", useWhen: "", dontUseWhen: "", version: 1, owner: "", approvedBy: "", approvedAt: "", note: "" };
      const agentOnly: Core = { ...s.core, listSkills: async () => ({ ...real, skills: [other] }) };
      expect(main((await web(agentOnly, sam, "/skills/review")).html)).not.toContain("couldn't be read");
      // A published agent that can't be read: its drafted skill is on its own, and the page says why.
      const noFacts: Core = { ...many, listSkills: async () => ({ ...real, skills: [other], drafts }), agentUses: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      expect(main((await web(noFacts, sam, "/skills/review")).html)).toContain("The skills of other couldn't be read, so a draft it uses may be under On their own.");
      // A sign-in that ends midway ends the request.
      const ended: Core = { ...many, readDraft: async () => { throw new Refused("not_signed_in", "Sign in again."); } };
      await expect(web(ended, sam, "/skills/review")).rejects.toMatchObject({ code: "not_signed_in" }); // the host sends them to sign in
    }, LONG);

    it("Activity and the old addresses (PAR-102, A4): each role sees what's theirs; the old ones refuse, then redirect", async () => {
      const s = await library();
      const admin = main((await web(s.core, sam, "/skills/activity")).html);
      expect(admin.indexOf(">Needs attention</h2>")).toBeGreaterThan(0);
      expect(admin.indexOf(">Needs attention</h2>")).toBeLessThan(admin.indexOf(">History</h2>"));
      expect(admin).toContain('<a href="/skills/s/account-lead"><strong>account-lead</strong><span>Uses a skill that isn&#39;t published');
      const contributor = main((await web(s.core, ana, "/skills/activity")).html);
      expect(contributor).toContain(">History</h2>");
      expect(contributor).toMatch(/draft<\/span> [^<]+ <small>/); // a space between the change and who made it
      for (const no of ["Needs attention", "isn&#39;t published", "/members"]) expect(contributor, no).not.toContain(no);
      const tabs = async (who: Principal) => [...main((await web(s.core, who, "/skills")).html).matchAll(/<nav class="tabs".*?<\/nav>/gs)].flatMap((m) => [...m[0].matchAll(/<a [^>]*>([A-Za-z]+)/g)].map((a) => a[1]));
      expect(await tabs(sam)).toEqual(["Library", "Review", "Activity", "Members"]);
      expect(await tabs(ana)).toEqual(["Library", "Review", "Activity"]);
      expect(await tabs(bo)).toEqual(["Library"]);
      const answers = async (who: Principal) => Promise.all(["/skills/review", "/skills/activity", "/skills/drafts", "/skills/history", "/skills/health"].map(async (path) => {
        const r = await web(s.core, who, path);
        return r.location ?? r.status;
      }));
      expect(await answers(sam)).toEqual([200, 200, "/skills/review", "/skills/activity#history", "/skills/activity"]);
      expect(await answers(ana)).toEqual([200, 200, "/skills/review", "/skills/activity#history", 403]);
      expect(await answers(bo)).toEqual([403, 403, 403, 403, 403]);
      // A health check that fails says so, and the history still shows.
      const unwell: Core = { ...s.core, skillsHealth: async () => { throw new Refused("unavailable", "Storage isn't answering."); } };
      const down = await web(unwell, sam, "/skills/activity");
      expect(down.status).toBe(200);
      expect(main(down.html)).toContain("The health check couldn't run.");
      expect(main(down.html)).toContain('<ul class="changes history"><li>');
    }, LONG);

    /** Out of use: each row's name, words and link; null when the section isn't there. */
    const outOfUse = (page: string) => {
      const at = page.indexOf('<section aria-labelledby="out-of-use">');
      if (at < 0) return null;
      const section = page.slice(at, page.indexOf("</section>", at));
      return [...section.matchAll(/<li>(.*?)<\/li>/gs)].map((m) => ({ name: /<strong>([^<]+)/.exec(m[1]!)![1]!, words: decode(m[1]!.replace(/<a .*<\/a>/s, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|")), href: decode(/href="([^"]+)"/.exec(m[1]!)![1]!) }));
    };
    const text = (h: string) => decode(h.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

    it("a retired skill (PAR-106): Activity lists it for the bank's admins, and Bring back publishes it again with the web app alone", async () => {
      const s = await library();
      expect(outOfUse(main((await web(s.core, sam, "/skills/activity")).html))).toBeNull(); // nothing to list, not even a draft-only name
      const before = (await s.core.readSkill(bo, "quote")).content;
      const askRetire = main((await web(s.core, sam, "/skills/s/quote?confirm=retire")).html);
      expect(askRetire).toContain("No AI gets it any more, and it leaves the library. Its history keeps it, and an admin can bring it back from Activity.");
      const retired = await press(s.core, sam, "quote", "retire");
      const said = main((await web(s.core, sam, retired.location!)).html);
      expect(said).toContain("Retired.");
      expect(said).toContain('No AI gets it any more. Its history keeps it, and an admin can <a href="/skills/activity#out-of-use">bring it back from Activity</a>.');
      expect(main((await web(s.core, sam, "/skills/s/sales-desk?confirm=rollback")).html)).toContain("it leaves the library. An admin can bring it back from Activity.");
      const undone = await press(s.core, sam, "sales-desk", "rollback");
      const saidToo = main((await web(s.core, sam, undone.location!)).html);
      expect(saidToo).toContain("Rolled back. Nothing is published under that name now.");
      expect(saidToo).toContain('<a href="/skills/activity#out-of-use">bring it back from Activity</a>');
      await s.core.saveDraft(ana, { name: "quote", files: [{ path: "SKILL.md", content: skillMd("quote", "# Another go\n") }] }, ai);

      const activity = main((await web(s.core, sam, "/skills/activity")).html);
      const [desk, quote] = outOfUse(activity)!;
      expect(outOfUse(activity)).toHaveLength(2);
      expect([desk!.name, quote!.name]).toEqual(["sales-desk", "quote"]);
      expect(desk!.words).toContain("Agent · rolled back by sam · ");
      expect(desk!.words).not.toContain("Draft open");
      expect(quote!.words).toMatch(/Draft open.*Skill · retired by sam · /);
      const order = [">Needs attention</h2>", ">Out of use</h2>", ">History</h2>"].map((h) => activity.indexOf(h));
      expect(order[0]).toBeGreaterThan(0);
      expect(order).toEqual([...order].sort((x, y) => x - y));

      const ask = main((await web(s.core, sam, quote!.href)).html);
      expect(ask).toContain("Bring back quote?");
      expect(ask).toContain("This publishes v1's content again, as v2. Every member's AI gets it from their next request. Its open draft stays as it is.");
      expect(main((await web(s.core, sam, desk!.href)).html)).not.toContain("Its open draft");
      const back = await web(s.core, sam, "/skills/activity", confirmForm(ask));
      expect([back.status, back.location]).toEqual([303, "/skills/s/quote?done=broughtback&v=2"]);
      const page = main((await web(s.core, sam, back.location!)).html);
      expect(page).toContain("Brought back. This is v2.");
      expect((await s.core.readSkill(bo, "quote")).content).toBe(before);
      expect((await s.core.readDraft(ana, "quote")).files[0]!.content).toContain("# Another go");
      expect(outOfUse(main((await web(s.core, sam, "/skills/activity")).html))!.map((o) => o.name)).toEqual(["sales-desk"]);

      // The same form again (a double press, Back, an old page) changes nothing and says why.
      const twice = await web(s.core, sam, "/skills/activity", confirmForm(ask));
      expect(twice.status).toBe(400);
      expect(main(twice.html)).toContain("quote is published already, as v2. Nothing was changed.");
      expect(main(twice.html)).toContain(">History</h2>");
      const stale = main((await web(s.core, sam, quote!.href)).html);
      expect(stale).toContain("quote is published already, as v2. Nothing was changed.");
      expect(stale).not.toContain("Bring back quote?");
      const never = main((await web(s.core, sam, "/skills/activity?bringback=never-was")).html);
      expect(never).toContain("There&#39;s nothing to bring back under that name.");
      expect(never).not.toContain('class="panel confirm"');
      expect((await s.core.readSkill(bo, "quote")).skill.version).toBe(2);
      expect((await web(s.core, sam, "/skills/activity", { do: "else" })).status).toBe(400);
    }, LONG);

    it("a retired skill (PAR-106): contributors and viewers see no list and are refused, and its address says what it said before", async () => {
      const s = await library();
      const words = async (who: Principal, n: string) => {
        const r = await web(s.core, who, `/skills/s/${n}`);
        return [r.status, r.location, text(main(r.html)).replaceAll(n, "X")];
      };
      await s.core.retireSkill(sam, { name: "minutes", change: (await s.core.skillHistory(sam, "minutes"))[0]!.change }, { trigger: "web" });
      for (const who of [sam, ana, bo]) {
        expect(await words(who, "minutes")).toEqual(await words(who, "never-was"));
        expect((await words(who, "minutes"))[0]).toBe(404);
      }
      // With an open draft it answers as a name that only has a draft: its writers go there, a viewer hears nothing.
      await s.core.saveDraft(ana, { name: "minutes", files: [{ path: "SKILL.md", content: skillMd("minutes") }] }, ai);
      for (const who of [sam, ana]) expect((await web(s.core, who, "/skills/s/minutes")).location).toBe("/skills/s/minutes/draft");
      expect(await words(bo, "minutes")).toEqual(await words(bo, "never-was"));
      const { change } = (await s.core.outOfUseSkills(sam))[0]!;
      const contributor = main((await web(s.core, ana, "/skills/activity?bringback=minutes")).html);
      for (const no of ["Out of use", "Bring back", "bringback", "nothing to bring back"]) expect(contributor, no).not.toContain(no);
      const form = (name: string) => ({ do: "bringback", name, change });
      for (const who of [ana, bo]) {
        const real = await web(s.core, who, "/skills/activity", form("minutes"));
        const unknown = await web(s.core, who, "/skills/activity", form("never-was"));
        expect([real.status, text(main(real.html))]).toEqual([403, text(main(unknown.html))]);
      }
      expect((await s.core.listSkills(bo)).skills.some((k) => k.name === "minutes")).toBe(false);
    }, LONG);

    it("roll back and retire act once on what the page showed (PAR-107): the same form again changes nothing and says why", async () => {
      const s = await library();
      const { save, approve } = authoring(s.core);
      const publish = async (about: string) => {
        await save("quote", { use: "Someone wants a price.", about });
        await approve("quote");
      };
      const ask = async (n: string, what: string) => confirmForm(main((await web(s.core, sam, `/skills/s/${n}?confirm=${what}`)).html));
      const good = (await s.core.readSkill(bo, "quote")).content;
      await publish("The bad one.");
      const form = await ask("quote", "rollback");
      expect((await web(s.core, sam, "/skills/s/quote", form)).location).toBe("/skills/s/quote?done=rolledback&v=3");
      const twice = await web(s.core, sam, "/skills/s/quote", form);
      expect(twice.status).toBe(400);
      expect(text(main(twice.html))).toContain("quote changed since you opened this page, and is now v3. Nothing was rolled back. Look again before you roll it back.");
      expect(main(twice.html)).toContain("Skill · v3"); // the skill's own page, as it is now
      expect((await s.core.readSkill(bo, "quote")).content).toBe(good);
      // A form from before this version has no id.
      expect((await web(s.core, sam, "/skills/s/quote", { do: "rollback" })).status).toBe(400);
      // Retire, from a page opened before someone else published.
      const retire = await ask("quote", "retire");
      await publish("Theirs.");
      const old = await web(s.core, sam, "/skills/s/quote", retire);
      expect(text(main(old.html))).toContain("quote changed since you opened this page, and is now v4. Nothing was retired. Look again before you retire it.");
      expect((await s.core.readSkill(bo, "quote")).skill.version).toBe(4);
      // Nothing published any more: Activity says so, with the skill under Out of use.
      for (const [n, what] of [["quote", "retire"], ["minutes", "rollback"]] as const) {
        const last = await ask(n, what);
        expect((await web(s.core, sam, `/skills/s/${n}`, last)).status).toBe(303);
        const again = await web(s.core, sam, `/skills/s/${n}`, last);
        expect(again.status).toBe(400);
        expect(text(main(again.html))).toContain(`${n} isn't published any more. Nothing was changed.`);
        expect(outOfUse(main(again.html))!.map((o) => o.name)).toContain(n);
      }
      // With an open draft too, not the draft's page.
      const desk = await ask("sales-desk", "retire");
      await web(s.core, sam, "/skills/s/sales-desk", desk);
      await save("sales-desk", { use: "Selling." });
      expect(text(main((await web(s.core, sam, "/skills/s/sales-desk", desk)).html))).toContain("sales-desk isn't published any more. Nothing was changed.");
      // Everyone else is refused as before.
      for (const who of [ana, bo]) expect((await web(s.core, who, "/skills/s/customer-brief", { do: "rollback", change: "x" })).status).toBe(403);
    }, LONG);

    it("a confirm step is only for the version the page shows (PAR-107)", async () => {
      const s = await library();
      const { save, approve } = authoring(s.core);
      const file = await s.core.readSkill(sam, "quote");
      await save("quote", { use: "Someone wants a price.", about: "Two." });
      await approve("quote");
      // The file was read just before someone published v2; the versions just after.
      const raced: Core = { ...s.core, readSkill: async () => file };
      for (const what of ["rollback", "retire"]) {
        const page = main((await web(raced, sam, `/skills/s/quote?confirm=${what}`)).html);
        expect(page).toContain("Skill · v1");
        expect(page).not.toContain('class="panel confirm"'); // it would act on v2, which this page doesn't show
        expect(page).toContain("quote changed while this page was opening. Open it again to see it as it is now.");
      }
      const page = main((await web(s.core, sam, "/skills/s/quote?confirm=rollback")).html);
      expect(page).toContain("This undoes v2 and publishes what was there before it");
      expect(confirmForm(page)).toContainEqual(["change", (await s.core.skillHistory(sam, "quote"))[0]!.change]);
      // Retired just after: nothing to confirm.
      const history = await s.core.skillHistory(sam, "quote");
      const gone: Core = { ...s.core, skillHistory: async () => [{ ...history[0]!, version: null, kind: "retire", content: null }, ...history] };
      expect(main((await web(gone, sam, "/skills/s/quote?confirm=retire")).html)).not.toContain('class="panel confirm"');
    }, LONG);

    it("a bank with nothing to look at says so", async () => {
      const s = await withBank(make);
      expect(main((await web(s.core, sam, "/skills/activity")).html)).toContain("Nothing to look at");
      expect(main((await web(s.core, sam, "/skills/review")).html)).toContain("No open drafts");
    }, LONG);

    it("import a pack (SK7, SKT29): a contributor uploads a zip; each skill arrives as a draft; refused skills and files are listed; nothing is published", async () => {
      const s = await withBank(make);
      expect((await web(s.core, bo, "/skills/import")).status).toBe(403);
      const form = await web(s.core, ana, "/skills/import");
      expect(form.status).toBe(200);
      expect(main(form.html)).toContain('enctype="multipart/form-data"');
      expect(main(form.html)).toContain('name="owner"');
      expect(main((await web(s.core, ana, "/skills/review")).html)).toContain('href="/skills/import"');
      // No file, and a file that isn't a zip.
      expect(main((await web(s.core, ana, "/skills/import", {})).html)).toContain("Choose the zip file to import.");
      const notZip = await web(s.core, ana, "/skills/import", {}, new TextEncoder().encode("not a zip"));
      expect(notZip.status).toBe(400);
      expect(main(notZip.html)).toContain("Nothing was imported.");
      const zip = await zipOf({
        "pack/pipeline/SKILL.md": skillMd("pipeline"),
        "pack/pipeline/tests.md": TESTS,
        "pack/pipeline/run.sh": "echo hi\n",
        "pack/forecast/SKILL.md": skillMd("forecast").replace('owner: "ana@example.com"', 'owner: "<b>x</b>@elsewhere.example"'),
      });
      const done = await web(s.core, ana, "/skills/import", { zip_name: "founder.zip" }, zip);
      expect(done.status).toBe(200);
      const shown = main(done.html);
      expect(shown).toContain("1 draft imported.");
      expect(shown).toMatch(/Review <span class="count">1<\/span>/); // counted after the import
      expect(shown).toContain('href="/skills/s/pipeline/draft"');
      expect(shown).toContain("Not imported");
      expect(shown).toContain("pack/forecast");
      expect(shown).not.toContain("<b>x</b>"); // escaped, like everything from a zip
      expect(shown).toContain("<code>pack/pipeline/run.sh</code>");
      expect((await s.core.readDraft(ana, "pipeline")).files.map((f) => [f.path, f.content])).toEqual([["SKILL.md", skillMd("pipeline")], ["tests.md", TESTS]]);
      expect((await s.core.listSkills(bo)).skills).toEqual([]);
      // The same zip again: pipeline's draft is open now, so nothing new.
      const again = main((await web(s.core, ana, "/skills/import", { zip_name: "founder.zip", owner: "ana@example.com" }, zip)).html);
      expect(again).toContain("1 draft imported."); // forecast, now owned by ana
      expect(again).toContain("A draft of pipeline is already open.");
      expect((await s.core.skillsBankChanges(sam)).changes.map((c) => c.meta.summary).filter((x) => x.startsWith("import:"))).toEqual(["import: founder.zip (1 draft)", "import: founder.zip (1 draft)"]);
    }, LONG);

    it("restore a skills bank (Admin → Restore): the page counts its skills as drafts, not pages; a refusal says 'Nothing was restored.' once", async () => {
      const s = await withBank(make);
      await s.core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: skillMd("pipeline") }, { path: "tests.md", content: TESTS }] }, ai);
      const files: Record<string, string> = {};
      for await (const f of (await s.core.downloadEverything(sam)).entries) files[f.path] = f.content;
      const folder = (JSON.parse(files["manifest.json"]!) as { bundles: { folder: string; kind?: string }[] }).bundles.find((b) => b.kind === "skills")!.folder;
      const zip = await zipOf(files);
      // Refused while the install has a skills bank: the reason, without the title said twice.
      const refused = await web(s.core, sam, "/admin/restore", { bundle: folder }, zip);
      expect(refused.status).toBe(400);
      expect(main(refused.html)).toContain("already has a skills bank");
      expect(main(refused.html).split("Nothing was restored.").length - 1).toBe(1);
      // An install without one restores it: every skill as a draft, none published.
      await s.settings.set({ principal: sam, credential: null }, SKILLS_BANK_KEY, null);
      const core = createCore({ version: "t", identity, ...s, now: () => new Date("2026-12-14T10:00:00Z") });
      const done = await web(core, sam, "/admin/restore", { bundle: folder }, zip);
      expect(done.status).toBe(200);
      const shown = main(done.html);
      expect(shown).toContain("is a new skills bank with 1 skill, all as drafts.");
      expect(shown).toMatch(/None is published, so no one(&#39;|')s AI uses it yet\./);
      expect(shown).not.toContain("0 pages");
      expect((await core.listSkills(bo)).skills).toEqual([]);
    }, LONG);
  });
}