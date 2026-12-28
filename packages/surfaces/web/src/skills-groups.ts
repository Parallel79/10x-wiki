/**
 * Which skills go under which agent in the web app (PAR-102): plain
 * functions, no I/O and no markup, so they're tested without a Worker.
 *
 * The catalog (listSkills) doesn't say which skills an agent names or what
 * it reads: the caller gets those from core (agentUses) and passes them in
 * as `facts`.
 */
import type { DraftSummary, SkillSummary } from "@10x-wiki/core";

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

// ── Review (R18 to R24) ───────────────────────────────────────────────────

export interface ReviewRow {
  readonly draft: DraftSummary;
  /** An agent's draft: the skills it names that aren't published but have an open draft. */
  readonly waits: readonly string[];
  /** An agent's draft: the skills it names that are neither published nor drafted. */
  readonly needs: readonly string[];
}

export interface ReviewGroup {
  /** The agent, or null for the skills on their own. */
  readonly agent: string | null;
  /** Skills in the agent's own order, then the agent's draft if it has one. */
  readonly rows: readonly ReviewRow[];
  /** With an agent's draft: how many of the skills it names are published now. Null: no draft of it, or its skills couldn't be read. */
  readonly progress: { readonly published: number; readonly of: number } | null;
}

export interface ReviewQueue {
  readonly groups: readonly ReviewGroup[];
  /**
   * Agents whose skills couldn't be read, where that may change the list: a
   * draft may come before a skill it needs, and a published agent's drafted
   * skills may be on their own.
   */
  readonly unread: { readonly drafts: readonly string[]; readonly published: readonly string[] };
}

/**
 * Every open draft once, in the order to approve them: agents with a draft,
 * then published agents that name a drafted skill, then the rest. A skill
 * several agents name goes in the first of their groups, so from the top no
 * agent comes before a skill it needs.
 *
 * `drafted` holds the skills each agent's draft names (null: unreadable), and
 * `facts` those of the published agents. An agent with an open draft is judged
 * by the draft alone.
 */
export function reviewQueue(drafts: readonly DraftSummary[], published: readonly SkillSummary[], drafted: ReadonlyMap<string, readonly string[] | null>, facts: ReadonlyMap<string, AgentFacts>): ReviewQueue {
  const open = new Map(drafts.map((d) => [d.name, d]));
  const live = new Map(published.map((s) => [s.name, s.kind]));
  const isDraftedSkill = (name: string) => open.get(name)?.kind === "skill";
  const placed = new Set<string>();
  const unread = { drafts: [] as string[], published: [] as string[] };
  /** The drafted skills an agent names that no group above has taken. */
  const take = (names: readonly string[]): ReviewRow[] =>
    names.flatMap((name) => {
      if (!isDraftedSkill(name) || placed.has(name)) return [];
      placed.add(name);
      return [{ draft: open.get(name)!, waits: [], needs: [] }];
    });
  const sorted = <T extends { readonly name: string }>(items: readonly T[]) => [...items].sort((a, b) => (a.name < b.name ? -1 : 1));

  const withDraft = sorted(drafts.filter((d) => d.kind === "agent")).map((draft): ReviewGroup => {
    const names = drafted.get(draft.name) ?? null;
    if (!names) {
      unread.drafts.push(draft.name);
      return { agent: draft.name, rows: [{ draft, waits: [], needs: [] }], progress: null };
    }
    // Another agent's name isn't a skill to wait for: the draft's own checks warn about it.
    const skills = [...new Set(names)].filter((n) => live.get(n) === "skill" || isDraftedSkill(n) || (!live.has(n) && !open.has(n)));
    const missing = skills.filter((n) => live.get(n) !== "skill");
    return {
      agent: draft.name,
      rows: [...take(skills), { draft, waits: missing.filter(isDraftedSkill), needs: missing.filter((n) => !isDraftedSkill(n)) }],
      progress: { published: skills.length - missing.length, of: skills.length },
    };
  });
  const withoutDraft = sorted(published.filter((s) => s.kind === "agent" && !open.has(s.name))).flatMap((agent): ReviewGroup[] => {
    const f = facts.get(agent.name) ?? null;
    if (!f) unread.published.push(agent.name);
    const rows = take(f?.skills ?? []);
    return rows.length ? [{ agent: agent.name, rows, progress: null }] : [];
  });
  const rest = sorted(drafts.filter((d) => d.kind === "skill" && !placed.has(d.name))).map((draft): ReviewRow => ({ draft, waits: [], needs: [] }));
  return {
    groups: [...withDraft, ...withoutDraft, ...(rest.length ? [{ agent: null, rows: rest, progress: null }] : [])],
    unread: { drafts: unread.drafts, published: rest.length ? unread.published : [] }, // nothing on its own: nothing misplaced
  };
}
