/**
 * A skill's format and its checks (docs/SKILLS-BANK.md 6.2, D131).
 *
 * The Agent Skills format: SKILL.md opens with frontmatter holding only
 * name, description, license, compatibility and metadata (its reference
 * validator refuses any other key). Our fields go under metadata as one-line
 * strings: use_when, dont_use_when and owner are required, reads is
 * optional. status and version are never in the file: the server keeps them
 * (CATALOG.md), so what an admin approves is byte for byte what agents get.
 *
 * These are the errors, which refuse a draft. The warnings (overlap, reads,
 * tests.md, links, rule-override wording) come in SK3 and never refuse.
 *
 * The frontmatter is read strictly, line by line, so anything a YAML parser
 * would read differently from us is refused with a reason, not guessed at.
 * Every scan is linear (security review ST1, ST2).
 */
import { readFrontmatter } from "./frontmatter";
import { encodingProblem, hiddenText, MAX_FRONTMATTER_LINE, remoteImages, utf8Length } from "./pages";
import { AGENT_FILE, MAX_COMPATIBILITY, MAX_DESCRIPTION, MAX_SKILL_BYTES, MAX_SKILL_FILE_BYTES, MAX_SKILL_FILES, MAX_SKILL_MD_BYTES, nameProblem, SKILL_FILE, skillFileProblem } from "./skills-layout";
import { W } from "./marks";

/** A file of a skill; its path is relative to the skill's folder. */
export interface SkillFile {
  readonly path: string;
  readonly content: string;
}

/** What core reads from a valid SKILL.md. */
export interface SkillMeta {
  readonly name: string;
  readonly description: string;
  readonly useWhen: string;
  readonly dontUseWhen: string;
  readonly owner: string;
  /** Memory bank names, as written (comma-separated in the file). */
  readonly reads: readonly string[];
  /** An agent's skills (metadata.skills, comma-separated): the skills it uses (SK6). */
  readonly skills: readonly string[];
}

/** The keys the Agent Skills format allows at the top, less allowed-tools (D-S3). */
export const TOP_KEYS: readonly string[] = ["name", "description", "license", "compatibility", "metadata"];
export const REQUIRED_METADATA: readonly string[] = ["use_when", "dont_use_when", "owner"];

const EMAIL = /^[^\s@]+@[^\s@]+$/;
const KEY_LINE = /^([A-Za-z_][\w-]*):(.*)$/;
const NOT_TEXT = /^(?:~|null|y|yes|n|no|true|false|on|off)$/i;
const short = (line: string) => (line.length > 60 ? `${line.slice(0, 60)}…` : line).trim();

/**
 * Why a value after "key:" isn't one line of text that YAML and we read the
 * same way, or null. Quoted strings must close at the end of the line; a
 * plain one may not start with a YAML indicator or hold ": " or " #".
 */
