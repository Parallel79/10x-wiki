/**
 * The skills library (docs/SKILLS-BANK.md 6.9, PAR-102): the page at
 * /skills. One open card per published agent with the skills it names, the
 * other skills "On their own", a search and filters. Which skills go where
 * is skills-groups.ts; this gets what they need and makes the page.
 *
 * It works without the script: a card is a <details>, the search a GET
 * form, a filter a link. A name an agent lists that isn't published says
 * only that, never whether a draft of it exists. Use counts are here only
 * when the caller read them, which core allows the bank's admins alone.
 */
import { Refused, type SkillList, type SkillSummary, type SkillUsage } from "@10x-wiki/core";
import type { Ctx } from "./context";
import { html, skillHref, trusted, type Html } from "./html";
import { SHELL_ICON } from "./shell";
import { agentsOf, libraryOf, matcher, searchLibrary, type AgentFacts, type AgentGroup, type Library } from "./skills-groups";

export type Show = "all" | "agents" | "skills" | "attention";
const SHOW: Record<Show, string> = { all: "All", agents: "Agents", skills: "Skills", attention: "Needs attention" };

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** What the address asks for. "Needs attention" is the bank's admins': for anyone else it's All, like any unknown word. */
export function asked(url: URL, admin: boolean): { show: Show; query: string } {
  const s = url.searchParams.get("show") ?? "";
  const show = s === "agents" || s === "skills" || (s === "attention" && admin) ? s : "all";
  return { show, query: (url.searchParams.get("q") ?? "").trim().slice(0, 200) };
}

/** What each published agent uses, from core (never counted as a use). If none can be read, each card says so; a sign-in that ended still ends the request. */
export async function agentFacts(ctx: Ctx, list: SkillList): Promise<ReadonlyMap<string, AgentFacts>> {
  const agents = list.skills.filter((s) => s.kind === "agent").map((s) => s.name);
  if (!agents.length) return new Map();
  return ctx.app.core.agentUses(ctx.app.principal, agents).catch((error: unknown) => {
    if (!(error instanceof Refused) || error.code === "not_signed_in" || error.code === "not_a_member") throw error;
    return new Map();
  });
}

export interface LibraryInput {
  readonly list: SkillList;
  readonly facts: ReadonlyMap<string, AgentFacts>;
  readonly show: Show;
  readonly query: string;
  /** May write drafts: what an empty bank suggests. */
  readonly canDraft: boolean;
  /** The bank's admins: the "Needs attention" filter, and the counts. */
  readonly admin: boolean;
  /** Null: not an admin, or they couldn't be read. */
  readonly usage: SkillUsage | null;
  /** For "Needs attention": each published item the health check lists, with why. Null: the check failed. */
  readonly attention: ReadonlyMap<string, readonly string[]> | null;
}

const link = (show: Show, query: string) => {
  const q = new URLSearchParams({ ...(query ? { q: query } : {}), ...(show === "all" ? {} : { show }) }).toString();
  return `/skills${q ? `?${q}` : ""}`;
};

export function libraryView(p: LibraryInput): Html {
  const { list, show, query } = p;
  if (!list.skills.length) {
    return html`<div class="empty spaced"><h2>No skills are published yet</h2><p>${p.canDraft ? "Write one with New, then New skill. Or ask your AI: “Help me write a company skill for the weekly pipeline review, and propose it.”" : "When an admin publishes one, it shows here and every member's AI can use it."}</p></div>`;
  }
  const counts = p.usage?.kept ? new Map(p.usage.skills.map((u) => [u.name, u.last30])) : null;
  const uses = (s: SkillSummary) => (counts ? plural(counts.get(s.name) ?? 0, "use") : null);
  const whole = libraryOf(list.skills, p.facts);
  const filters = (["all", "agents", "skills", ...(p.admin ? (["attention"] as const) : [])] as const).map(
    (f) => html`<a class="filter${f === "attention" ? " warn" : ""}" href="${link(f, query)}"${f === show ? trusted(' aria-current="true"') : ""}>${SHOW[f]}</a>`,
  );
  const tools = html`<div class="library-tools"><form role="search" method="get" action="/skills">${show === "all" ? "" : html`<input type="hidden" name="show" value="${show}">`}<input type="search" name="q" value="${query}" maxlength="200" autocomplete="off" placeholder="Search skills by name or what they do" aria-label="Search skills by name or what they do"></form><nav class="library-filters" aria-label="Show">${filters}</nav></div>`;
  const notes = p.usage ? html`<p class="small library-note">${p.usage.kept ? "Uses: times an AI app fetched it in the last 30 days." : "This 10x Wiki doesn't keep counts of how often each skill is used."}</p>` : "";
  const body = show === "skills" || show === "attention" ? flat(p, whole, uses) : grouped(p, whole, uses);
  return html`${tools}${body ?? nothing(show, query)}${notes}`;
}

