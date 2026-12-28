/**
 * Which skills go under which agent in the web app (PAR-102): plain
 * functions, no I/O and no markup, so they're tested without a Worker.
 *
 * The catalog (listSkills) doesn't say which skills an agent names or what
 * it reads: the caller gets those from core (agentUses) and passes them in
 * as `facts`.
 */
import type { SkillSummary } from "@10x-wiki/core";

/** What an agent's file says. Null: the file couldn't be read. */
export type AgentFacts = { readonly skills: readonly string[]; readonly reads: readonly string[] } | null;

/** One line under an agent: a published skill, or a name that isn't one, with why. */
export type AgentRow = { readonly skill: SkillSummary } | { readonly name: string; readonly why: "not published" | "an agent, not a skill" };

export interface AgentGroup {
  readonly agent: SkillSummary;
  /** Null: the agent's file couldn't be read, so its skills aren't known. */
  readonly rows: readonly AgentRow[] | null;
  /** The skills it names in all, however many of them a search shows. */
  readonly names: number;
  readonly reads: readonly string[];
}

export interface Library {
  /** A to Z. */
  readonly agents: readonly AgentGroup[];
  /** Published skills no agent names, A to Z. */
  readonly alone: readonly SkillSummary[];
  /** False when an agent couldn't be read: a skill in `alone` may be one of its. */
  readonly complete: boolean;
}

const byName = (a: SkillSummary, b: SkillSummary) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** The library: each agent with its skills in its own order, and the skills no agent names. */
export function libraryOf(published: readonly SkillSummary[], facts: ReadonlyMap<string, AgentFacts>): Library {
  const all = new Map(published.map((s) => [s.name, s]));
  const named = new Set<string>();
  let complete = true;
  const agents = published
    .filter((s) => s.kind === "agent")
    .sort(byName)
    .map((agent): AgentGroup => {
      const f = facts.get(agent.name) ?? null;
      if (!f) {
        complete = false;
        return { agent, rows: null, names: 0, reads: [] };
      }
      const rows = [...new Set(f.skills)].map((name): AgentRow => {
        named.add(name);
        const skill = all.get(name);
        return !skill ? { name, why: "not published" } : skill.kind === "agent" ? { name, why: "an agent, not a skill" } : { skill };
      });
      return { agent, rows, names: rows.length, reads: f.reads };
    });
  return { agents, alone: published.filter((s) => s.kind === "skill" && !named.has(s.name)).sort(byName), complete };
}

/** The agents that name each skill, A to Z. */
export function agentsOf(library: Library): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, string[]>();
  for (const g of library.agents) for (const r of g.rows ?? []) if ("skill" in r) out.set(r.skill.name, [...(out.get(r.skill.name) ?? []), g.agent.name]);
  return out;
}

export interface PartOf {
  /** The published agents that name the skill, A to Z. */
  readonly agents: readonly string[];
  /** False when an agent couldn't be read: it may name the skill too. */
  readonly sure: boolean;
}

/** Which agents a skill is part of. An agent is part of none. */
export function partOf(library: Library, name: string): PartOf {
  if (library.agents.some((g) => g.agent.name === name)) return { agents: [], sure: true };
  return { agents: agentsOf(library).get(name) ?? [], sure: library.complete };
}

/** Lower case without accents, so "resume" finds "Résumé". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Whether every word of the search is in a skill's name, description or "Use when". An empty search matches all. */
export function matcher(query: string): (s: SkillSummary) => boolean {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return (s) => {
    if (!words.length) return true;
    const text = plain(`${s.name}\n${s.description}\n${s.useWhen}`);
    return words.every((w) => text.includes(w));
  };
}

/** What a search leaves: an agent that matches keeps all its skills; otherwise only its skills that match. */
export function searchLibrary(library: Library, query: string): Library {
  const match = matcher(query);
  const agents = library.agents.flatMap((g): AgentGroup[] => {
    if (match(g.agent)) return [g];
    const rows = (g.rows ?? []).filter((r) => "skill" in r && match(r.skill));
    return rows.length ? [{ ...g, rows }] : [];
  });
  return { ...library, agents, alone: library.alone.filter(match) };
}
