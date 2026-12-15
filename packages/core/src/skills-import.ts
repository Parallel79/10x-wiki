/**
 * Importing a skill pack (docs/SKILLS-BANK.md D-S12, D137; stage SK7, D152).
 *
 * A pack is a zip of skill folders: each folder holds a SKILL.md (or an
 * agent's AGENT.md), with tests.md and references/ beside it, as the Agent
 * Skills format lays them out. The folders may sit at any depth, so a zip of
 * a whole pack repository works.
 *
 * Every skill arrives as a draft, all in one change, and nothing is
 * published: an admin of the bank reviews each as usual. A contributor or
 * admin of the bank imports, as they draft (D134). What the format refuses
 * is listed, never fixed silently:
 *   - a file a skill can't hold (a script, a folder other than references/)
 *     is left out, and listed;
 *   - a skill with errors, a name that's twice in the zip, or a name with a
 *     draft already open, isn't imported, and is listed with its reasons.
 * One change on purpose: the only edit core makes to a file is the owner,
 * when the person asks for it, because a pack's owner is rarely a member.
 */
import { INSTALL, normaliseEmail, type ChangeId, type PageEdit, type Principal } from "@10x-wiki/interfaces";
import { authorise } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import type { RestoreArchive } from "./export";
import { withoutHidden } from "./pages";
import { callContext } from "./session";
import { readSkillMeta, skillProblems, type SkillFile } from "./skill-format";
import { skillWarnings, type SkillWarning } from "./skill-warnings";
import { readSkillsGenerated } from "./skills-generated";
import { AGENT_FILE, draftDir, DRAFTS_DIR, kindOf, mainFile, nameProblem, SKILL_FILE, skillFileProblem, type SkillKind } from "./skills-layout";
import { draftsIn, requireBank, warningContext, writeSkillsChange, type SkillsDeps } from "./skills";
import type { Acting } from "./wiki";

/** Most skills one import takes, and most files it looks at. */
export const MAX_PACK_SKILLS = 100;
export const MAX_PACK_FILES = 2000;

export interface ImportInput {
  /** Shown in the change's summary, such as the zip's name. */
  readonly packName: string;
  /** A member's email, for each skill whose metadata.owner isn't a member. Null: such a skill isn't imported. */
  readonly ownerForUnknown?: string | null;
}

export interface ImportedSkill {
  readonly name: string;
  readonly kind: SkillKind;
  /** A skill of that name is published: this draft changes it. */
  readonly published: boolean;
  /** Its owner was set to ownerForUnknown. */
  readonly ownerSet: boolean;
  readonly warnings: readonly SkillWarning[];
}

export interface ImportResult {
  /** Null when nothing was imported. */
  readonly changeId: ChangeId | null;
  readonly imported: readonly ImportedSkill[];
  /** Skills left out, with each reason. */
  readonly refused: readonly { readonly name: string; readonly folder: string; readonly reasons: readonly string[] }[];
  /** Files left out of a skill that was imported or not, with why. */
  readonly skippedFiles: readonly { readonly path: string; readonly reason: string }[];
}

const MAIN = new Set([SKILL_FILE, AGENT_FILE]);
const ignored = (path: string) => path.split("/").some((s) => s.startsWith(".") || s === "__MACOSX");

/** A pack's skills: each main file's folder, with every file under it that no deeper skill folder holds. */
export function packFolders(paths: readonly string[]): Map<string, string[]> {
  const folders = new Set<string>();
  for (const p of paths) {
    if (ignored(p)) continue;
    const parts = p.split("/");
    if (parts.length >= 2 && MAIN.has(parts[parts.length - 1]!)) folders.add(parts.slice(0, -1).join("/"));
  }
  const out = new Map<string, string[]>([...folders].map((f) => [f, []]));
  for (const p of paths) {
    if (ignored(p)) continue;
    let best: string | null = null;
    for (const f of folders) if (p.startsWith(`${f}/`) && (best === null || f.length > best.length)) best = f;
    if (best !== null) out.get(best)!.push(p);
  }
  return out;
}

/** The main file with its metadata.owner set, the line rewritten in place. Null if there's no owner line to set. */
export function withOwner(content: string, owner: string): string | null {
  const lines = content.split("\n");
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (lines[0]?.trim() !== "---" || end < 0) return null;
  let metadata = false;
  for (let i = 1; i < end; i++) {
    const l = lines[i]!;
    if (/^\S/.test(l)) metadata = l.startsWith("metadata:");
    else if (metadata && /^\s+owner:/.test(l)) {
      lines[i] = `${/^\s+/.exec(l)![0]}owner: ${JSON.stringify(owner)}${l.endsWith("\r") ? "\r" : ""}`;
      return lines.join("\n");
    }
  }
  return null;
}

