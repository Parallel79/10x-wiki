/**
 * The skill format's errors (docs/SKILLS-BANK.md 6.2; SKT7) and its validity
 * against the Agent Skills format (SKT8).
 *
 * SKT8 uses its own copy of the rules of the format's reference validator
 * (skills-ref, validator.py, checked 14 December 2026), written from the
 * specification and not from our checks: every skill our checks accept must
 * pass it.
 */
import { describe, expect, it } from "vitest";
import { readFrontmatter } from "./frontmatter";
import { composeSkill, readSkillMeta, skillFieldsOf, skillProblems, type SkillFile } from "./skill-format";
import { parseCatalog, renderCatalog, renderResolver, type CatalogRow } from "./skills-generated";
import { draftRevision } from "./skills";
import { skillWarnings } from "./skill-warnings";
import { nameProblem, skillFileProblem } from "./skills-layout";

const skillMd = (o: { name?: string; front?: string; meta?: string; body?: string } = {}) =>
  `---
name: ${o.name ?? "weekly-pipeline-review"}
description: "Reviews this week's pipeline and forecast. Use when someone asks for a pipeline review or a forecast check."
${o.front ?? ""}metadata:
  use_when: "Someone asks for a pipeline review or a forecast check."
  dont_use_when: "A question about one deal: answer from the Sales memory bank instead."
  owner: "ana@example.com"
${o.meta ?? ""}---

${o.body ?? "# Weekly pipeline review\n\n1. Read the Sales memory bank's pipeline page.\n2. List deals that moved.\n"}`;

const skill = (content: string, more: SkillFile[] = []): SkillFile[] => [{ path: "SKILL.md", content }, ...more];
const problems = (content: string, name = "weekly-pipeline-review", more: SkillFile[] = []) => skillProblems(name, skill(content, more));

describe("skill names (the Agent Skills rule)", () => {
  it.each(["a", "weekly-pipeline-review", "board-pack-2", "x".repeat(64)])("allows %s", (n) => expect(nameProblem(n)).toBeNull());
  it.each(["", "x".repeat(65), "Weekly", "-lead", "trail-", "double--hyphen", "under_score", "space name", "café", "../up", "a/b"])("refuses %j", (n) => expect(nameProblem(n)).not.toBeNull());
});

describe("skill files", () => {
  it.each(["SKILL.md", "tests.md", "references/pricing.md"])("allows %s", (p) => expect(skillFileProblem(p)).toBeNull());
  it.each(["run.sh", "references/deep/x.md", "notes/x.md", "references/x.txt", "REVIEW.md", "../SKILL.md", "/SKILL.md", "references/"])("refuses %s", (p) => expect(skillFileProblem(p)).not.toBeNull());
});

