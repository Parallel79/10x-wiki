/**
 * One published skill or agent (docs/SKILLS-BANK.md 6.9, PAR-102): the page
 * at /skills/s/<name>. Two tabs: Instructions, with the list of its files,
 * the one being shown and the facts beside it; and Versions.
 *
 * It only makes the page: skills.ts reads what it shows and answers the
 * forms. The files are the published ones, never a draft's, and the counts
 * are here only when the caller read them, which core allows the bank's
 * admins alone. All of it works without the script: a tab, a file and a
 * confirm step are links, and the ⋯ menu is a <details>.
 */
import { readSkillMeta, SKILL_FILE, skillFieldsOf, type PublishedFile, type SkillList, type SkillsActions, type SkillUsage, type SkillVersion } from "@10x-wiki/core";
import { colourFile } from "./code-colour";
import { when } from "./forms";
import { html, skillHref, trusted, type Html } from "./html";
import { learnMore } from "./help";
import { renderMarkdown } from "./markdown";
import { SHELL_ICON } from "./shell";
import type { AgentRow, PartOf } from "./skills-groups";
import * as views from "./views";

/** A skill's body below its frontmatter, rendered and sanitised like any page (spec 7.1). */
export function rendered(bank: string, name: string, content: string, file = SKILL_FILE): Html {
  const f = skillFieldsOf(content);
  return trusted(renderMarkdown(f ? f.body : content, { bundle: bank, path: `skills/${name}/${file}`, title: name }));
}

/** The page's address for one of its files; the main one needs no name. */
const fileHref = (name: string, file: string, main: string) => skillHref(name, file === main ? "" : `?file=${encodeURIComponent(file)}`);

export type Confirm = "rollback" | "retire";

export interface SkillPageInput {
  readonly list: SkillList;
  readonly can: SkillsActions;
  /** SKILL.md or AGENT.md: what the page is about, whatever file it shows. */
  readonly main: PublishedFile;
  /** The file being shown; null: the Versions tab. */
  readonly shown: PublishedFile | null;
  readonly partOf: PartOf;
  /** An agent's skills as the library shows them; null for a skill. */
  readonly skills: readonly AgentRow[] | null;
  /** Newest first. */
  readonly versions: readonly SkillVersion[];
  /** Null: not an admin, or they couldn't be read. */
  readonly usage: SkillUsage | null;
  readonly hasDraft: boolean;
  readonly done: views.Banner | null;
  readonly confirm: Confirm | null;
  readonly csrf: string;
  readonly now: Date;
}

export function skillView(p: SkillPageInput): Html {
  const { main: f, can, partOf } = p;
  const s = f.skill;
  const agent = s.kind === "agent";
  // Named by one agent, and every agent could be read: it has one place in the library (R12).
  const only = partOf.sure && partOf.agents.length === 1 ? partOf.agents[0]! : null;
  const edit = can.draft ? html`<a class="btn" href="${skillHref(f.name, p.hasDraft ? "/draft" : "/edit")}">${p.hasDraft ? "Open its draft" : "Edit"}</a>` : "";
  const more = can.publish
    ? html`<details class="menu more"><summary class="btn ghost" aria-label="More: roll back or retire" title="Roll back or retire">${SHELL_ICON.more}</summary><div class="menu-items"><a href="${skillHref(f.name)}?confirm=rollback">Roll back</a><a href="${skillHref(f.name)}?confirm=retire">Retire</a></div></details>`
    : "";
  const made = p.versions.filter((v) => v.version !== null).length; // a retire is listed, but makes no version
  const tab = (label: string, href: string, current: boolean, count?: number) => html`<a href="${href}"${current ? trusted(' aria-current="page"') : ""}>${label}${count === undefined ? "" : html` <span class="count">${count}</span>`}</a>`;
  return html`<main class="main">
${only ? views.crumbs(["Skills", "/skills"], [only, skillHref(only)], f.name) : views.crumbs(["Skills", "/skills"], f.name)}
<div class="title-row"><div class="title-chips"><h1>${f.name}</h1><div class="chips"><span class="chip${agent ? " role" : ""}">${agent ? "Agent" : "Skill"} · v${s.version}</span>${p.hasDraft && can.draft ? html`<span class="chip warn">Draft open</span>` : ""}</div></div><div class="page-actions">${learnMore(can.publish ? "rollBackSkill" : "skills")}${edit}${more}</div></div>
<p class="lede">${s.description}</p>
${views.banner(p.done)}
${p.confirm ? confirmBox(p, p.confirm) : ""}
<nav class="tabs" aria-label="${f.name}">${tab("Instructions", skillHref(f.name), p.shown !== null)}${tab("Versions", skillHref(f.name, "?view=versions"), p.shown === null, made)}</nav>
${p.shown ? instructions(p, p.shown) : versionList(p)}
</main>`;
}