/** Also on Activity, which shows the same check in full. */
export const HEALTH_FAILED = html`<div class="banner warn" role="status">${SHELL_ICON.warn}<div><strong>The health check couldn't run.</strong><p>Reload the page to try again.</p></div></div>`;

type Uses = (s: SkillSummary) => string | null;

/** All and Agents: cards, then (All only) the skills on their own. Null when there's nothing to show. */
function grouped(p: LibraryInput, whole: Library, uses: Uses): Html | null {
  const found = searchLibrary(whole, p.query);
  const alone = p.show === "all" ? found.alone : [];
  if (!found.agents.length && !alone.length) return null;
  const doubt = whole.complete ? "" : html`<p class="small">Some of these may belong to an agent above whose skills couldn't be read.</p>`;
  return html`${found.agents.map((g) => card(g, uses))}${alone.length ? html`<section aria-labelledby="alone-h"><h2 class="alone-h" id="alone-h">On their own</h2>${doubt}<ul class="skill-rows boxed">${alone.map((s) => row(s, uses(s)))}</ul></section>` : ""}`;
}

/** Skills, and Needs attention: one list, each item once, naming its agents. */
function flat(p: LibraryInput, whole: Library, uses: Uses): Html | null {
  if (p.show === "attention" && !p.attention) return HEALTH_FAILED;
  const users = agentsOf(whole);
  const match = matcher(p.query);
  const items = p.list.skills.filter((s) => (p.show === "skills" ? s.kind === "skill" : p.attention!.has(s.name)) && match(s)).sort((a, b) => (a.name < b.name ? -1 : 1));
  if (!items.length) return null;
  const doubt = whole.complete ? "" : html`<p class="small">An agent's skills couldn't be read, so it may be missing here. Reload to try again.</p>`;
  const more = p.show === "attention" ? html`<p class="small">Each one in full, and drafts left for a while, are under <a href="/skills/activity">Activity</a>.</p>` : "";
  return html`${doubt}${more}<ul class="skill-rows boxed">${items.map((s) => {
    const agents = users.get(s.name) ?? [];
    const under = [...(p.show === "attention" ? p.attention!.get(s.name)! : []), ...(agents.length ? [`Used by ${agents.join(", ")}`] : [])];
    return row(s, uses(s), under.join(" · "));
  })}</ul>`;
}

function nothing(show: Show, query: string): Html {
  const text = query ? `Nothing ${show === "all" ? "" : `under ${SHOW[show]} `}matches “${query}”.` : show === "attention" ? "Nothing needs attention." : show === "agents" ? "No agents are published yet." : "No skills are published yet.";
  return html`<div class="empty spaced"><p>${text}</p><p><a href="/skills">Show all skills and agents</a></p></div>`;
}

function row(s: SkillSummary, uses: string | null, under = ""): Html {
  return html`<li class="skill-row"><span class="skill-name"><a href="${skillHref(s.name)}">${s.name}</a>${s.kind === "agent" ? html` <span class="chip role">Agent</span>` : ""}</span><span class="skill-what"><span class="clip">${s.description}</span>${under ? html`<small>${under}</small>` : ""}</span><span class="skill-v">v${s.version}</span>${uses === null ? "" : html`<span class="skill-uses">${uses}</span>`}</li>`;
}

/** An agent and its skills. Open sits beside the <summary>, not in it: a link inside a button can't be reached by some screen readers. */
function card(g: AgentGroup, uses: Uses): Html {
  const { agent, rows } = g;
  const facts = [rows ? plural(g.names, "skill") : null, g.reads.length ? `reads ${g.reads.join(", ")}` : null, uses(agent)].filter((x) => x !== null).join(" · ");
  const body = rows === null
    ? html`<p class="agent-note">Its skills couldn't be read just now. Reload the page to try again.</p>`
    : rows.length
      ? html`<ul class="skill-rows">${rows.map((r) => ("skill" in r ? row(r.skill, uses(r.skill)) : html`<li class="skill-row"><span class="skill-name">${r.name}</span><span class="skill-what">${r.why}</span></li>`))}</ul>`
      : html`<p class="agent-note">It names no skills.</p>`;
  return html`<section class="agent-card" aria-label="${agent.name}"><details open><summary><span class="twisty">${SHELL_ICON.chev}</span><h2>${agent.name}</h2><span class="chip role">Agent</span><span class="clip">${agent.description}</span><span class="agent-facts">${facts}</span></summary>${body}</details><a class="agent-open" href="${skillHref(agent.name)}">Open<span class="sr-only"> ${agent.name}</span></a></section>`;
}