function scalarProblem(rest: string): string | null {
  if (rest.trim() === "") return "is empty.";
  if (!rest.startsWith(" ")) return 'needs a space after the colon ("key: value").';
  const v = rest.trim();
  if (v.startsWith('"')) {
    for (let i = 1; i < v.length; i++) {
      if (v[i] === "\\") i++;
      else if (v[i] === '"') {
        if (i !== v.length - 1) return "has text after its closing quote.";
        try {
          JSON.parse(v);
          return null;
        } catch {
          return 'isn\'t a valid quoted string. Write it as "text", with \\" for a quote inside.';
        }
      }
    }
    return "has no closing quote.";
  }
  if (v.startsWith("'")) {
    for (let i = 1; i < v.length; i++) {
      if (v[i] === "'") {
        if (v[i + 1] === "'") i++;
        else return i === v.length - 1 ? null : "has text after its closing quote.";
      }
    }
    return "has no closing quote.";
  }
  if (/^[-?:,[\]{}#&*!|>%@`]/.test(v)) return `must be in quotes ("…"): it starts with "${v[0]}". It must be one line of text.`;
  // YAML reads these as a number, a date, true or false, or nothing, not text (YAML 1.1, as Python's reader does).
  if (/^[+.\d]/.test(v) || NOT_TEXT.test(v)) return `must be in quotes ("${v.slice(0, 20)}"), or YAML reads it as a number, a date, true or false, not text.`;
  if (v.includes(": ") || v.includes(" #") || v.endsWith(":")) return 'must be in quotes ("…"), because it holds ": " or " #".';
  return null;
}

/** Problems with SKILL.md's (or AGENT.md's) frontmatter, as sentences. */
function frontmatterProblems(folder: string, content: string, file: string): string[] {
  const what = file === AGENT_FILE ? "agent" : "skill";
  const text = content.startsWith("﻿") ? content.slice(1) : content;
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return [`${file} must start with its frontmatter: a line ---, then name, description and metadata, then ---.`];
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (end < 0) return [`${file}'s frontmatter has no closing --- line.`];
  const problems: string[] = [];
  const at = (p: string) => problems.push(`${file}: ${p}`);
  const seen = new Set<string>();
  const metadata = new Set<string>();
  let i = 1;
  const skipIndented = () => {
    let skipped = false;
    while (i < end && /^\s+\S/.test(lines[i]!)) {
      i++;
      skipped = true;
    }
    return skipped;
  };
  while (i < end) {
    const line = lines[i]!;
    i++;
    if (line.trim() === "") continue;
    if (line.length > MAX_FRONTMATTER_LINE) {
      at(`a frontmatter line is over ${MAX_FRONTMATTER_LINE} characters.`);
      continue;
    }
    if (/^\s/.test(line)) {
      at(`the line "${short(line)}" is indented, but belongs to no key.`);
      continue;
    }
    const m = KEY_LINE.exec(line);
    if (!m) {
      at(`10x Wiki can't read the frontmatter line "${short(line)}". Each line is key: value.`);
      continue;
    }
    const [, key, rest] = m as unknown as [string, string, string];
    if (seen.has(key)) at(`"${key}" appears twice.`);
    seen.add(key);
    if (key === "allowed-tools") {
      at("allowed-tools isn't allowed. It pre-approves tools in some apps, and skills here are instructions only.");
      skipIndented();
      continue;
    }
    if (!TOP_KEYS.includes(key)) {
      at(`"${key}" can't be at the top of the frontmatter: the Agent Skills format allows only name, description, license, compatibility and metadata. Put it under metadata.`);
      skipIndented();
      continue;
    }
    if (key === "metadata") {
      if (rest.trim() !== "") at('metadata must be a block: "metadata:" on its own line, then one indented key: "value" line each.');
      let indent: string | null = null;
      while (i < end && (lines[i]!.trim() === "" || /^\s/.test(lines[i]!))) {
        const l = lines[i]!;
        i++;
        if (l.trim() === "") continue;
        if (l.length > MAX_FRONTMATTER_LINE) {
          at(`a frontmatter line is over ${MAX_FRONTMATTER_LINE} characters.`);
          continue;
        }
        const ind = /^[ \t]*/.exec(l)![0];
        if (ind.includes("\t")) {
          at("indent metadata with spaces, not tabs.");
          continue;
        }
        indent ??= ind;
        if (ind !== indent) {
          at(`each metadata value must be one line of text, not nested ("${short(l)}").`);
          continue;
        }
        const mm = KEY_LINE.exec(l.slice(ind.length));
        if (!mm) {
          at(`10x Wiki can't read the metadata line "${short(l)}". Write key: "value".`);
          continue;
        }
        if (metadata.has(mm[1]!)) at(`metadata.${mm[1]} appears twice.`);
        metadata.add(mm[1]!);
        const bad = scalarProblem(mm[2]!);
        if (bad) at(`metadata.${mm[1]} ${bad}`);
      }
      continue;
    }
    const bad = scalarProblem(rest);
    if (bad) at(`${key} ${bad}`);
    if (skipIndented()) at(`${key} must be one line of text, with nothing indented under it.`);
  }
  if (!seen.has("name")) at(`name is missing. Give the ${what}'s name, the same as its folder.`);
  if (!seen.has("description")) at(`description is missing. Say what the ${what} does and when to use it.`);
  for (const k of REQUIRED_METADATA) {
    if (!metadata.has(k)) at(`metadata.${k} is missing. ${k === "use_when" ? `Say when to use the ${what}.` : k === "dont_use_when" ? "Say when not to use it." : "Give the email of the person who looks after it."}`);
  }
  if (problems.length) return problems;

  // The values, now that every line reads the same to YAML and to us.
  const data = readFrontmatter(content)!.data;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const name = str(data.name);
  const named = nameProblem(name);
  if (named) at(`name: ${named}`);
  else if (name !== folder) at(`name is "${name}", but the ${what} is called "${folder}". They must be the same (the Agent Skills format).`);
  const description = str(data.description);
  if (!description.trim()) at("description is empty.");
  if (description.length > MAX_DESCRIPTION) at(`description is over ${MAX_DESCRIPTION} characters.`);
  if (seen.has("compatibility") && str(data.compatibility).length > MAX_COMPATIBILITY) at(`compatibility is over ${MAX_COMPATIBILITY} characters.`);
  const meta = (data.metadata ?? {}) as Record<string, unknown>;
  for (const k of REQUIRED_METADATA) if (!str(meta[k]).trim()) at(`metadata.${k} is empty.`);
  const owner = str(meta.owner).trim();
  if (owner && !EMAIL.test(owner)) at(`metadata.owner must be an email address ("${short(owner)}").`);
  // An agent's skills: names, comma-separated. That each exists is a warning (SKT28): it may be published later.
  for (const s of str(meta.skills).split(",").map((x) => x.trim()).filter(Boolean)) {
    const bad = nameProblem(s);
    if (bad) at(`metadata.skills: ${bad}`);
  }
  return problems;
}

/**
 * Every error in a skill's files, as sentences (6.2). Empty when the skill
 * can be saved as a draft. The owner's membership is checked by the caller,
 * which can ask Permissions.
 */
export function skillProblems(name: string, files: readonly SkillFile[]): string[] {
  const problems: string[] = [];
  const named = nameProblem(name);
  if (named) problems.push(named);
  if (files.length > MAX_SKILL_FILES) problems.push(`A skill holds at most ${MAX_SKILL_FILES} files.`);
  const paths = files.map((f) => f.path);
  const twice = paths.filter((p, i) => paths.indexOf(p) !== i);
  if (twice.length) problems.push(`Each file may appear once: ${[...new Set(twice)].join(", ")}.`);
  let total = 0;
  for (const f of files) {
    const bad = skillFileProblem(f.path);
    if (bad) {
      problems.push(`${f.path}: ${bad}`);
      continue;
    }
    const encoding = encodingProblem(f.content);
    if (encoding) {
      problems.push(`${f.path}: ${encoding}`);
      continue;
    }
    const size = utf8Length(f.content);
    total += size;
    const main = f.path === SKILL_FILE || f.path === AGENT_FILE;
    const cap = main ? MAX_SKILL_MD_BYTES : MAX_SKILL_FILE_BYTES;
    if (size > cap) problems.push(`${f.path}: too large (${Math.ceil(size / 1024)} KB; at most ${cap / 1024} KB).`);
    const hidden = hiddenText(f.content);
    if (hidden) problems.push(`${f.path}: ${hidden}`);
    const body = main ? (readFrontmatter(f.content)?.body ?? f.content) : f.content;
    const images = remoteImages(body);
    if (images.length) problems.push(`${f.path}: images must be files in this ${W.one}, not web addresses (${short(images[0]!)}).`);
  }
  if (total > MAX_SKILL_BYTES) problems.push(`The skill is too large in total (${Math.ceil(total / 1024)} KB; at most ${MAX_SKILL_BYTES / 1024} KB).`);
  const skill = files.find((f) => f.path === SKILL_FILE);
  const agent = files.find((f) => f.path === AGENT_FILE);
  const main = skill ?? agent;
  if (skill && agent) problems.push(`It holds ${SKILL_FILE} or ${AGENT_FILE}, not both: a skill has ${SKILL_FILE}, an agent ${AGENT_FILE}.`);
  else if (!main) problems.push(`A skill needs its ${SKILL_FILE} (an agent its ${AGENT_FILE}).`);
  else if (!named && !encodingProblem(main.content)) problems.push(...frontmatterProblems(name, main.content, main.path));
  return problems;
}

/** What core reads from a SKILL.md that passed skillProblems. Null if it can't be read. */
export function readSkillMeta(content: string): SkillMeta | null {
  const data = readFrontmatter(content)?.data;
  if (!data) return null;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const meta = (typeof data.metadata === "object" && !Array.isArray(data.metadata) ? data.metadata : {}) as Record<string, unknown>;
  const name = str(data.name);
  if (!name) return null;
  return {
    name,
    description: str(data.description),
    useWhen: str(meta.use_when),
    dontUseWhen: str(meta.dont_use_when),
    owner: str(meta.owner).toLowerCase(),
    reads: str(meta.reads)
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean),
    skills: str(meta.skills)
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean),
  };
}

