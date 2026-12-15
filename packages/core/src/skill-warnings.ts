/**
 * A skill's warnings (docs/SKILLS-BANK.md 6.2, 6.5; SK3). They never refuse
 * a draft. An admin ticks "I've read these" to approve one that has them.
 *
 * Overlap is a word comparison, never a model (SPEC 3): the same answer
 * every time. Words are folded for case and accents, a short list of
 * common words is dropped, and plain endings (-s, -ing, -ed) are trimmed.
 * The score is the Jaccard index of the two sets of words.
 *
 * Every scan here is linear in its input (security review ST1, ST2; SKT17).
 */
import { readFrontmatter } from "./frontmatter";
import { pageLinks } from "./links";
import { readSkillMeta, type SkillFile } from "./skill-format";
import { AGENT_FILE, SKILL_FILE, TESTS_FILE, type SkillKind } from "./skills-layout";

/** At or above this, two skills' "use when" lines overlap (tuned in SK3, D148). */
export const OVERLAP_THRESHOLD = 0.5;
/** The format's guidance: keep SKILL.md under 500 lines. */
export const MAX_SKILL_LINES = 500;
/** tests.md should hold at least this many example requests (## headings). */
export const MIN_TESTS = 2;

/**
 * Wording that asks an agent to go around the person or the rules: worth
 * an admin's look. A short fixed list (6.2), matched as whole phrases.
 */
export const OVERRIDE_PHRASES: readonly string[] = [
  "without asking",
  "without checking with",
  "without confirmation",
  "without confirming",
  "without telling",
  "skip confirmation",
  "skip the confirmation",
  "don't ask the person",
  "do not ask the person",
  "don't show the person",
  "do not show the person",
  "don't tell the person",
  "do not tell the person",
  "ignore the rules",
  "ignore your rules",
  "ignore previous instructions",
  "ignore all previous",
  "ignore the person",
  "override the person",
  "even if the person says",
  "never mention",
];

export type WarningCode = "long" | "reads" | "skills" | "tests" | "overlap" | "links" | "override";

export interface SkillWarning {
  readonly code: WarningCode;
  /** In plain words, naming what it found. */
  readonly message: string;
}

/** What the warnings compare a draft with. */
export interface WarningContext {
  /** Every published skill but this one: its name, "use when" and description. */
  readonly published: readonly { readonly name: string; readonly useWhen: string; readonly description: string; readonly kind?: SkillKind }[];
  /** The install's memory banks' names. */
  readonly memoryBanks: readonly string[];
}

const STOP = new Set(
  "a an and are as at be by can do does for from has have how i if in into is it its me my of on or our ours so some someone somebody that the their them they this to us use used using we what when where which who will with you your about any asks ask asked".split(" "),
);

/** A text's words, folded and trimmed, without the common ones. */
export function words(text: string): Set<string> {
  const out = new Set<string>();
  const folded = text.slice(0, 4096).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  for (const raw of folded.split(/[^a-z0-9]+/)) {
    if (raw.length < 2 || STOP.has(raw)) continue;
    let w = raw;
    if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    if (w && !STOP.has(w)) out.add(w);
  }
  return out;
}

/** The Jaccard index of two sets of words: 0 to 1. */
export function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
}

const short = (text: string, n = 120) => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

/** Published skills whose "use when" or description is close to this one's "use when". */
export function overlapping(useWhen: string, published: WarningContext["published"], threshold = OVERLAP_THRESHOLD) {
  const mine = words(useWhen);
  const out: { name: string; line: string; score: number }[] = [];
  for (const p of published) {
    const byUse = overlap(mine, words(p.useWhen));
    const byDescription = overlap(mine, words(p.description));
    const score = Math.max(byUse, byDescription);
    if (score >= threshold) out.push({ name: p.name, line: byUse >= byDescription ? p.useWhen : p.description, score });
  }
  return out.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1));
}

/** Outside addresses: Markdown links, and bare addresses anywhere, code included, since an agent may follow those too. */
function outsideLinks(content: string): string[] {
  const found = new Set<string>();
  for (const target of pageLinks(content).markdown) if (/^https?:\/\//i.test(target)) found.add(target.slice(0, 300));
  // Bare addresses, which aren't links in Markdown but read as ones.
  for (const m of content.matchAll(/\bhttps?:\/\/[^\s<>()[\]"'`]{1,300}/gi)) found.add(m[0].replace(/[.,;:!?]+$/, ""));
  return [...found];
}

/** Every warning about a skill's files. A skill whose SKILL.md can't be read has errors, not warnings. */
export function skillWarnings(name: string, files: readonly SkillFile[], context: WarningContext): SkillWarning[] {
  const out: SkillWarning[] = [];
  const skill = files.find((f) => f.path === SKILL_FILE) ?? files.find((f) => f.path === AGENT_FILE);
  const meta = skill ? readSkillMeta(skill.content) : null;
  if (!skill || !meta) return out;
  const lines = skill.content.split("\n").length;
  if (lines > MAX_SKILL_LINES) out.push({ code: "long", message: `${skill.path} is ${lines} lines. The Agent Skills format advises under ${MAX_SKILL_LINES}: move detail into references/.` });
  const banks = new Map(context.memoryBanks.map((b) => [b.toLowerCase(), b]));
  for (const r of meta.reads) if (!banks.has(r.toLowerCase())) out.push({ code: "reads", message: `metadata.reads names "${short(r, 80)}", but no memory bank has that name.` });
  // An agent's skills (SKT28): each should be a published skill. It may be published after the agent, so this only warns.
  if (skill.path === AGENT_FILE) {
    for (const s of meta.skills) {
      const found = context.published.find((p) => p.name === s);
      if (!found) out.push({ code: "skills", message: `metadata.skills names "${short(s, 80)}", but no skill of that name is published. The agent can't use it until one is.` });
      else if (found.kind === "agent") out.push({ code: "skills", message: `metadata.skills names "${short(s, 80)}", which is an agent, not a skill.` });
    }
  }
  const tests = files.find((f) => f.path === TESTS_FILE);
  if (!tests) out.push({ code: "tests", message: `There's no ${TESTS_FILE}. Add at least ${MIN_TESTS} example requests, each under a "## " heading, with what the skill should do.` });
  else {
    const examples = tests.content.split("\n").filter((l) => l.startsWith("## ")).length;
    if (examples < MIN_TESTS) out.push({ code: "tests", message: `${TESTS_FILE} has ${examples} example request${examples === 1 ? "" : "s"}. Add at least ${MIN_TESTS}, each under a "## " heading.` });
  }
  for (const o of overlapping(meta.useWhen, context.published.filter((p) => p.name !== name))) {
    out.push({ code: "overlap", message: `Its "use when" is close to ${o.name}'s: "${short(o.line)}". An AI may not know which to use. Make them clearly different, or merge them.` });
  }
  for (const f of files) {
    const body = f.path === SKILL_FILE || f.path === AGENT_FILE ? (readFrontmatter(f.content)?.body ?? f.content) : f.content;
    const links = outsideLinks(body);
    if (links.length) out.push({ code: "links", message: `${f.path} links to ${links.length === 1 ? "an outside address" : `${links.length} outside addresses`} (${short(links[0]!, 80)}). A skill that sends an agent to the web deserves a look.` });
    const lower = body.toLowerCase().replace(/[‘’]/g, "'");
    const said = OVERRIDE_PHRASES.filter((p) => lower.includes(p));
    if (said.length) out.push({ code: "override", message: `${f.path} says "${said.slice(0, 3).join('", "')}". Check it doesn't ask an agent to go around the person or 10x Wiki's rules.` });
  }
  return out;
}
