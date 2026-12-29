/**
 * The skills bank in the web app (docs/SKILLS-BANK.md 6.9, stage SK5):
 * the editor, a draft's review with its diff, importing, and Activity: the
 * health check, what is out of use and the bank's history. The library at /skills is made by
 * skills-library.ts, a skill's page by skills-page.ts and the list of drafts
 * to review by skills-review.ts.
 *
 * Like the rest of this surface it decides nothing: core refuses what a
 * person may not do, and the buttons come from core's table (skillsActions),
 * the one authorise checks. Every form carries the session's token and the
 * host checks it and the Origin first (D52). Publishing calls go with the
 * trigger "web", the only one core takes for them (D147).
 *
 * The editor is a plain text box, not the page editor: a skill is
 * instructions where every character matters, and the review is a text
 * diff (6.9). The word "Skills" is fixed, not one of the install's terms.
 */
import {
  composeSkill,
  isInstallAdmin,
  kindOf,
  lineDiff,
  mainFile,
  readSkillMeta,
  Refused,
  SKILL_FILE,
  skillFieldsOf,
  skillsActions,
  TESTS_FILE,
  type ChangeRecord,
  type DraftView,
  type ImportResult,
  type OutOfUse,
  type SkillFields,
  type SkillFile,
  type SkillKind,
  type SkillList,
  type SkillsActions,
  type SkillsHealthReport,
  type SkillWarning,
} from "@10x-wiki/core";
import { colourFile, colourLine, startState } from "./code-colour";
import { field, type Ctx } from "./context";
import { when } from "./forms";
import { bundleHref, html, skillHref, trusted, type Html } from "./html";
import { openPack } from "./restore-upload";
import { learnMore, type HelpTopic } from "./help";
import { page, redirect } from "./respond";
import { libraryOf, partOf } from "./skills-groups";
import { agentFacts, asked, HEALTH_FAILED, libraryView } from "./skills-library";
import { rendered, skillView } from "./skills-page";
import { readReview, reviewView } from "./skills-review";
import * as views from "./views";

const web = { trigger: "web" } as const;
const csrfField = (token: string) => html`<input type="hidden" name="csrf" value="${token}">`;

export const isSkillsPath = (pathname: string) => pathname === "/skills" || pathname.startsWith("/skills/");

const SKILL_ROUTE = /^\/skills\/s\/([^/]{1,200})(?:\/(edit|draft))?$/;

/** Paths whose forms change something: making the bank, a new skill, a skill, its editor and its draft, and bringing one back on Activity. */
export function skillsPost(pathname: string): boolean {
  return pathname === "/skills" || pathname === "/skills/new" || pathname === "/skills/activity" || SKILL_ROUTE.test(pathname);
}

/** Importing a pack (SK7, D152): its form sends a zip, so the host reads it as an upload. */
export const IMPORT_PATH = "/skills/import";

export async function route(ctx: Ctx): Promise<Response> {
  const path = ctx.url.pathname.replace(/\/+$/, "") || "/skills";
  const list = await ctx.app.core.listSkills(ctx.app.principal);
  const can = skillsActions(list.role, true);
  if (path === "/skills") return library(ctx, list, can);
  if (ctx.post && !skillsPost(path) && path !== IMPORT_PATH) return page(405, "Not allowed", views.notFound(), ctx.frame, new Headers({ allow: "GET" }));
  if (!list.bank) return redirect("/skills");
  if (path === "/skills/review" || path === "/skills/drafts") {
    if (!can.draft) throw new Refused("read_only", "Only a contributor or admin of the skills bank sees drafts.");
    return path === "/skills/drafts" ? redirect("/skills/review") : review(ctx, list, can);
  }
  if (path === "/skills/activity" || path === "/skills/history") {
    if (!can.draft) throw new Refused("read_only", "Only a contributor or admin of the skills bank sees its activity.");
    return path === "/skills/history" ? redirect("/skills/activity#history") : activity(ctx, list, can);
  }
  if (path === "/skills/health") {
    if (!can.publish) throw new Refused("read_only", "Only an admin of the skills bank sees its health check.");
    return redirect("/skills/activity");
  }
  if (path === "/skills/new") return editor(ctx, list, can, null);
  if (path === IMPORT_PATH) return importPack(ctx, list, can);
  const m = SKILL_ROUTE.exec(path);
  if (!m) return page(404, "Not found", views.notFound(), ctx.frame);
  let name: string;
  try {
    name = decodeURIComponent(m[1]!);
  } catch {
    return page(404, "Not found", views.notFound(), ctx.frame);
  }
  if (m[2] === "edit") return editor(ctx, list, can, name);
  if (m[2] === "draft") return draft(ctx, list, can, name);
  return skill(ctx, list, can, name);
}

// ── Shared pieces ─────────────────────────────────────────────────────────

type Tab = "library" | "review" | "activity";

function tabs(current: Tab, can: SkillsActions, list: SkillList): Html {
  const tab = (id: Tab, label: string, href: string, count?: number) =>
    html`<a href="${href}"${current === id ? trusted(' aria-current="page"') : ""}>${label}${count !== undefined ? html` <span class="count">${count}</span>` : ""}</a>`;
  return html`<nav class="tabs" aria-label="Skills">${tab("library", "Library", "/skills")}${can.draft ? tab("review", "Review", "/skills/review", list.drafts?.length ?? 0) : ""}${can.draft ? tab("activity", "Activity", "/skills/activity") : ""}${can.publish && list.bank ? html`<a href="${bundleHref(list.bank)}/members">Members</a>` : ""}</nav>`;
}

/** Skill, agent or a pack: a menu that works without the script (R29). */
const NEW_MENU = html`<details class="menu"><summary class="btn">${views.ICON.plus}New</summary><div class="menu-items"><a href="/skills/new">New skill</a><a href="/skills/new?kind=agent">New agent</a><a href="${IMPORT_PATH}">Import a pack</a></div></details>`;