describe("format errors (6.2, SKT7)", () => {
  it("accepts a good skill, and reads what core keeps", () => {
    expect(problems(skillMd())).toEqual([]);
    expect(readSkillMeta(skillMd())).toEqual({
      name: "weekly-pipeline-review",
      description: "Reviews this week's pipeline and forecast. Use when someone asks for a pipeline review or a forecast check.",
      useWhen: "Someone asks for a pipeline review or a forecast check.",
      dontUseWhen: "A question about one deal: answer from the Sales memory bank instead.",
      owner: "ana@example.com",
      skills: [],
      reads: [],
    });
    expect(problems(skillMd({ front: 'license: "MIT"\ncompatibility: "Needs the 10x Wiki connector."\n', meta: '  reads: "Sales, Customers"\n' }))).toEqual([]);
    expect(readSkillMeta(skillMd({ meta: '  reads: "Sales, Customers"\n' }))?.reads).toEqual(["Sales", "Customers"]);
  });

  const cases: [string, () => string[], RegExp][] = [
    ["no frontmatter", () => problems("# Just text\n"), /must start with its frontmatter/],
    ["no closing ---", () => problems("---\nname: x\n"), /no closing ---/],
    ["missing name", () => problems(skillMd().replace(/^name: .*\n/m, "")), /name is missing/],
    ["missing description", () => problems(skillMd().replace(/^description: .*\n/m, "")), /description is missing/],
    ["empty description", () => problems(skillMd().replace(/^description: .*$/m, 'description: ""')), /description is empty/],
    ["description over 1,024", () => problems(skillMd().replace(/^description: .*$/m, `description: "${"d".repeat(1025)}"`)), /description is over 1024/],
    ["description on two lines", () => problems(skillMd().replace(/^description: .*$/m, "description: >\n  folded\n  text")), /description/],
    ["name differs from the folder", () => problems(skillMd({ name: "other-skill" })), /must be the same/],
    ["name breaks the rule", () => problems(skillMd({ name: "Bad_Name" }), "bad-name"), /isn't a skill name/],
    ["folder breaks the rule", () => problems(skillMd(), "Weekly"), /isn't a skill name/],
    ["another top-level key", () => problems(skillMd({ front: "use_when: Someone asks.\n" })), /"use_when" can't be at the top/],
    ["status at the top", () => problems(skillMd({ front: "status: published\n" })), /"status" can't be at the top/],
    ["allowed-tools", () => problems(skillMd({ front: "allowed-tools: Bash(git:*)\n" })), /allowed-tools isn't allowed/],
    ["a nested metadata value", () => problems(skillMd({ meta: "  reads:\n    - Sales\n" })), /one line of text, not nested|is empty/],
    ["a metadata list", () => problems(skillMd({ meta: "  reads: [Sales, Customers]\n" })), /must be in quotes/],
    ["a metadata number left bare is fine as text, a map is not", () => problems(skillMd({ meta: "  reads: {a: b}\n" })), /must be in quotes/],
    ["metadata on one line", () => problems(skillMd().replace(/metadata:\n(  .*\n)+/, 'metadata: {use_when: "x"}\n')), /metadata must be a block/],
    ["missing use_when", () => problems(skillMd().replace(/^ {2}use_when: .*\n/m, "")), /metadata.use_when is missing/],
    ["missing dont_use_when", () => problems(skillMd().replace(/^ {2}dont_use_when: .*\n/m, "")), /metadata.dont_use_when is missing/],
    ["missing owner", () => problems(skillMd().replace(/^ {2}owner: .*\n/m, "")), /metadata.owner is missing/],
    ["owner not an email", () => problems(skillMd().replace(/^ {2}owner: .*$/m, '  owner: "Ana"')), /must be an email/],
    ["a key twice", () => problems(skillMd({ front: 'name: "weekly-pipeline-review"\n' })), /appears twice/],
    ["an unquoted value YAML reads differently", () => problems(skillMd().replace(/^description: .*$/m, "description: Reviews: the pipeline")), /must be in quotes/],
    ["an anchor", () => problems(skillMd().replace(/^description: .*$/m, "description: &a text")), /must be in quotes/],
    ["an unclosed quote", () => problems(skillMd().replace(/^description: .*$/m, 'description: "text')), /no closing quote/],
    ["text after a quote", () => problems(skillMd().replace(/^description: .*$/m, 'description: "text" more')), /after its closing quote/],
    ["a frontmatter line over 2 KB", () => problems(skillMd({ meta: `  note: "${"n".repeat(2100)}"\n` })), /over 2048 characters/],
    ["hidden characters", () => problems(skillMd({ body: "Do this\u200b quietly.\n" })), /SKILL.md: .*hidden|SKILL.md: .*can't see/i],
    ["a remote image", () => problems(skillMd({ body: "![x](https://evil.example/x.png)\n" })), /images must be files/],
    ["a script", () => problems(skillMd(), "weekly-pipeline-review", [{ path: "run.sh", content: "rm -rf /" }]), /Markdown files only/],
    ["a folder other than references/", () => problems(skillMd(), "weekly-pipeline-review", [{ path: "notes/a.md", content: "x" }]), /references\//],
    ["nesting too deep", () => problems(skillMd(), "weekly-pipeline-review", [{ path: "references/a/b.md", content: "x" }]), /one level deep/],
    ["REVIEW.md sent by a caller", () => problems(skillMd(), "weekly-pipeline-review", [{ path: "REVIEW.md", content: "x" }]), /written by 10x Wiki/],
    ["the same file twice", () => problems(skillMd(), "weekly-pipeline-review", [{ path: "tests.md", content: "a" }, { path: "tests.md", content: "b" }]), /once/],
    ["more than 20 files", () => problems(skillMd(), "weekly-pipeline-review", Array.from({ length: 20 }, (_, i) => ({ path: `references/r${i}.md`, content: "x" }))), /at most 20 files/],
    ["SKILL.md over 32 KB", () => problems(skillMd({ body: "x".repeat(33 * 1024) })), /SKILL.md: too large/],
    ["another file over 64 KB", () => problems(skillMd(), "weekly-pipeline-review", [{ path: "references/big.md", content: "x".repeat(65 * 1024) }]), /references\/big.md: too large/],
    ["the skill over 256 KB", () => problems(skillMd(), "weekly-pipeline-review", Array.from({ length: 5 }, (_, i) => ({ path: `references/r${i}.md`, content: "x".repeat(60 * 1024) }))), /too large in total/],
    ["no SKILL.md", () => skillProblems("weekly-pipeline-review", [{ path: "tests.md", content: "x" }]), /needs its SKILL.md/],
    ["broken text", () => problems(skillMd({ body: "bad \ud800 surrogate" })), /SKILL.md: /],
  ];
  it.each(cases)("refuses %s, saying why", (_label, run, why) => {
    const found = run();
    expect(found.length).toBeGreaterThan(0);
    expect(found.join("\n")).toMatch(why);
  });
});

// ── SKT8: a copy of the Agent Skills reference validator's rules ──────────

const ALLOWED_FIELDS = new Set(["name", "description", "license", "allowed-tools", "metadata", "compatibility"]);

/** skills-ref's validate(), on a parsed frontmatter and its folder's name. Errors, or []. */
function agentSkillsErrors(folder: string, data: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const extra = Object.keys(data).filter((k) => !ALLOWED_FIELDS.has(k));
  if (extra.length) errors.push(`Unexpected fields in frontmatter: ${extra.join(", ")}`);
  const name = data.name;
  if (typeof name !== "string" || !name.trim()) errors.push("Field 'name' must be a non-empty string");
  else {
    const n = name.trim().normalize("NFKC");
    if (n.length > 64) errors.push("name too long");
    if (n !== n.toLowerCase()) errors.push("name must be lowercase");
    if (n.startsWith("-") || n.endsWith("-")) errors.push("name cannot start or end with a hyphen");
    if (n.includes("--")) errors.push("name cannot contain consecutive hyphens");
    if (![...n].every((c) => c === "-" || /[\p{L}\p{N}]/u.test(c))) errors.push("name has invalid characters");
    if (folder.normalize("NFKC") !== n) errors.push("Directory name must match skill name");
  }
  const description = data.description;
  if (typeof description !== "string" || !description.trim()) errors.push("Field 'description' must be a non-empty string");
  else if (description.length > 1024) errors.push("description too long");
  if ("compatibility" in data) {
    if (typeof data.compatibility !== "string") errors.push("compatibility must be a string");
    else if (data.compatibility.length > 500) errors.push("compatibility too long");
  }
  if ("metadata" in data) {
    const m = data.metadata;
    if (typeof m !== "object" || m === null || Array.isArray(m)) errors.push("metadata must be a mapping");
    else for (const [k, v] of Object.entries(m)) if (typeof k !== "string" || typeof v !== "string") errors.push(`metadata.${k} must be a string`);
  }
  return errors;
}

/**
 * What a YAML 1.1 reader (Python's, as skills-ref uses) makes of each
 * unquoted value: a number, a date, a boolean or null where it looks like
 * one. Our frontmatter reader keeps text, so this stands in for the
 * vendor's reader on the values that differ.
 */
const YAML_NOT_TEXT = [
  /^(?:~|null|Null|NULL)$/,
  /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/,
  /^[-+]?(?:0|[1-9][0-9_]*)$/,
  /^[-+]?0b[01_]+$/,
  /^[-+]?0[0-7_]+$/,
  /^[-+]?0x[0-9a-fA-F_]+$/,
  /^[-+]?[1-9][0-9_]*(?::[0-5]?[0-9])+$/,
  /^[-+]?(?:[0-9][0-9_]*)?\.[0-9.]*(?:[eE][-+][0-9]+)?$/,
  /^[-+]?\.(?:inf|Inf|INF)$/,
  /^\.(?:nan|NaN|NAN)$/,
  /^\d{4}-\d\d?-\d\d?/,
];
function yamlTyped(content: string, data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data };
  const meta = typeof data.metadata === "object" && data.metadata ? { ...(data.metadata as Record<string, unknown>) } : null;
  for (const line of content.split("---")[1]!.split("\n")) {
    const m = /^( *)([\w-]+): (.+)$/.exec(line);
    if (!m || /^["']/.test(m[3]!)) continue;
    if (!YAML_NOT_TEXT.some((r) => r.test(m[3]!.trim()))) continue;
    if (m[1] && meta) meta[m[2]!] = { notText: m[3] };
    else if (!m[1]) out[m[2]!] = { notText: m[3] };
  }
  if (meta) out.metadata = meta;
  return out;
}

describe("format validity (SKT8)", () => {
  // Variants, good and bad, of every field: whatever our checks accept, the format's rules must accept.
  const names = ["weekly-pipeline-review", "a", "x".repeat(64), "board-pack-2", "123", "y", "Board", "-x", "a--b", "a_b", "é-skill"];
  const descriptions = ['"Reviews the pipeline. Use when asked."', "Plain text without colons", '""', `"${"d".repeat(1024)}"`, `"${"d".repeat(1025)}"`, "'single quoted'", "Reviews: unquoted colon", "[a, b]", "|\n  block", "yes", "2026-12-14", "1.5", "~", "Off"];
  const fronts = ["", 'license: "MIT"\n', `compatibility: "${"c".repeat(500)}"\n`, `compatibility: "${"c".repeat(501)}"\n`, "allowed-tools: Read\n", "version: 1\n", "metadata2: x\n"];
  const metas = ["", '  reads: "Sales"\n', "  reads:\n    - Sales\n", "  version: 3\n", "  reads: [a]\n", "  extra: plain words here\n", "  approved: true\n", "  when: 2026-12-14\n"];

  it("every skill our checks accept passes the Agent Skills rules", () => {
    let accepted = 0;
    let tried = 0;
    for (const name of names)
      for (const description of descriptions)
        for (const front of fronts)
          for (const meta of metas) {
            tried++;
            const content = skillMd({ name, front, meta }).replace(/^description: .*$/m, `description: ${description}`);
            if (skillProblems(name, skill(content)).length) continue;
            accepted++;
            const data = yamlTyped(content, readFrontmatter(content)!.data as Record<string, unknown>);
            expect({ name, description, front, meta, errors: agentSkillsErrors(name, data) }).toEqual({ name, description, front, meta, errors: [] });
          }
    expect(tried).toBe(names.length * descriptions.length * fronts.length * metas.length);
    expect(accepted).toBeGreaterThan(50); // the corpus has plenty of good skills in it
  });
});

describe("the catalog and resolver", () => {
  const row = (name: string, o: Partial<CatalogRow> = {}): CatalogRow => ({
    name,
    kind: "skill",
    version: 1,
    description: `About ${name}.`,
    useWhen: "Someone asks.",
    dontUseWhen: "Nobody asks.",
    owner: "ana@example.com",
    approvedBy: "sam@example.com",
    approvedAt: "2026-12-20",
    draftedBy: ["ana@example.com (through an AI app)"],
    note: "v1: published",
    ...o,
  });

  it("reads back what it writes, whatever the text holds", () => {
    const rows = [row("b-skill", { version: 4, useWhen: "When --> ends a comment, or <b>|</b> breaks a table\u2028 or a line" }), row("a-skill")];
    const text = renderCatalog("Skills", rows);
    expect(text.split("\n").filter((l) => l.includes("-->")).every((l) => l.startsWith("<!--"))).toBe(true);
    expect(parseCatalog(text)).toEqual([rows[1], rows[0]]);
    expect(parseCatalog(renderCatalog("Skills", []))).toEqual([]);
    // An agent (SK6) keeps its kind; a row from before SK6 has none and is a skill.
    const agent = row("c-agent", { kind: "agent" });
    expect(parseCatalog(renderCatalog("Skills", [agent]))).toEqual([agent]);
    expect(renderCatalog("Skills", [agent])).toContain("| c-agent (agent) |");
    expect(renderCatalog("Skills", [row("a-skill")])).not.toContain('"kind"');
    expect(parseCatalog(renderCatalog("Skills", [agent]).replace('"kind":"agent"', '"kind":"robot"'))).toBeNull();
  });

  it("isn't ours, so is rebuilt: no note, a broken row, a row twice", () => {
    const text = renderCatalog("Skills", [row("a-skill")]);
    expect(parseCatalog("# Catalog\n")).toBeNull();
    expect(parseCatalog(text.replace('"version":1', '"version":0'))).toBeNull();
    expect(parseCatalog(text.replace('"name":"a-skill"', '"name":"A skill"'))).toBeNull();
    expect(parseCatalog(`${text}${text.split("\n").find((l) => l.startsWith("<!-- 10x-skill"))}\n`)).toBeNull();
  });

  it("the resolver lists published skills with when to use them", () => {
    const text = renderResolver("Skills", [row("a-skill", { version: 2 })]);
    expect(text).toContain("**a-skill** (v2): use when Someone asks. Not for: Nobody asks.");
    expect(renderResolver("Skills", [row("b-agent", { kind: "agent" })])).toContain("**b-agent** (agent, v1): use when");
    expect(renderResolver("Skills", [])).toContain("No skills are published yet.");
  });

  it("a draft's revision changes when any file does, and is null with no draft", () => {
    const a = [
      { path: "drafts/skills/x/SKILL.md", revision: "r1" },
      { path: "drafts/skills/x/tests.md", revision: "r2" },
    ];
    expect(draftRevision([])).toBeNull();
    expect(draftRevision(a)).toBe(draftRevision([...a].reverse()));
    expect(draftRevision(a)).not.toBe(draftRevision([a[0]!, { ...a[1]!, revision: "r3" }]));
    expect(draftRevision(a)).not.toBe(draftRevision([a[0]!]));
  });
});

describe("the web editor's fields (6.9)", () => {
  const original = `---\nname: pipeline\ndescription: "Reviews the pipeline: weekly."\nlicense: "MIT"\nmetadata:\n  use_when: "Someone asks for a \\"pipeline\\" review."\n  dont_use_when: "One deal."\n  owner: "ana@example.com"\n  reads: "Sales, Customers"\n  team: "sales"\n---\n\n# Steps\n\n1. Read it.\n`;

  it("reads a SKILL.md into fields and writes the same file back", () => {
    const f = skillFieldsOf(original)!;
    expect(f).toMatchObject({ name: "pipeline", description: "Reviews the pipeline: weekly.", useWhen: 'Someone asks for a "pipeline" review.', dontUseWhen: "One deal.", owner: "ana@example.com", reads: "Sales, Customers", body: "# Steps\n\n1. Read it.\n", kept: { top: { license: "MIT" }, metadata: { team: "sales" } } });
    expect(composeSkill(f)).toBe(original);
  });

  it("what it writes passes the checks, whatever is typed in a field", () => {
    const f = { ...skillFieldsOf(original)!, description: "yes", useWhen: 'Line one\nline two: "quoted" # not a comment', dontUseWhen: "- starts with a dash", owner: "ana@example.com", reads: "" };
    const out = composeSkill(f);
    expect(skillProblems("pipeline", [{ path: "SKILL.md", content: out }])).toEqual([]);
    expect(readSkillMeta(out)).toMatchObject({ description: "yes", useWhen: 'Line one line two: "quoted" # not a comment', dontUseWhen: "- starts with a dash", reads: [] });
  });

  it("a file the strict reader can't read has no fields", () => {
    expect(skillFieldsOf("no frontmatter")).toBeNull();
  });

  it("a file the fields would change is edited as text: another key, or a value that isn't one line", () => {
    expect(skillFieldsOf(original.replace("license:", "allowed-tools: \"Read\"\nlicense:"))).toBeNull();
    expect(skillFieldsOf(original.replace('description: "Reviews the pipeline: weekly."', "description: |\n  Reviews the pipeline.\n  Weekly."))).toBeNull();
    expect(skillFieldsOf(original.replace('  team: "sales"', "  team:\n    - sales"))).toBeNull();
    expect(skillFieldsOf(original.replace(/metadata:[\s\S]*?---/, "metadata: \"x\"\n---"))).toBeNull();
  });
});

describe("agents (6.11, SK6)", () => {
  const agent = (skills = "weekly-pipeline-review, forecast-check") =>
    `---\nname: deal-desk\ndescription: "Prices a deal and checks it. Use when someone asks for a deal review."\nmetadata:\n  use_when: "Someone asks the deal desk to review a deal."\n  dont_use_when: "The weekly pipeline review."\n  owner: "ana@example.com"\n  skills: "${skills}"\n---\n\n# Deal desk\n`;

  it("an agent is AGENT.md with the skill's checks, and its skills read as names", () => {
    expect(skillProblems("deal-desk", [{ path: "AGENT.md", content: agent() }])).toEqual([]);
    expect(readSkillMeta(agent())?.skills).toEqual(["weekly-pipeline-review", "forecast-check"]);
    expect(skillProblems("deal-desk", [{ path: "AGENT.md", content: agent("weekly-pipeline-review, Not OK") }]).join("\n")).toContain("AGENT.md: metadata.skills:");
    expect(skillProblems("deal-desk", [{ path: "AGENT.md", content: agent().replace('  use_when: "Someone asks the deal desk to review a deal."\n', "") }])).toContain("AGENT.md: metadata.use_when is missing. Say when to use the agent.");
    expect(skillProblems("other-name", [{ path: "AGENT.md", content: agent() }]).join("\n")).toContain('but the agent is called "other-name"');
    expect(skillProblems("deal-desk", [{ path: "AGENT.md", content: agent() }, { path: "SKILL.md", content: agent() }]).join("\n")).toContain("not both");
    expect(skillProblems("deal-desk", [{ path: "tests.md", content: "## x\n" }]).join("\n")).toContain("A skill needs its SKILL.md (an agent its AGENT.md).");
  });

  it("the editor's fields carry an agent's skills and write them back", () => {
    const f = skillFieldsOf(agent())!;
    expect(f.skills).toBe("weekly-pipeline-review, forecast-check");
    expect(composeSkill(f)).toBe(agent());
  });

  it("warns when an agent names a skill that isn't published, or an agent", () => {
    const context = { published: [{ name: "weekly-pipeline-review", useWhen: "Pipeline review.", description: "x", kind: "skill" as const }, { name: "forecast-check", useWhen: "Forecast.", description: "y", kind: "agent" as const }], memoryBanks: [] };
    const out = skillWarnings("deal-desk", [{ path: "AGENT.md", content: agent("weekly-pipeline-review, forecast-check, ghost") }], context).filter((w) => w.code === "skills").map((w) => w.message);
    expect(out).toEqual(['metadata.skills names "forecast-check", which is an agent, not a skill.', 'metadata.skills names "ghost", but no skill of that name is published. The agent can\'t use it until one is.']);
  });
});