/**
 * A SKILL.md as the web editor's fields (6.9): the frontmatter's values,
 * the body below it, and any other key kept as it is. composeSkill writes
 * them back. A file the strict reader can't read has no fields: the editor
 * then shows the whole file in one text box.
 */
export interface SkillFields {
  readonly name: string;
  readonly description: string;
  readonly useWhen: string;
  readonly dontUseWhen: string;
  readonly owner: string;
  /** Memory bank names, comma-separated, as typed. */
  readonly reads: string;
  /** An agent's skills, comma-separated, as typed (SK6). */
  readonly skills: string;
  /** Everything after the frontmatter. */
  readonly body: string;
  /** license and compatibility, and any metadata key besides ours, kept as one-line text. */
  readonly kept: { readonly top: Readonly<Record<string, string>>; readonly metadata: Readonly<Record<string, string>> };
}

const OURS = new Set(["use_when", "dont_use_when", "owner", "reads", "skills"]);

const TOP = new Set(["name", "description", "license", "compatibility", "metadata"]);
const oneLine = (v: unknown) => typeof v === "string" && !/[\r\n\u2028\u2029]/.test(v);

/**
 * The editor's fields, or null when the frontmatter can't be shown as fields
 * without losing something: a key the fields don't show (such as
 * allowed-tools), or a value that isn't one line of text. Then the editor
 * shows the file as text (D150).
 */
