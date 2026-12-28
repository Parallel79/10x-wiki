/** The library's groups and search (PAR-102, R1 to R8), without a Worker. */
import type { DraftSummary, SkillSummary } from "@10x-wiki/core";
import { describe, expect, it } from "vitest";
import { agentsOf, libraryOf, matcher, partOf, reviewQueue, searchLibrary, type AgentFacts, type Library, type ReviewQueue } from "./skills-groups";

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

describe("reviewQueue", () => {
  const draft = (name: string, kind: "skill" | "agent" = "skill", published = false): DraftSummary => ({ name, kind, draftRevision: "r", published, sentBack: false });
  const rows = (q: ReviewQueue) => q.groups.map((g) => [g.agent, g.rows.map((r) => [r.draft.name, ...(r.waits.length ? [`waits ${r.waits.join(" ")}`] : []), ...(r.needs.length ? [`needs ${r.needs.join(" ")}`] : [])].join(": "))]);

  it("agents with a draft first, then published agents that name a drafted skill, then the rest; skills in the agent's order", () => {
    const q = reviewQueue(
      [draft("zed", "agent"), draft("s2"), draft("s1"), draft("solo"), draft("beta", "agent"), draft("late"), draft("a-solo")],
      [item("acme", "agent"), item("idle", "agent"), item("done")],
      new Map([["zed", ["s2", "s1", "done"]], ["beta", []]]),
      facts({ acme: ["late", "s1"], idle: ["done"] }),
    );
    expect(rows(q)).toEqual([["beta", ["beta"]], ["zed", ["s2", "s1", "zed: waits s2 s1"]], ["acme", ["late"]], [null, ["a-solo", "solo"]]]);
    expect(q.groups.map((g) => g.progress)).toEqual([{ published: 0, of: 0 }, { published: 1, of: 3 }, null, null]);
    expect(q.unread).toEqual({ drafts: [], published: [] });
  });

  it("puts a shared skill in the first group only, and the later agent still waits for it", () => {
    const q = reviewQueue([draft("a", "agent"), draft("b", "agent"), draft("s")], [], new Map([["a", ["s"]], ["b", ["s"]]]), new Map());
    expect(rows(q)).toEqual([["a", ["s", "a: waits s"]], ["b", ["b: waits s"]]]);
  });

  it("goes by an agent's open draft, not its published version: a skill the draft drops isn't in its group", () => {
    const q = reviewQueue([draft("a", "agent", true), draft("dropped"), draft("added")], [item("a", "agent")], new Map([["a", ["added"]]]), facts({ a: ["dropped"] }));
    expect(rows(q)).toEqual([["a", ["added", "a: waits added"]], [null, ["dropped"]]]);
  });

  it("never waits for a published skill, though its change is still listed first; a skill with no draft is needed", () => {
    const q = reviewQueue([draft("a", "agent"), draft("s", "skill", true)], [item("s")], new Map([["a", ["s", "ghost", "ghost"]]]), new Map());
    expect(rows(q)).toEqual([["a", ["s", "a: needs ghost"]]]);
    expect(q.groups[0]!.progress).toEqual({ published: 1, of: 2 });
  });

  it("ignores another agent's name: it's no skill to wait for", () => {
    const q = reviewQueue([draft("a", "agent"), draft("b", "agent")], [item("c", "agent")], new Map([["a", ["b", "c"]], ["b", []]]), facts({ c: [] }));
    expect(rows(q)).toEqual([["a", ["a"]], ["b", ["b"]]]);
    expect(q.groups[0]!.progress).toEqual({ published: 0, of: 0 });
  });

  it("says when an agent couldn't be read, and still lists every draft", () => {
    const q = reviewQueue([draft("a", "agent"), draft("s")], [], new Map([["a", null]]), new Map());
    expect(rows(q)).toEqual([["a", ["a"]], [null, ["s"]]]);
    expect([q.unread, q.groups[0]!.progress]).toEqual([{ drafts: ["a"], published: [] }, null]);
    expect(reviewQueue([draft("s")], [item("b", "agent")], new Map(), facts({ b: null })).unread).toEqual({ drafts: [], published: ["b"] });
    expect(reviewQueue([], [], new Map(), new Map())).toEqual({ groups: [], unread: { drafts: [], published: [] } });
  });

  it("doesn't mind an unread published agent when no drafted skill is left for it", () => {
    const none = { drafts: [], published: [] };
    expect(reviewQueue([draft("a", "agent")], [item("other", "agent")], new Map([["a", []]]), new Map()).unread).toEqual(none);
    expect(reviewQueue([draft("a", "agent"), draft("s")], [item("other", "agent")], new Map([["a", ["s"]]]), new Map()).unread).toEqual(none);
  });

  it("whatever names what: each draft once, and approving from the top never reaches an agent that waits", () => {
    let seed = 7;
    const random = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 16) % n;
    let waited = 0;
    let needed = 0;
    for (let round = 0; round < 200; round++) {
      const skills = Array.from({ length: 8 }, (_, i) => `s${i}`);
      const names = () => skills.filter(() => random(3) === 0);
      let live = [...skills.filter(() => random(3) === 0).map((n) => item(n)), item("p1", "agent"), item("p2", "agent")];
      const published = new Map([["p1", names()], ["p2", names()]]);
      const drafted = new Map([["d1", names()], ["d2", names()], ["p1", names()]]);
      let open = [...[...drafted.keys()].map((n) => draft(n, "agent", n === "p1")), ...skills.filter(() => random(2) === 0).map((n) => draft(n, "skill", live.some((s) => s.name === n)))];
      const plan = reviewQueue(open, live, drafted, facts(Object.fromEntries(published))).groups.flatMap((g) => g.rows.map((r) => r.draft.name));
      for (const r of reviewQueue(open, live, drafted, facts(Object.fromEntries(published))).groups.flatMap((g) => g.rows)) {
        waited += r.waits.length;
        needed += r.needs.length;
      }
      expect([...plan].sort()).toEqual(open.map((d) => d.name).sort());
      for (const name of plan) {
        const row = reviewQueue(open, live, drafted, facts(Object.fromEntries(published))).groups.flatMap((g) => g.rows).find((r) => r.draft.name === name)!;
        expect(row.waits, `round ${round}, ${name}`).toEqual([]);
        open = open.filter((d) => d.name !== name);
        live = [...live.filter((s) => s.name !== name), item(name, row.draft.kind)];
        if (row.draft.kind === "agent") published.set(name, drafted.get(name)!);
      }
    }
    expect(Math.min(waited, needed)).toBeGreaterThan(200); // the banks really mix drafted and missing skills
  });
});
