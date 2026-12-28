/** The library's groups and search (PAR-102, R1 to R8), without a Worker. */
import type { SkillSummary } from "@10x-wiki/core";
import { describe, expect, it } from "vitest";
import { agentsOf, libraryOf, matcher, partOf, searchLibrary, type AgentFacts, type Library } from "./skills-groups";

const item = (name: string, kind: "skill" | "agent" = "skill", more: Partial<SkillSummary> = {}): SkillSummary => ({ name, kind, description: `Does ${name}.`, useWhen: "", dontUseWhen: "", version: 1, owner: "", approvedBy: "", approvedAt: "", note: "", ...more });
const facts = (o: Record<string, readonly string[] | null>) => new Map(Object.entries(o).map(([k, v]): [string, AgentFacts] => [k, v && { skills: v, reads: ["Sales"] }]));
const shape = (l: Library) => ({
  agents: l.agents.map((g) => [g.agent.name, g.rows?.map((r) => ("skill" in r ? r.skill.name : `${r.name}: ${r.why}`)) ?? null]),
  alone: l.alone.map((s) => s.name),
});

const published = [item("zeta", "agent"), item("quote"), item("alpha", "agent"), item("brief"), item("notes"), item("audit")];
const library = libraryOf(published, facts({ zeta: ["quote", "brief"], alpha: ["brief", "ghost", "zeta"] }));

describe("libraryOf", () => {
  it("lists agents A to Z, each with its skills in its own order; a shared skill is under each; the rest are on their own", () => {
    expect(shape(library)).toEqual({
      agents: [
        ["alpha", ["brief", "ghost: not published", "zeta: an agent, not a skill"]],
        ["zeta", ["quote", "brief"]],
      ],
      alone: ["audit", "notes"],
    });
    expect(library.complete).toBe(true);
    expect(library.agents[0]!.reads).toEqual(["Sales"]);
  });

  it("shows every published item: each agent once, each skill under an agent or on its own, never both", () => {
    const under = new Set(library.agents.flatMap((g) => (g.rows ?? []).flatMap((r) => ("skill" in r ? [r.skill.name] : []))));
    const alone = library.alone.map((s) => s.name);
    expect(alone.filter((n) => under.has(n))).toEqual([]);
    expect([...library.agents.map((g) => g.agent.name), ...under, ...alone].sort()).toEqual(published.map((s) => s.name).sort());
  });

  it("shows a name an agent lists twice once", () => {
    const l = libraryOf([item("a", "agent"), item("s")], facts({ a: ["s", "s"] }));
    expect(shape(l).agents).toEqual([["a", ["s"]]]);
    expect(l.agents[0]!.names).toBe(1);
  });

  it("says when an agent couldn't be read, and keeps the skills it may name", () => {
    const l = libraryOf([item("a", "agent"), item("b", "agent"), item("s")], facts({ a: null, b: [] }));
    expect(shape(l)).toEqual({ agents: [["a", null], ["b", []]], alone: ["s"] });
    expect(l.complete).toBe(false);
  });

  it("copes with nothing published, and with no agents", () => {
    expect(shape(libraryOf([], new Map()))).toEqual({ agents: [], alone: [] });
    expect(shape(libraryOf([item("s")], new Map()))).toEqual({ agents: [], alone: ["s"] });
  });
});

it("agentsOf names every agent that uses a skill", () => {
  expect([...agentsOf(library)]).toEqual([["brief", ["alpha", "zeta"]], ["quote", ["zeta"]]]);
});

describe("search", () => {
  it("needs every word, in the name, description or Use when, whatever the case or accents", () => {
    const s = item("cv-check", "skill", { description: "Reads a Résumé.", useWhen: "Hiring in MÜNCHEN" });
    for (const q of ["", "  ", "CV", "resume", "résumé hiring", "munchen check"]) expect(matcher(q)(s), q).toBe(true);
    for (const q of ["cover", "resume cover"]) expect(matcher(q)(s), q).toBe(false);
  });

  it("keeps all the skills of an agent that matches, and only the matching ones of one that doesn't", () => {
    expect(shape(searchLibrary(library, "alpha"))).toEqual({ agents: [["alpha", ["brief", "ghost: not published", "zeta: an agent, not a skill"]]], alone: [] });
    const quote = searchLibrary(library, "quote");
    expect(shape(quote)).toEqual({ agents: [["zeta", ["quote"]]], alone: [] });
    expect(quote.agents[0]!.names).toBe(2); // the header still counts them all
    expect(shape(searchLibrary(library, "brief")).agents).toEqual([["alpha", ["brief"]], ["zeta", ["brief"]]]);
    expect(shape(searchLibrary(library, "notes"))).toEqual({ agents: [], alone: ["notes"] });
    expect(shape(searchLibrary(library, "nothing here"))).toEqual({ agents: [], alone: [] });
  });

  it("treats what's typed as text, never a pattern", () => {
    expect(shape(searchLibrary(library, ".*"))).toEqual({ agents: [], alone: [] });
  });
});

describe("partOf (R12, R16)", () => {
  it("names every agent of a shared skill, one of a skill with one, none of a skill on its own", () => {
    expect(partOf(library, "brief")).toEqual({ agents: ["alpha", "zeta"], sure: true });
    expect(partOf(library, "quote")).toEqual({ agents: ["zeta"], sure: true });
    expect(partOf(library, "notes")).toEqual({ agents: [], sure: true });
  });

  it("isn't sure while an agent can't be read, but an agent is never part of another", () => {
    const l = libraryOf(published, facts({ zeta: ["quote", "brief"], alpha: null }));
    expect(partOf(l, "quote")).toEqual({ agents: ["zeta"], sure: false });
    expect(partOf(l, "notes")).toEqual({ agents: [], sure: false });
    expect(partOf(library, "zeta")).toEqual({ agents: [], sure: true });
    expect(partOf(l, "zeta")).toEqual({ agents: [], sure: true });
  });
});