/** "4 agents and 12 skills published." */
function publishedLine(list: SkillList): string {
  const agents = list.skills.filter((s) => s.kind === "agent").length;
  return `${plural(agents, "agent")} and ${plural(list.skills.length - agents, "skill")} published.`;
}

function head(title: string, list: SkillList, can: SkillsActions, current: Tab, done: views.Banner | null, help: HelpTopic = "skills"): Html {
  return html`${views.crumbs(title === "Skills" ? "Skills" : ["Skills", "/skills"], ...(title === "Skills" ? [] : [title]))}
<div class="title-row"><h1>${title === "Skills" ? "Skills" : `Skills: ${title}`}</h1>${can.draft ? html`<div class="page-actions">${learnMore(help)}${NEW_MENU}</div>` : learnMore(help)}</div>
<p class="lede">What your company's AI knows how to do. ${publishedLine(list)}</p>
${tabs(current, can, list)}
${views.banner(done)}`;
}

/** What Retire, and rolling back to nothing, say afterwards: only admins get there, and Activity lists it for them. */
const OUT_OF_USE: Html = html`No AI gets it any more. Its history keeps it, and an admin can <a href="/skills/activity#out-of-use">bring it back from Activity</a>.`;

const DONE: Record<string, views.Banner> = {
  created: { kind: "ok", title: "The skills bank is ready.", lines: ["Give people a Contributor or Admin role under Members, so they can write and publish skills."] },
  saved: { kind: "ok", title: "Draft saved.", lines: ["Nobody's AI uses it until an admin of the skills bank approves it."] },
  sent: { kind: "ok", title: "Sent back.", lines: ["Its authors see your comment on the draft."] },
  discarded: { kind: "ok", title: "Draft discarded." },
  // Nothing was published before the change it undid: the skill has no page to go to.
  "rolledback-none": { kind: "ok", title: "Rolled back. Nothing is published under that name now.", lines: [OUT_OF_USE] },
  retired: { kind: "ok", title: "Retired.", lines: [OUT_OF_USE] },
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A refusal that a form can show: everything else goes to the page's own refusal handling. */
function shown(error: unknown): views.Banner | null {
  if (!(error instanceof Refused) || !["bad_format", "stale", "not_found", "conflict", "locked", "unavailable"].includes(error.code)) return null;
  const lines = error.message.split("\n").map((l) => l.replace(/^- /, "")).filter(Boolean);
  return { kind: "warn", title: lines[0] ?? "Nothing changed.", lines: lines.slice(1) };
}

function warningList(warnings: readonly SkillWarning[]): Html | string {
  return warnings.length ? html`<ul class="skill-checks warn">${warnings.map((w) => html`<li>${w.message}</li>`)}</ul>` : "";
}

// ── Library ───────────────────────────────────────────────────────────────

async function library(ctx: Ctx, list: SkillList, can: SkillsActions): Promise<Response> {
  const { app } = ctx;
  if (!list.bank) {
    const admin = isInstallAdmin(ctx.installRole);
    if (ctx.post) {
      if (field(ctx, "do", 20) !== "create") return page(400, "Skills", noBank(admin, app.csrf, { kind: "warn", title: "That form wasn't understood. Reload the page and try again." }), ctx.frame);
      await app.core.createSkillsBank(app.principal);
      return redirect("/skills?done=created");
    }
    return page(200, "Skills", noBank(admin, app.csrf, null), ctx.frame);
  }
  if (ctx.post) return page(405, "Not allowed", views.notFound(), ctx.frame, new Headers({ allow: "GET" }));
  const { show, query } = asked(ctx.url, can.publish);
  // Together, not in turn: each is a slow storage read.
  const [facts, usage, attention] = await Promise.all([
    agentFacts(ctx, list),
    can.publish ? app.core.skillUsage(app.principal).catch(() => null) : null,
    show === "attention" ? needsAttention(ctx, list).catch(() => null) : null,
  ]);
  const done = DONE[ctx.url.searchParams.get("done") ?? ""] ?? null;
  return page(200, "Skills", html`<main class="main">${head("Skills", list, can, "library", done)}${libraryView({ list, facts, show, query, canDraft: can.draft, admin: can.publish, usage, attention })}</main>`, ctx.frame);
}

function noBank(admin: boolean, csrf: string, problem: views.Banner | null): Html {
  return html`<main class="main">
${views.crumbs("Skills")}
<div class="title-row"><h1>Skills</h1>${learnMore("makeSkillsBank")}</div>
${views.banner(problem)}
<div class="empty"><h2>This 10x Wiki has no skills bank yet</h2>
<p>A skills bank holds the procedures your company approves, such as how to run the weekly pipeline review. Every member's AI can use a published skill. Only the skills bank's admins publish one, here in the web app.</p>
${admin
  ? html`<form method="post" action="/skills">${csrfField(csrf)}<input type="hidden" name="do" value="create"><button class="btn" type="submit">Make the skills bank</button><p class="small">You become its first admin. Every member can read what it publishes.</p></form>`
  : html`<p>An install admin can make one.</p>`}
</div>
</main>`;
}

// ── One skill ─────────────────────────────────────────────────────────────

async function skill(ctx: Ctx, list: SkillList, can: SkillsActions, name: string): Promise<Response> {
  const { app } = ctx;
  const openDraft = list.drafts?.find((d) => d.name === name) ?? null;
  if (ctx.post) {
    const what = field(ctx, "do", 20);
    const seen = { name, change: field(ctx, "change", 200) };
    try {
      if (what === "rollback") {
        const r = await app.core.rollbackSkill(app.principal, seen, web);
        return redirect(r.published ? `${skillHref(name)}?done=rolledback&v=${r.version}` : "/skills?done=rolledback-none");
      }
      if (what === "retire") {
        await app.core.retireSkill(app.principal, seen, web);
        return redirect("/skills?done=retired");
      }
      throw new Refused("bad_format", "That form wasn't understood. Reload the page and try again.");
    } catch (error) {
      const problem = shown(error);
      if (!problem) throw error;
      // Refused because it's gone since (D189): it has no page to say so on, and Activity lists it.
      if (error instanceof Refused && error.code === "stale" && (await isGone(ctx, name))) return activityPage(ctx, list, can, problem, 400);
      return skillPage(ctx, list, can, name, openDraft !== null, problem, 400);
    }
  }
  return skillPage(ctx, list, can, name, openDraft !== null, null, 200);
}

const isGone = async (ctx: Ctx, name: string) => {
  const now = await ctx.app.core.readSkill(ctx.app.principal, name).catch(refusal);
  return now instanceof Refused && now.code === "not_found";
};

async function skillPage(ctx: Ctx, list: SkillList, can: SkillsActions, name: string, hasDraft: boolean, problem: views.Banner | null, status: number): Promise<Response> {
  const { app } = ctx;
  const q = ctx.url.searchParams;
  const versionsTab = q.get("view") === "versions";
  const file = versionsTab ? null : q.get("file");
  // Together, not in turn: each is a slow storage read. The main file is always read: the facts beside every file come from it.
  const [main, other, versions, facts, usage] = await Promise.all([
    app.core.readSkill(app.principal, name).catch(refusal),
    file === null ? null : app.core.readSkill(app.principal, name, file).catch(refusal),
    app.core.skillHistory(app.principal, name),
    agentFacts(ctx, list),
    can.publish ? app.core.skillUsage(app.principal).catch(() => null) : null,
  ]);
  if (main instanceof Refused) {
    // Only a draft: its authors and the bank's admins go to the draft; everyone else gets "not found" (SKT23).
    if (main.code === "not_found" && hasDraft && can.draft) return redirect(skillHref(name, "/draft"));
    if (main.code === "not_found") return page(404, "Not found", noSkill(name), ctx.frame);
    throw main;
  }
  if (other instanceof Refused) {
    // One answer for a file that isn't there, one only its draft has, and a name no file can have (R15).
    if (other.code === "not_found" || other.code === "bad_format") return page(404, "Not found", noFile(name), ctx.frame);
    throw other;
  }
  const done = problem ?? (q.get("done") === "published" ? { kind: "ok" as const, title: `Published as v${q.get("v") ?? ""}.`, lines: ["Every member's AI uses it from their next request."] } : q.get("done") === "rolledback" ? { kind: "ok" as const, title: `Rolled back. This is v${q.get("v") ?? ""}.`, lines: ["Every member's AI gets this version from their next request."] } : q.get("done") === "broughtback" ? { kind: "ok" as const, title: `Brought back. This is v${q.get("v") ?? ""}.`, lines: ["Every member's AI gets it from their next request."] } : null);
  const confirm = can.publish ? q.get("confirm") : null;
  // This agent's own words are in the file just read, even if they couldn't be read with the others'.
  const own = main.skill.kind === "agent" ? readSkillMeta(main.content) : null;
  const library = libraryOf(list.skills, own ? new Map(facts).set(name, own) : facts);
  const view = skillView({
    list,
    can,
    main,
    shown: versionsTab ? null : (other ?? main),
    partOf: partOf(library, name),
    skills: library.agents.find((g) => g.agent.name === name)?.rows ?? null,
    versions,
    usage,
    hasDraft,
    done,
    confirm: confirm === "rollback" || confirm === "retire" ? confirm : null,
    csrf: app.csrf,
    now: ctx.now,
  });
  return page(status, `${main.skill.kind === "agent" ? "Agent" : "Skill"}: ${name}`, view, ctx.frame);
}

/** A refusal as a value, so reads made together can each be answered in their own way. Anything else still fails the request. */
function refusal(error: unknown): Refused {
  if (error instanceof Refused) return error;
  throw error;
}

const noSkill = (name: string) =>
  views.message({ icon: "file", title: "There's no published skill by that name", lines: [`${name} isn't published, or it was retired.`], actions: [{ label: "All skills", href: "/skills", ghost: true }] });

const noFile = (name: string) =>
  views.message({ icon: "file", title: "There's no file by that name", lines: [`${name} is published, but not with that file.`], actions: [{ label: `Open ${name}`, href: skillHref(name), ghost: true }] });

// ── Editor ────────────────────────────────────────────────────────────────

interface EditorState {
  readonly name: string;
  /** A skill (SKILL.md) or an agent (AGENT.md, SK6). */
  readonly kind: SkillKind;
  /** Fields, or null to edit SKILL.md as one text (a file the fields can't hold). */
  readonly fields: SkillFields | null;
  readonly raw: string;
  readonly tests: string;
  readonly references: readonly SkillFile[];
  readonly summary: string;
  readonly draftRevision: string | null;
}

const blank = (owner: string, kind: SkillKind): SkillFields => ({ name: "", description: "", useWhen: "", dontUseWhen: "", owner, reads: "", skills: "", body: kind === "agent" ? "# Purpose\n\n# How it works\n\n1. \n" : "# Steps\n\n1. \n", kept: { top: {}, metadata: {} } });

function stateOf(name: string, files: readonly SkillFile[], draftRevision: string | null, owner: string, newKind: SkillKind = "skill"): EditorState {
  const kind = kindOf(files.map((f) => f.path)) ?? newKind;
  const md = files.find((f) => f.path === mainFile(kind))?.content ?? null;
  const fields = md === null ? { ...blank(owner, kind), name } : skillFieldsOf(md);
  return {
    name,
    kind,
    fields,
    raw: md ?? "",
    tests: files.find((f) => f.path === TESTS_FILE)?.content ?? "",
    references: files.filter((f) => f.path.startsWith("references/")),
    summary: "",
    draftRevision,
  };
}

async function editor(ctx: Ctx, list: SkillList, can: SkillsActions, name: string | null): Promise<Response> {
  const { app } = ctx;
  if (!can.draft) throw new Refused("read_only", "Only a contributor or admin of the skills bank can write a skill.");
  const open = name ? (list.drafts?.find((d) => d.name === name) ?? null) : null;
  if (!ctx.post) {
    let state: EditorState;
    if (name && open) {
      const d = await app.core.readDraft(app.principal, name);
      state = stateOf(name, d.files.filter((f) => f.path !== "REVIEW.md"), d.draftRevision, app.principal.email);
    } else if (name) {
      const f = await app.core.readSkill(app.principal, name);
      const files = await Promise.all(f.files.map(async (path) => (path === f.file ? f : await app.core.readSkill(app.principal, name, path))));
      state = stateOf(name, files.map((x) => ({ path: x.file, content: x.content })), null, app.principal.email);
    } else state = stateOf("", [], null, app.principal.email, ctx.url.searchParams.get("kind") === "agent" ? "agent" : "skill");
    return page(200, name ? `Edit ${name}` : state.kind === "agent" ? "New agent" : "New skill", editorView(state, name === null, app.csrf, null), ctx.frame);
  }
  const state = fromForm(ctx, name);
  const files: SkillFile[] = [{ path: mainFile(state.kind), content: state.fields ? composeSkill(state.fields) : state.raw }];
  if (state.tests.trim()) files.push({ path: TESTS_FILE, content: state.tests });
  files.push(...state.references.filter((r) => r.path && r.content.trim()));
  try {
    await app.core.saveDraft(app.principal, { name: state.name, files, summary: state.summary, draftRevision: state.draftRevision }, web);
    return redirect(skillHref(state.name, "/draft?done=saved"));
  } catch (error) {
    const problem = shown(error);
    if (!problem) throw error;
    return page(400, name ? `Edit ${name}` : state.kind === "agent" ? "New agent" : "New skill", editorView(state, name === null, app.csrf, { ...problem, title: error instanceof Refused && error.code === "stale" ? "Not saved. Someone changed this draft since you opened it." : "Not saved. Fix these, then save again." }), ctx.frame);
  }
}

const MAX_TEXT = 300_000;

function keptFrom(value: string): SkillFields["kept"] {
  try {
    const v = JSON.parse(value) as { top?: unknown; metadata?: unknown };
    const strings = (o: unknown): Record<string, string> =>
      o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => typeof e[1] === "string" && /^[A-Za-z_][\w-]{0,63}$/.test(e[0]))) : {};
    const top = strings(v.top);
    for (const k of Object.keys(top)) if (k !== "license" && k !== "compatibility") delete top[k];
    return { top, metadata: strings(v.metadata) };
  } catch {
    return { top: {}, metadata: {} };
  }
}