export function skillFieldsOf(content: string): SkillFields | null {
  const read = readFrontmatter(content);
  if (!read) return null;
  const data = read.data as Record<string, unknown>;
  if (data.metadata !== undefined && (typeof data.metadata !== "object" || data.metadata === null || Array.isArray(data.metadata))) return null;
  const meta = (data.metadata ?? {}) as Record<string, unknown>;
  // Every line a plain "key: value" (metadata's two spaces in): a comment, a block value or a list would be lost.
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? "";
  if (head.split(/\r?\n/).some((l) => !/^(?: {2})?[A-Za-z_][\w-]*:(?: .*)?$/.test(l))) return null;
  if (Object.keys(data).some((k) => !TOP.has(k)) || Object.entries(data).some(([k, v]) => k !== "metadata" && !oneLine(v)) || Object.values(meta).some((v) => !oneLine(v))) return null;
  const text = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));
  const top: Record<string, string> = {};
  for (const k of ["license", "compatibility"]) if (data[k] !== undefined) top[k] = text(data[k]);
  const metadata: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) if (!OURS.has(k)) metadata[k] = text(v);
  return {
    name: text(data.name),
    description: text(data.description),
    useWhen: text(meta.use_when),
    dontUseWhen: text(meta.dont_use_when),
    owner: text(meta.owner),
    reads: text(meta.reads),
    skills: text(meta.skills),
    body: read.body.replace(/^\r?\n/, ""),
    kept: { top, metadata },
  };
}

/** One line of text, quoted so YAML and our reader agree (a JSON string is a YAML double-quoted one). */
const quoted = (v: string) => JSON.stringify(v.replace(/[\r\n\u2028\u2029]+/g, " ").trim());

/** SKILL.md from the editor's fields: every value quoted, ours under metadata, kept keys as they were. */
export function composeSkill(f: SkillFields): string {
  const name = f.name.trim();
  const lines = ["---", `name: ${/^[a-z][a-z0-9-]*$/.test(name) ? name : quoted(name)}`, `description: ${quoted(f.description)}`];
  for (const [k, v] of Object.entries(f.kept.top)) lines.push(`${k}: ${quoted(v)}`);
  lines.push("metadata:", `  use_when: ${quoted(f.useWhen)}`, `  dont_use_when: ${quoted(f.dontUseWhen)}`, `  owner: ${quoted(f.owner)}`);
  if (f.reads.trim()) lines.push(`  reads: ${quoted(f.reads)}`);
  if (f.skills.trim()) lines.push(`  skills: ${quoted(f.skills)}`);
  for (const [k, v] of Object.entries(f.kept.metadata)) lines.push(`  ${k}: ${quoted(v)}`);
  lines.push("---", "");
  return `${lines.join("\n")}\n${f.body.replace(/\r\n/g, "\n")}`;
}