export async function importPack(deps: SkillsDeps, principal: Principal, archive: RestoreArchive, input: ImportInput, acting: Acting): Promise<ImportResult> {
  const ctx0 = await callContext(deps, principal);
  const bank = await requireBank(deps, ctx0);
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, bank, "draftSkills");
  const packName = withoutHidden(input.packName).replace(/\s+/g, " ").trim().slice(0, 120) || "a skill pack";
  if (archive.files.length > MAX_PACK_FILES) throw new Refused("bad_format", `This zip holds ${archive.files.length} files. A pack takes at most ${MAX_PACK_FILES}: import it in parts.`);
  const folders = packFolders(archive.files.map((f) => f.path));
  if (!folders.size) throw new Refused("bad_format", `This zip holds no skill: each skill is a folder with a ${SKILL_FILE} (or an agent's ${AGENT_FILE}) in it.`);
  if (folders.size > MAX_PACK_SKILLS) throw new Refused("bad_format", `This zip holds ${folders.size} skills. A pack takes at most ${MAX_PACK_SKILLS}: import it in parts.`);

  const members = new Set((await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).map((m) => m.email));
  const given = input.ownerForUnknown?.trim() ?? "";
  const owner = given ? normaliseEmail(given) : null;
  if (given && !owner) throw new Refused("bad_format", "Give the owner as an email address, or leave it empty.");
  if (owner && !members.has(owner)) throw new Refused("bad_format", `${owner} isn't a member of this 10x Wiki. Give a member's email as the owner.`);
  const sizes = new Map(archive.files.map((f) => [f.path, f.size]));

  const refused: { name: string; folder: string; reasons: string[] }[] = [];
  const skippedFiles: { path: string; reason: string }[] = [];
  const ready: { name: string; folder: string; files: SkillFile[]; ownerSet: boolean }[] = [];
  const names = new Set<string>();
  for (const [folder, paths] of [...folders].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const name = folder.split("/").pop()!;
    const reasons: string[] = [];
    const named = nameProblem(name);
    if (named) reasons.push(named);
    if (names.has(name)) reasons.push(`Another folder in this zip is also called ${name}.`);
    names.add(name);
    const files: SkillFile[] = [];
    for (const path of paths.sort()) {
      const rel = path.slice(folder.length + 1);
      const bad = skillFileProblem(rel);
      if (bad) {
        skippedFiles.push({ path, reason: bad });
        continue;
      }
      if ((sizes.get(path) ?? 0) > 1024 * 1024) {
        skippedFiles.push({ path, reason: "Too large to be a skill's file." });
        continue;
      }
      try {
        files.push({ path: rel, content: await archive.text(path) });
      } catch (error) {
        skippedFiles.push({ path, reason: error instanceof Error && error.message ? error.message : "It can't be read as text." });
      }
    }
    let ownerSet = false;
    if (!reasons.length) {
      const main = mainFile(kindOf(files.map((f) => f.path)) ?? "skill");
      const at = files.findIndex((f) => f.path === main);
      const meta = at >= 0 ? readSkillMeta(files[at]!.content) : null;
      if (meta && meta.owner && !members.has(meta.owner) && owner) {
        const set = withOwner(files[at]!.content, owner);
        if (set !== null) {
          files[at] = { path: main, content: set };
          ownerSet = true;
        }
      }
      reasons.push(...skillProblems(name, files));
      const now = at >= 0 ? readSkillMeta(files[at]!.content) : null;
      if (!reasons.length && now && !members.has(now.owner)) reasons.push(`${main}: metadata.owner (${now.owner}) isn't a member of this 10x Wiki. Give an owner for such skills, or change it in the pack.`);
    }
    if (reasons.length) refused.push({ name, folder, reasons });
    else ready.push({ name, folder, files, ownerSet });
  }

  return deps.coordination
    .withBundleLock(bank, async () => {
      const open = new Set(draftsIn(await deps.storage.list(ctx, bank, DRAFTS_DIR)).keys());
      const g = await readSkillsGenerated(deps.storage, ctx, bank);
      const context = await warningContext(deps, ctx, bank, g.rows);
      const published = new Set(g.rows.map((r) => r.name));
      const imported: ImportedSkill[] = [];
      const edits: PageEdit[] = [];
      for (const r of ready) {
        if (open.has(r.name)) {
          refused.push({ name: r.name, folder: r.folder, reasons: [`A draft of ${r.name} is already open. Finish or discard it, then import again.`] });
          continue;
        }
        for (const f of r.files) edits.push({ path: `${draftDir(r.name)}${f.path}`, content: f.content, baseRevision: null });
        imported.push({ name: r.name, kind: kindOf(r.files.map((f) => f.path)) ?? "skill", published: published.has(r.name), ownerSet: r.ownerSet, warnings: skillWarnings(r.name, r.files, context) });
      }
      if (!edits.length) return { changeId: null, imported, refused, skippedFiles };
      const summary = `import: ${packName} (${imported.length} draft${imported.length === 1 ? "" : "s"})`;
      const applied = await writeSkillsChange(deps, ctx, bank, edits, { kind: "draft", summary, acting, detail: `${imported.length} draft${imported.length === 1 ? "" : "s"} imported from ${packName}` });
      return { changeId: applied.changeId, imported, refused, skippedFiles };
    })
    .catch(refusalFrom);
}