function fromForm(ctx: Ctx, name: string | null): EditorState {
  const typedName = name ?? field(ctx, "name", 100).trim().toLowerCase();
  const raw = field(ctx, "mode", 10) === "raw";
  const references: SkillFile[] = [];
  for (let i = 0; i < 20; i++) {
    const path = field(ctx, `ref_path_${i}`, 200).trim();
    if (!ctx.form.has(`ref_${i}`)) continue;
    references.push({ path: path ? (path.startsWith("references/") ? path : `references/${path}`) : "", content: field(ctx, `ref_${i}`, MAX_TEXT) });
  }
  return {
    name: typedName,
    kind: field(ctx, "kind", 10) === "agent" ? "agent" : "skill",
    fields: raw
      ? null
      : {
          name: typedName,
          description: field(ctx, "description", 2000),
          useWhen: field(ctx, "use_when", 1000),
          dontUseWhen: field(ctx, "dont_use_when", 1000),
          owner: field(ctx, "owner", 320).trim(),
          reads: field(ctx, "reads", 1000),
          skills: field(ctx, "skills", 2000),
          body: field(ctx, "body", MAX_TEXT),
          kept: keptFrom(field(ctx, "kept", 10_000)),
        },
    raw: raw ? field(ctx, "raw", MAX_TEXT) : "",
    tests: field(ctx, "tests", MAX_TEXT),
    references,
    summary: field(ctx, "summary", 300),
    draftRevision: field(ctx, "draft_revision", 200) || null,
  };
}

