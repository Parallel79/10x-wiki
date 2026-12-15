/**
 * The skills bank's layout (docs/SKILLS-BANK.md 6.1, D132).
 *
 *   skills/<name>/SKILL.md              published: exactly the bytes approved
 *   skills/<name>/references/<file>.md  optional, one level deep
 *   skills/<name>/tests.md              example requests and expected behaviour
 *   skills/<name>/AGENT.md              in place of SKILL.md: an agent definition (SK6, D151)
 *   drafts/skills/<name>/…              the open draft of one skill, same shape
 *   drafts/skills/<name>/REVIEW.md      written by core: the last "send back" comment
 *   RESOLVER.md, CATALOG.md, log.md     generated after every change
 *
 * Only the skills functions in core use these paths. pathProblem and
 * readPathProblem (pages.ts) still allow only memory/ and raw/, so no generic
 * tool reaches them (D135).
 */
import { shapeProblem } from "./pages";

export const SKILLS_DIR = "skills/";
export const DRAFTS_DIR = "drafts/skills/";
export const RESOLVER = "RESOLVER.md";
export const CATALOG = "CATALOG.md";
export const SKILLS_LOG = "log.md";
export const SKILLS_GENERATED: readonly string[] = [RESOLVER, CATALOG, SKILLS_LOG];

export const SKILL_FILE = "SKILL.md";
/** An agent's file, in place of SKILL.md (SK6, D151): skills and agents share the bank's names and its machinery. */
export const AGENT_FILE = "AGENT.md";
export type SkillKind = "skill" | "agent";
export const mainFile = (kind: SkillKind) => (kind === "agent" ? AGENT_FILE : SKILL_FILE);
/** Which kind a set of files is, from its main file: SKILL.md, else AGENT.md; null with neither. */
export function kindOf(paths: readonly string[]): SkillKind | null {
  return paths.includes(SKILL_FILE) ? "skill" : paths.includes(AGENT_FILE) ? "agent" : null;
}
export const TESTS_FILE = "tests.md";
export const REFERENCES_DIR = "references/";
/** In a draft only, written by core when an admin sends it back (SK2). Never sent by a caller. */
export const REVIEW_FILE = "REVIEW.md";

/** Section 6.2's limits (D132's defaults). */
export const MAX_SKILL_MD_BYTES = 32 * 1024;
export const MAX_SKILL_FILE_BYTES = 64 * 1024;
export const MAX_SKILL_BYTES = 256 * 1024;
export const MAX_SKILL_FILES = 20;
/** The Agent Skills format's own limits. */
export const MAX_NAME = 64;
export const MAX_DESCRIPTION = 1024;
export const MAX_COMPATIBILITY = 500;

/** Lowercase letters, digits and single hyphens, not at either end (the Agent Skills format). */
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Why a skill name isn't one the Agent Skills format allows, or null. */
export function nameProblem(name: string): string | null {
  if (name.length === 0 || name.length > MAX_NAME) return `A skill's name is 1 to ${MAX_NAME} characters.`;
  if (!NAME.test(name)) return `"${name.slice(0, MAX_NAME)}" isn't a skill name: use lowercase letters, digits and single hyphens, not at the start or end (for example weekly-pipeline-review).`;
  return null;
}

export const draftDir = (name: string) => `${DRAFTS_DIR}${name}/`;
export const publishedDir = (name: string) => `${SKILLS_DIR}${name}/`;

/** The skill a path in dir belongs to ("skills/" or "drafts/skills/"), or null. */
export function skillOf(path: string, dir: string): string | null {
  if (!path.startsWith(dir)) return null;
  const name = path.slice(dir.length).split("/")[0]!;
  return name && path.length > dir.length + name.length ? name : null;
}

/**
 * Why a file can't be part of a skill, or null. Paths are relative to the
 * skill's folder: SKILL.md, tests.md, or references/<file>.md. Markdown only
 * (D-S3: no scripts), and one level deep, as the format advises.
 */
export function skillFileProblem(rel: string): string | null {
  const shape = shapeProblem(rel);
  if (shape) return shape;
  if (rel === SKILL_FILE || rel === AGENT_FILE || rel === TESTS_FILE) return null;
  if (rel === REVIEW_FILE) return `${REVIEW_FILE} is written by 10x Wiki when an admin sends a draft back. Don't send it.`;
  if (!rel.endsWith(".md")) return "Skills hold Markdown files only (.md): no scripts or other files.";
  if (rel.startsWith(REFERENCES_DIR) && rel.split("/").length === 2) return null;
  return `A skill holds ${SKILL_FILE} (an agent ${AGENT_FILE}), ${TESTS_FILE} and files in ${REFERENCES_DIR} (one level deep, such as references/pricing.md).`;
}