/**
 * Bound to the skill's latest change: core refuses it once anything newer happened (D190).
 * The file and the versions are read apart, so a publish between the two is caught here.
 */
function confirmBox(p: SkillPageInput, what: Confirm): Html {
  const name = p.main.name;
  const latest = p.versions[0];
  if (!latest || latest.content === null || latest.version !== p.main.skill.version) return html`${views.banner({ kind: "warn", title: `${name} changed while this page was opening. Open it again to see it as it is now.` })}`;
  const previous = p.versions[1]; // what was published before the latest change is what a roll back brings back
  const label = what === "rollback" ? "Roll back" : "Retire";
  const says =
    what === "retire"
      ? "No AI gets it any more, and it leaves the library. Its history keeps it, and an admin can bring it back from Activity."
      : previous && previous.content !== null
        ? `This undoes v${latest.version} and publishes what was there before it, as a new version. Every member's AI gets it from their next request. Roll back again to undo this.`
        : `This undoes v${latest.version}. Nothing was published before it, so nothing will be: no AI gets it any more, and it leaves the library. An admin can bring it back from Activity.`;
  return html`<div class="panel confirm"><h2>${label} ${name}?</h2><p>${says}</p><form method="post" action="${skillHref(name)}"><input type="hidden" name="csrf" value="${p.csrf}"><input type="hidden" name="do" value="${what}"><input type="hidden" name="change" value="${latest.change}"><div class="form-actions"><button class="btn" type="submit">${label}</button><a class="btn ghost" href="${skillHref(name)}">Cancel</a></div></form></div>`;
}

function instructions(p: SkillPageInput, shown: PublishedFile): Html {
  const { main } = p;
  const text =
    shown.file === main.file
      ? html`<div class="prose">${rendered(p.list.bank ?? "", main.name, main.content, main.file)}</div><details class="skill-file"><summary>${main.file}, exactly as approved</summary><pre class="code">${colourFile(main.content)}</pre></details>`
      : html`<div class="skill-file"><pre class="code">${colourFile(shown.content)}</pre></div>`;
  return html`<div class="skill-page">${fileList(main, shown.file)}<section class="skill-text" aria-labelledby="file-h"><h2 id="file-h"${shown.file === main.file ? trusted(' class="sr-only"') : ""}>${shown.file}</h2>${text}</section>${facts(p)}</div>`;
}

/** Every published file, the main one first; references/ is a group. */
function fileList(main: PublishedFile, current: string): Html {
  const REFS = "references/";
  const item = (file: string, label = file) => html`<li><a href="${fileHref(main.name, file, main.file)}"${file === current ? trusted(' aria-current="page"') : ""}>${label}</a></li>`;
  const refs = main.files.filter((f) => f.startsWith(REFS));
  return html`<nav class="file-list" aria-label="Files"><ul>${main.files.filter((f) => !f.startsWith(REFS)).map((f) => item(f))}${refs.length ? html`<li><span class="dir">${REFS}</span><ul>${refs.map((f) => item(f, f.slice(REFS.length)))}</ul></li>` : ""}</ul></nav>`;
}

function facts(p: SkillPageInput): Html {
  const { main, partOf } = p;
  const s = main.skill;
  const reads = readSkillMeta(main.content)?.reads ?? [];
  const names = (list: readonly (Html | string)[]) => list.map((x, i) => html`${i ? ", " : ""}${x}`);
  const link = (name: string) => html`<a href="${skillHref(name)}">${name}</a>`;
  const fact = (label: string, value: Html | string | readonly Html[]) => html`<dt>${label}</dt><dd>${value}</dd>`;
  const used = p.usage?.kept ? p.usage.skills.find((u) => u.name === main.name) : undefined;
  return html`<aside class="panel" aria-labelledby="facts-h"><h2 id="facts-h">About it</h2><dl class="skill-facts">${
    p.skills?.length ? fact("Skills", names(p.skills.map((r) => ("skill" in r ? link(r.skill.name) : html`${r.name} (${r.why})`)))) : ""
  }${partOf.agents.length || !partOf.sure ? fact("Part of", [...names(partOf.agents.map(link)), ...(partOf.sure ? [] : [html`<p class="small">An agent couldn't be read just now, so one may be missing here.</p>`])]) : ""}${fact("Use when", s.useWhen)}${fact("Not for", s.dontUseWhen)}${reads.length ? fact("Reads", reads.join(", ")) : ""}${fact("Owner", s.owner)}${used ? fact("Used", `${used.last30} in 30 days · ${used.last90} in 90`) : ""}</dl></aside>`;
}

function versionList(p: SkillPageInput): Html {
  return html`<ul class="changes versions">${p.versions.map((v) => html`<li><span>${v.note}</span><small>${v.by.split("@")[0]} · <time datetime="${v.at}">${when(v.at, p.now)}</time></small></li>`)}</ul>`;
}