function editorView(s: EditorState, isNew: boolean, csrf: string, problem: views.Banner | null): Html {
  const f = s.fields;
  const action = isNew ? "/skills/new" : skillHref(s.name, "/edit");
  const refs = [...s.references, { path: "", content: "" }];
  const agent = s.kind === "agent";
  const what = agent ? "agent" : "skill";
  const fresh = agent ? "New agent" : "New skill";
  return html`<main class="main">
${views.crumbs(["Skills", "/skills"], ...(isNew ? [fresh] : [[s.name, skillHref(s.name)] as const, "Edit"]))}
<div class="title-row"><h1>${isNew ? fresh : `Edit ${s.name}`}</h1>${learnMore("writeSkill")}</div>
${agent ? html`<p class="small">An agent is a role an AI takes on for a kind of request: what it's for, how it works, and the company skills it uses. Nothing runs it on a schedule.</p>` : ""}
<p class="lede">Saving makes a draft. Nobody's AI uses it until an admin of the skills bank approves it.</p>
${views.banner(problem)}
<form class="form skill-form" method="post" action="${action}">${csrfField(csrf)}${s.draftRevision ? html`<input type="hidden" name="draft_revision" value="${s.draftRevision}">` : ""}<input type="hidden" name="mode" value="${f ? "fields" : "raw"}"><input type="hidden" name="kind" value="${s.kind}">
${isNew ? html`<label class="field"><span class="label">Name</span><input type="text" name="name" value="${s.name}" required maxlength="64" pattern="[a-z0-9]+(-[a-z0-9]+)*" autocomplete="off" spellcheck="false" placeholder="weekly-pipeline-review"><span class="hint">Lowercase letters, digits and hyphens, not used by another skill or agent. It can't change later.</span></label>` : ""}
${f
  ? html`<input type="hidden" name="kept" value="${JSON.stringify(f.kept)}">
<label class="field"><span class="label">What it does</span><textarea name="description" rows="2" required maxlength="1024">
${f.description}</textarea><span class="hint">One or two sentences: what it does, and when to use it.</span></label>
<label class="field"><span class="label">Use when</span><input type="text" name="use_when" value="${f.useWhen}" required maxlength="500" placeholder="Someone asks for the weekly pipeline review or a forecast check."><span class="hint">The requests it's for. AIs read this line to pick ${what === "agent" ? "an agent" : `a ${what}`}.</span></label>
<label class="field"><span class="label">Not for</span><input type="text" name="dont_use_when" value="${f.dontUseWhen}" required maxlength="500" placeholder="A question about one deal."></label>
<label class="field"><span class="label">Owner</span><input type="email" name="owner" value="${f.owner}" required><span class="hint">A member's email: who keeps it up to date.</span></label>
<label class="field"><span class="label">Reads <span class="small">(optional)</span></span><input type="text" name="reads" value="${f.reads}" maxlength="500" placeholder="Sales, Customers"><span class="hint">The memory banks it uses, comma-separated.</span></label>
${agent ? html`<label class="field"><span class="label">Skills it uses <span class="small">(optional)</span></span><input type="text" name="skills" value="${f.skills}" maxlength="1000" placeholder="weekly-pipeline-review, forecast-check" spellcheck="false"><span class="hint">Published skills' names, comma-separated. The AI fetches each one when it takes on the agent.</span></label>` : html`<input type="hidden" name="skills" value="${f.skills}">`}
<label class="field"><span class="label">${agent ? "Purpose and instructions" : "Steps"}</span><textarea class="mono" name="body" rows="16" spellcheck="false">
${f.body}</textarea><span class="hint">Markdown, kept exactly as typed. Keep it under 500 lines.</span></label>`
  : html`<label class="field"><span class="label">${mainFile(s.kind)}</span><textarea class="mono" name="raw" rows="22" spellcheck="false">
${s.raw}</textarea><span class="hint">This file's frontmatter can't be shown as fields, so it's edited as text.</span></label>`}
<label class="field"><span class="label">${TESTS_FILE}: example requests</span><textarea class="mono" name="tests" rows="6" spellcheck="false" placeholder="## Can you do the pipeline review for this week?&#10;&#10;It reads the pipeline page and lists the deals at risk.">
${s.tests}</textarea><span class="hint">Two or more, each a ## heading, with what should happen.</span></label>
<fieldset class="field"><legend class="label">Reference files <span class="small">(optional)</span></legend>${refs.map(
    (r, i) =>
      html`<div class="ref-file"><input type="text" name="ref_path_${i}" value="${r.path.replace(/^references\//, "")}" maxlength="120" placeholder="checklist.md" aria-label="File name, in references/"><textarea class="mono" name="ref_${i}" rows="${r.content ? 6 : 2}" spellcheck="false" aria-label="${r.path || "A new reference file"}">
${r.content}</textarea></div>`,
  )}<span class="hint">Markdown files in references/. Empty one to remove it.</span></fieldset>
<label class="field"><span class="label">What did you change?</span><input type="text" name="summary" value="${s.summary}" maxlength="300" placeholder="${isNew ? fresh : `Changed ${s.name}`}"></label>
<div class="form-actions"><button class="btn" type="submit">Save draft</button><a class="btn ghost" href="${isNew ? "/skills" : skillHref(s.name)}">Cancel</a></div>
</form>
</main>`;
}

// ── A draft and its review ────────────────────────────────────────────────

async function draft(ctx: Ctx, list: SkillList, can: SkillsActions, name: string): Promise<Response> {
  const { app } = ctx;
  if (!can.draft) throw new Refused("not_found", "No such draft.");
  let problem: views.Banner | null = null;
  if (ctx.post) {
    const what = field(ctx, "do", 20);
    try {
      if (what === "approve") {
        const reviewed: Record<string, string> = {};
        for (const [k, v] of ctx.form) if (k.startsWith("rev:") && k.length < 260) reviewed[k.slice(4)] = v.slice(0, 200);
        const r = await app.core.approveSkill(app.principal, { name, reviewed, warningsRead: ctx.form.get("warnings_read") === "yes" }, web);
        return redirect(`${skillHref(name)}?done=published&v=${r.version}`);
      }
      if (what === "send_back") {
        await app.core.sendBackSkill(app.principal, { name, comment: field(ctx, "comment", 5000) }, web);
        return redirect(skillHref(name, "/draft?done=sent"));
      }
      if (what === "discard") {
        await app.core.discardDraft(app.principal, { name, draftRevision: field(ctx, "draft_revision", 200) || null }, web);
        return redirect("/skills?done=discarded");
      }
      throw new Refused("bad_format", "That form wasn't understood. Reload the page and try again.");
    } catch (error) {
      problem = shown(error);
      if (!problem) throw error;
    }
  }
  let d: DraftView;
  try {
    d = await app.core.readDraft(app.principal, name);
  } catch (error) {
    if (error instanceof Refused && error.code === "not_found") return page(404, "Not found", views.message({ icon: "file", title: "There's no open draft by that name", lines: ["It was published or discarded, or never made."], actions: [{ label: "All skills", href: "/skills", ghost: true }] }), ctx.frame);
    throw error;
  }
  const done = problem ?? DONE[ctx.url.searchParams.get("done") ?? ""] ?? null;
  return page(problem ? 400 : 200, `Draft: ${name}`, draftView(list, can, d, done, app.csrf, app.principal.id), ctx.frame);
}

function diffView(path: string, before: string | null, after: string | null): Html {
  const d = lineDiff(before ?? "", after ?? "");
  const label = before === null ? "new file" : after === null ? "removed" : d.lines.every((l) => l.op === "same") ? "unchanged" : d.replacedWhole ? "replaced whole" : "changed";
  const open = label !== "unchanged";
  // Each side keeps its own place (front matter, code fence), so a line is coloured as it reads in its file.
  const was = startState();
  const next = startState();
  const lines = d.lines.map((l) => {
    const text = l.op === "add" ? colourLine(l.text, next) : colourLine(l.text, was);
    if (l.op === "same") colourLine(l.text, next);
    return html`<span class="d-${l.op}"><span class="d-gut">${l.op === "add" ? "+ " : l.op === "del" ? "- " : "  "}</span>${text}\n</span>`;
  });
  return html`<details class="diff"${open ? trusted(" open") : ""}><summary>${path} <span class="chip${label === "unchanged" ? "" : " warn"}">${label}</span></summary><pre aria-label="Changes to ${path}: lines starting + are added, - are removed">${lines}</pre></details>`;
}

function draftView(list: SkillList, can: SkillsActions, d: DraftView, done: views.Banner | null, csrf: string, me: string): Html {
  const files = d.files.filter((f) => f.path !== "REVIEW.md");
  const published = new Map(d.published.map((f) => [f.path, f.content]));
  const kind = kindOf(files.map((f) => f.path)) ?? "skill";
  const main = mainFile(kind);
  const isMain = (p: string) => p === SKILL_FILE || p === mainFile("agent");
  const paths = [...new Set([...files.map((f) => f.path), ...published.keys()])].sort((a, b) => (isMain(a) && !isMain(b) ? -1 : isMain(b) && !isMain(a) ? 1 : a < b ? -1 : 1));
  const after = new Map(files.map((f) => [f.path, f.content]));
  const md = after.get(main) ?? "";
  const self = d.writers.includes(me);
  const approve = can.publish
    ? html`<div class="panel"><h2>Approve</h2>${d.errors.length ? html`<p>Fix the errors first: a draft with errors can't be published.</p>` : html`<form method="post" action="${skillHref(d.name, "/draft")}">${csrfField(csrf)}<input type="hidden" name="do" value="approve">${files.map((f) => html`<input type="hidden" name="rev:${f.path}" value="${f.revision}">`)}${d.warnings.length ? html`<label class="check"><input type="checkbox" name="warnings_read" value="yes" required> I've read these warnings</label>` : ""}<p class="small">${d.published.length ? "It replaces the published version." : "Nothing is published under that name now."} Every member's AI uses it from their next request.${self ? " You wrote part of this draft: you can approve it, and the audit log will say so." : ""}</p><button class="btn" type="submit">Approve and publish</button></form>`}</div>
<div class="panel"><h2>Send back</h2><form method="post" action="${skillHref(d.name, "/draft")}">${csrfField(csrf)}<input type="hidden" name="do" value="send_back"><label class="field"><span class="label">What should change?</span><textarea name="comment" rows="3" required maxlength="4000"></textarea></label><button class="btn ghost" type="submit">Send back</button></form></div>`
    : html`<div class="panel"><h2>What happens next</h2><p>An admin of the skills bank reviews it here, then approves it or sends it back with a comment. Nobody's AI uses it until then.</p></div>`;
  const review = d.review ? html`<div class="banner warn" role="status">${views.ICON.alert}<div><strong>Sent back</strong><pre class="review">${d.review.replace(/^# Sent back\s*/, "")}</pre></div></div>` : "";
  return html`<main class="main">
${views.crumbs(["Skills", "/skills"], ...(d.published.length ? [[d.name, skillHref(d.name)] as const] : []), "Draft")}
<div class="title-row"><div class="title-chips"><h1>Draft: ${d.name}</h1><div class="chips">${d.published.length ? html`<span class="chip">changes a published ${kind}</span>` : html`<span class="chip">new ${kind}</span>`}${d.errors.length ? html`<span class="chip warn">${plural(d.errors.length, "error")}</span>` : ""}${d.warnings.length ? html`<span class="chip warn">${plural(d.warnings.length, "warning")}</span>` : ""}</div></div>
<div class="page-actions">${learnMore("reviewSkill")}<a class="btn small" href="${skillHref(d.name, "/edit")}">Edit</a><form class="inline" method="post" action="${skillHref(d.name, "/draft")}">${csrfField(csrf)}<input type="hidden" name="do" value="discard"><input type="hidden" name="draft_revision" value="${d.draftRevision}"><button class="btn small ghost" type="submit">Discard</button></form></div></div>
<p class="lede">Written by ${d.writers.length ? d.writers.join(", ") : "nobody recorded"}. Not in use until an admin approves it.</p>
${views.banner(done)}
${review}
${d.errors.length ? html`<h2>Errors</h2><ul class="skill-checks error">${d.errors.map((e) => html`<li>${e}</li>`)}</ul>` : ""}
${d.warnings.length ? html`<h2>Warnings</h2><p class="small">They don't stop it. The admin who approves it ticks that they've read them.</p>${warningList(d.warnings)}` : ""}
<div class="split">
<section aria-labelledby="changes-h"><h2 id="changes-h">${d.published.length ? "Changes against the published version" : `The whole ${kind}`}</h2>
${paths.map((p) => diffView(p, published.get(p) ?? null, after.get(p) ?? null))}
${md ? html`<h2>Preview</h2><div class="prose preview">${rendered(list.bank ?? "", d.name, md, main)}</div>` : ""}
</section>
<aside class="aside">${approve}</aside>
</div>
</main>`;
}

// ── Review: the drafts to approve ─────────────────────────────────────────

async function review(ctx: Ctx, list: SkillList, can: SkillsActions): Promise<Response> {
  const pack = html`<p class="small">Have skills as files? <a href="${IMPORT_PATH}">Import a pack</a>: a zip of skill folders, each arriving here as a draft.</p>`;
  return page(200, "Skills: review", html`<main class="main">${head("Review", list, can, "review", null, "reviewSkill")}${pack}${reviewView(await readReview(ctx, list), can.publish)}</main>`, ctx.frame);
}

// ── Importing a pack (SK7, D152) ──────────────────────────────────────────

/** The largest pack zip: the host's upload limit, in MB. */
const PACK_MAX_MB = 32;

async function importPack(ctx: Ctx, list: SkillList, can: SkillsActions): Promise<Response> {
  const { app } = ctx;
  if (!can.draft) throw new Refused("read_only", "Only a contributor or admin of the skills bank imports skills.");
  const owner = field(ctx, "owner", 320).trim();
  const form = (problem: views.Banner | null, status = 200) => page(status, "Skills: import a pack", importView(list, can, app.csrf, owner, problem), ctx.frame);
  if (!ctx.post) return form(null);
  const opened = openPack(app.upload ?? null);
  if ("problem" in opened) return form({ kind: "warn", title: "Nothing was imported.", lines: [opened.problem] }, 400);
  try {
    const result = await app.core.importSkills(app.principal, opened.archive, { packName: field(ctx, "zip_name", 200) || "a skill pack", ownerForUnknown: owner || null }, web);
    // The tabs' counts after the import, not before it.
    const now = result.changeId ? await app.core.listSkills(app.principal) : list;
    return page(200, "Skills: imported", importedView(now, can, result), ctx.frame);
  } catch (error) {
    const problem = shown(error);
    if (!problem) throw error;
    return form({ ...problem, title: `Nothing was imported. ${problem.title}` }, error instanceof Refused && error.code === "unavailable" ? 503 : 400);
  }
}

function importView(list: SkillList, can: SkillsActions, csrf: string, owner: string, problem: views.Banner | null): Html {
  return html`<main class="main">${head("Import a pack", list, can, "review", null, "importSkills")}
${views.banner(problem)}
<p>Choose a zip of skill folders, such as a skill pack you were given. Each folder with a ${SKILL_FILE} (or an agent's AGENT.md) arrives as a draft, with its checks. Nothing is published: an admin of the skills bank reviews each draft as usual.</p>
<ul class="facts">
<li>A skill holds ${SKILL_FILE}, ${TESTS_FILE} and Markdown files in references/. Anything else, such as a script, is left out and listed.</li>
<li>A skill with errors, or with a draft already open, isn't imported. The list after the import says why.</li>
<li>You are the drafts' author, so you can change them before an admin reviews them.</li>
<li>The zip can be up to ${PACK_MAX_MB} MB, with up to 100 skills.</li>
</ul>
<form class="form" method="post" action="${IMPORT_PATH}" enctype="multipart/form-data">${csrfField(csrf)}
<label class="field"><span class="label">Zip file</span><input type="file" name="zip" accept=".zip,application/zip" required></label>
<label class="field"><span class="label">Owner for skills whose owner isn't a member <small>(optional)</small></span><input type="email" name="owner" value="${owner}" maxlength="320" autocomplete="off"><small class="hint">A pack's skills name their author as owner, who is often not in this 10x Wiki. Give a member's email to own those skills here: only that line of each changes. Leave it empty and those skills aren't imported.</small></label>
<div class="form-actions"><button class="btn" type="submit">${views.ICON.upload}Import as drafts</button><a class="btn ghost" href="/skills/review">Cancel</a></div>
</form>
</main>`;
}

function importedView(list: SkillList, can: SkillsActions, r: ImportResult): Html {
  const done: views.Banner = r.imported.length
    ? { kind: "ok", title: `${plural(r.imported.length, "draft")} imported.`, lines: ["Nobody's AI uses them until an admin of the skills bank approves each one."] }
    : { kind: "warn", title: "Nothing was imported.", lines: ["Every skill in the zip is listed below with the reason."] };
  const imported = r.imported.map(
    (i) =>
      html`<li><a href="${skillHref(i.name, "/draft")}"><strong>${i.name}</strong><span>${[i.published ? `changes a published ${i.kind}` : `new ${i.kind}`, ...(i.ownerSet ? ["owner set"] : []), i.warnings.length ? plural(i.warnings.length, "warning") : "no warnings"].join(" · ")}</span></a></li>`,
  );
  const refused = r.refused.map((x) => html`<li><strong>${x.folder}</strong><ul>${x.reasons.map((why) => html`<li>${why}</li>`)}</ul></li>`);
  const skipped = r.skippedFiles.map((f) => html`<li><code>${f.path}</code>: ${f.reason}</li>`);
  return html`<main class="main">${head("Import a pack", list, can, "review", done, "importSkills")}
${imported.length ? html`<h2>Imported as drafts</h2><ul class="index-list">${imported}</ul>` : ""}
${refused.length ? html`<h2>Not imported</h2><ul class="skill-checks warn">${refused}</ul>` : ""}
${skipped.length ? html`<h2>Files left out</h2><ul class="skill-checks">${skipped}</ul>` : ""}
<p><a class="btn ghost" href="/skills/review">Go to Review</a> <a class="btn ghost" href="${IMPORT_PATH}">Import another</a></p>
</main>`;
}

const KIND_LABEL: Record<string, string> = { draft: "draft", review: "sent back", publish: "published", rollback: "rolled back", retire: "retired", members: "members", restore: "restored" };

const HEALTH_TITLE: Record<string, string> = { unused: "Not used in 90 days", reads: "Reads a memory bank that's gone", skills: "Uses a skill that isn't published", owner: "Its owner has left", stale_draft: "Draft untouched for 30 days", overlap: "Overlaps another skill" };

/** The published items the health check lists, with why. A finding about a draft isn't about the published one. */
async function needsAttention(ctx: Ctx, list: SkillList): Promise<Map<string, string[]>> {
  const published = new Set(list.skills.map((s) => s.name));
  const out = new Map<string, string[]>();
  for (const f of (await ctx.app.core.skillsHealth(ctx.app.principal)).findings) {
    if (f.code === "stale_draft" || !published.has(f.skill)) continue;
    // An overlap is reported on the first of the two only: its message names both.
    const why = f.code === "overlap" ? f.message : (HEALTH_TITLE[f.code] ?? f.code);
    out.set(f.skill, [...new Set([...(out.get(f.skill) ?? []), why])]); // two missing skills are one reason
  }
  return out;
}

// ── Activity: the health check, what is out of use, then the history ──────

async function activity(ctx: Ctx, list: SkillList, can: SkillsActions): Promise<Response> {
  const { app } = ctx;
  if (!ctx.post) return activityPage(ctx, list, can, null, 200);
  try {
    if (field(ctx, "do", 20) !== "bringback") throw new Refused("bad_format", "That form wasn't understood. Reload the page and try again.");
    const name = field(ctx, "name", 200);
    const r = await app.core.bringBackSkill(app.principal, { name, change: field(ctx, "change", 200) }, web);
    return redirect(`${skillHref(name)}?done=broughtback&v=${r.version}`);
  } catch (error) {
    const problem = shown(error);
    if (!problem) throw error;
    return activityPage(ctx, list, can, problem, 400);
  }
}

async function activityPage(ctx: Ctx, list: SkillList, can: SkillsActions, problem: views.Banner | null, status: number): Promise<Response> {
  const { app } = ctx;
  // Together, not in turn. A health check that fails leaves the history; a sign-in that ended ends the request.
  const [report, out, bank] = await Promise.all([
    can.publish
      ? app.core.skillsHealth(app.principal).catch((error: unknown) => {
          if (error instanceof Refused && (error.code === "not_signed_in" || error.code === "not_a_member")) throw error;
          return "failed" as const;
        })
      : null,
    can.publish ? app.core.outOfUseSkills(app.principal) : [],
    app.core.skillsBankChanges(app.principal, 100),
  ]);
  // Asked to bring one back: its confirm step, or why it can't be.
  const wanted = can.publish && !ctx.post ? ctx.url.searchParams.get("bringback") : null;
  const item = wanted === null ? null : (out.find((o) => o.name === wanted) ?? null);
  const now = wanted === null || item ? undefined : list.skills.find((s) => s.name === wanted);
  const done: views.Banner | null = problem ?? (wanted === null || item ? null : { kind: "warn", title: now ? `${now.name} is published already, as v${now.version}. Nothing was changed.` : "There's nothing to bring back under that name." });
  const drafts = new Set(list.drafts?.map((d) => d.name));
  const attention = report === null ? "" : html`<section aria-labelledby="attention"><h2 id="attention">Needs attention</h2>${report === "failed" ? HEALTH_FAILED : healthView(report)}</section>`;
  return page(status, "Skills: activity", html`<main class="main">${head("Activity", list, can, "activity", done)}${item ? bringBackBox(item, drafts.has(item.name), app.csrf) : ""}<div class="activity">${attention}${out.length ? outOfUseView(out, drafts, ctx.now) : ""}<section aria-labelledby="history"><h2 id="history">History</h2>${historyView(ctx, bank)}</section></div></main>`, ctx.frame);
}

function outOfUseView(out: readonly OutOfUse[], drafts: ReadonlySet<string>, now: Date): Html {
  const rows = out.map(
    (o) =>
      html`<li><div><strong>${o.name}</strong>${drafts.has(o.name) ? html` <span class="chip warn">Draft open</span>` : ""}<small>${o.kind === "agent" ? "Agent" : "Skill"} · ${o.how === "retire" ? "retired" : "rolled back"} by ${o.by.split("@")[0]} · <time datetime="${o.at}">${when(o.at, now)}</time></small></div><a class="btn ghost" href="/skills/activity?bringback=${encodeURIComponent(o.name)}" aria-label="Bring back ${o.name}">Bring back</a></li>`,
  );
  return html`<section aria-labelledby="out-of-use"><h2 id="out-of-use">Out of use</h2><p class="small">No AI gets these. Bringing one back publishes what it last had, as a new version.</p><ul class="changes out-of-use">${rows}</ul></section>`;
}

/** Bound to the change that took it out of use: core refuses it once anything newer happened (D187). */
function bringBackBox(o: OutOfUse, draft: boolean, csrf: string): Html {
  return html`<div class="panel confirm"><h2>Bring back ${o.name}?</h2><p>This publishes v${o.content}'s content again, as v${o.next}. Every member's AI gets it from their next request.${draft ? " Its open draft stays as it is." : ""}</p><form method="post" action="/skills/activity">${csrfField(csrf)}<input type="hidden" name="do" value="bringback"><input type="hidden" name="name" value="${o.name}"><input type="hidden" name="change" value="${o.change}"><div class="form-actions"><button class="btn" type="submit">Bring back</button><a class="btn ghost" href="/skills/activity#out-of-use">Cancel</a></div></form></div>`;
}

function healthView(report: SkillsHealthReport): Html {
  const items = report.findings.map((f) => html`<li><a href="${skillHref(f.skill, f.code === "stale_draft" ? "/draft" : "")}"><strong>${f.skill}</strong><span>${HEALTH_TITLE[f.code] ?? f.code}: ${f.message}</span></a></li>`);
  return html`${report.findings.length ? html`<p><strong>${plural(report.findings.length, "thing")} to look at.</strong></p><ul class="index-list">${items}</ul>` : html`<div class="empty"><h3>Nothing to look at</h3><p>Every published skill was used lately, reads memory banks that exist, has an owner who's still here, and doesn't overlap another.</p></div>`}${report.countsKept ? "" : html`<p class="small">This 10x Wiki keeps no usage counts, so "not used" isn't checked.</p>`}`;
}

function historyView(ctx: Ctx, { changes, more }: { changes: readonly ChangeRecord[]; more: boolean }): Html {
  const rows = changes.map((c) => {
    const kind = c.meta.kind ?? "save";
    return html`<li><span class="chip${kind === "publish" || kind === "rollback" || kind === "retire" ? " warn" : ""}">${KIND_LABEL[kind] ?? kind}</span> ${c.meta.summary} <small>${c.meta.actor.split("@")[0]}${c.meta.trigger === "ai" ? "'s AI" : ""} · <time datetime="${c.meta.time}">${when(c.meta.time, ctx.now)}</time></small></li>`;
  });
  return html`<p class="small">Every change to the skills bank, newest first. To undo a publish, open the skill and use Roll back.</p>${rows.length ? html`<ul class="changes history">${rows}</ul>` : html`<p>No changes yet.</p>`}${more ? html`<p class="small">Older changes aren't shown.</p>` : ""}`;
}
