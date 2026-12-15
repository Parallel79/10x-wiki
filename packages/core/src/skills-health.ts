/**
 * Usage counts and the skills health check (docs/SKILLS-BANK.md 6.5, 6.8;
 * SK3). Both for the skills bank's admins only.
 *
 * get_skill of a SKILL.md adds 1 to (path, day) through Search.reads: no
 * principal, nothing finer than the day, kept 90 days in the bank. A
 * failed count never fails the call. On a small install a count can say
 * what a colleague did (D128's reason), so only the bank's admins see them.
 *
 * The health check is computed when an admin asks: no scheduler (SPEC 3).
 */
import { INSTALL, type BundleId, type Principal } from "@10x-wiki/interfaces";
import { authorise } from "./authorise";
import { refusalFrom } from "./errors";
import { dayOf } from "./reads";
import { callContext } from "./session";
import { OVERLAP_THRESHOLD, overlap, words } from "./skill-warnings";
import { bankHistory, readSkillsGenerated, skillVersions } from "./skills-generated";
import { readSkillMeta } from "./skill-format";
import { draftDir, DRAFTS_DIR, mainFile, publishedDir, type SkillKind } from "./skills-layout";
import { draftsIn, requireBank, warningContext, type SkillsDeps } from "./skills";

/** Days of get_skill counts the bank keeps, and the "unused" check looks back over. */
export const SKILL_READ_DAYS = 90;
/** A draft nobody has changed for this long is flagged. */
export const STALE_DRAFT_DAYS = 30;

const DAY = 24 * 3600 * 1000;
const now = (deps: SkillsDeps) => (deps.now ?? (() => new Date()))();
const since = (d: Date, days: number) => dayOf(new Date(d.getTime() - (days - 1) * DAY));

/** Counts one get_skill of a skill's SKILL.md (or get_agent of an agent's AGENT.md). Never throws. */
export async function countSkillRead(deps: SkillsDeps, bank: BundleId, name: string, kind: SkillKind = "skill"): Promise<void> {
  const reads = deps.search.reads;
  if (!reads) return;
  const at = now(deps);
  try {
    await reads.countRead(bank, `${publishedDir(name)}${mainFile(kind)}`, dayOf(at), since(at, SKILL_READ_DAYS));
  } catch {
    // A count helps an admin retire what nobody uses; losing one never matters more than the skill.
  }
}

export interface SkillUsage {
  /** False when this install's search keeps no counts (native search): nothing to show. */
  readonly kept: boolean;
  readonly skills: readonly { readonly name: string; readonly last30: number; readonly last90: number }[];
}

async function adminOf(deps: SkillsDeps, principal: Principal) {
  const bank = await requireBank(deps, await callContext(deps, principal));
  const { ctx } = await authorise(deps, principal, null, bank, "publishSkills");
  return { ctx, bank };
}

async function countsSince(deps: SkillsDeps, bank: BundleId, day: string): Promise<Map<string, number> | null> {
  const counts = deps.search.reads?.counts;
  if (!counts) return null;
  const rows = await counts.call(deps.search.reads, bank, day).catch(() => null);
  if (!rows) return null;
  return new Map(rows.map((r) => [r.path, r.count]));
}

/** get_skill counts per published skill for the last 30 and 90 days: the bank's admins only (6.8). */
export async function skillUsage(deps: SkillsDeps, principal: Principal): Promise<SkillUsage> {
  const { ctx, bank } = await adminOf(deps, principal);
  const at = now(deps);
  const [g, c30, c90] = await Promise.all([readSkillsGenerated(deps.storage, ctx, bank).catch(refusalFrom), countsSince(deps, bank, since(at, 30)), countsSince(deps, bank, since(at, SKILL_READ_DAYS))]);
  if (!c30 || !c90) return { kept: false, skills: [] };
  const path = (r: { name: string; kind: SkillKind }) => `${publishedDir(r.name)}${mainFile(r.kind)}`;
  return { kept: true, skills: g.rows.map((r) => ({ name: r.name, last30: c30.get(path(r)) ?? 0, last90: c90.get(path(r)) ?? 0 })) };
}

export type SkillsHealthCode = "unused" | "reads" | "skills" | "owner" | "stale_draft" | "overlap";

export interface SkillsHealthFinding {
  readonly code: SkillsHealthCode;
  readonly skill: string;
  readonly message: string;
}

export interface SkillsHealthReport {
  readonly findings: readonly SkillsHealthFinding[];
  /** False when no counts are kept, so "unused" couldn't be checked. */
  readonly countsKept: boolean;
}

/**
 * The skills health check (6.5): published skills nobody fetched in 90 days,
 * `reads` naming a memory bank that's gone, owners who left, drafts untouched
 * for 30 days, and published pairs that overlap.
 */
export async function skillsHealth(deps: SkillsDeps, principal: Principal): Promise<SkillsHealthReport> {
  const { ctx, bank } = await adminOf(deps, principal);
  const at = now(deps);
  try {
    const [g, history, members, counts, drafts] = await Promise.all([
      readSkillsGenerated(deps.storage, ctx, bank),
      bankHistory(deps.storage, ctx, bank),
      deps.permissions.listMembers(ctx, INSTALL),
      countsSince(deps, bank, since(at, SKILL_READ_DAYS)),
      deps.storage.list(ctx, bank, DRAFTS_DIR),
    ]);
    const context = await warningContext(deps, ctx, bank, g.rows);
    const banks = new Set(context.memoryBanks.map((b) => b.toLowerCase()));
    const emails = new Set(members.map((m) => m.email));
    const findings: SkillsHealthFinding[] = [];
    const oldEnough = at.getTime() - SKILL_READ_DAYS * DAY;
    for (const r of g.rows) {
      const first = skillVersions(history, r.name).find((v) => v.kind === "publish");
      const main = `${publishedDir(r.name)}${mainFile(r.kind)}`;
      if (counts && first && Date.parse(first.at) <= oldEnough && !counts.get(main)) {
        findings.push({ code: "unused", skill: r.name, message: `No AI app has fetched ${r.name} in ${SKILL_READ_DAYS} days. Retire it if nobody needs it.` });
      }
      const page = await deps.storage.read(ctx, bank, main);
      const meta = page ? readSkillMeta(page.content) : null;
      for (const name of meta?.reads ?? []) if (!banks.has(name.toLowerCase())) findings.push({ code: "reads", skill: r.name, message: `${r.name} reads the memory bank "${name}", which doesn't exist now.` });
      if (r.kind === "agent") {
        for (const name of meta?.skills ?? []) if (!g.rows.some((x) => x.name === name && x.kind === "skill")) findings.push({ code: "skills", skill: r.name, message: `The agent ${r.name} uses the skill ${name}, which isn't published now.` });
      }
      if (!emails.has(r.owner)) findings.push({ code: "owner", skill: r.name, message: `${r.name}'s owner, ${r.owner}, isn't a member of this 10x Wiki now. Give it a new owner.` });
    }
    const touched = new Map<string, number>();
    for (const c of history) for (const p of c.paths) if (p.startsWith(DRAFTS_DIR)) {
      const name = p.slice(DRAFTS_DIR.length).split("/")[0]!;
      touched.set(name, Math.max(touched.get(name) ?? 0, Date.parse(c.meta.time)));
    }
    for (const name of draftsIn(drafts).keys()) {
      const last = touched.get(name);
      if (last !== undefined && at.getTime() - last >= STALE_DRAFT_DAYS * DAY) {
        findings.push({ code: "stale_draft", skill: name, message: `The draft of ${name} hasn't changed for ${Math.floor((at.getTime() - last) / DAY)} days. Finish it or discard it (${draftDir(name)}).` });
      }
    }
    const sets = g.rows.map((r) => ({ name: r.name, use: words(r.useWhen), description: words(r.description) }));
    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        const a = sets[i]!;
        const b = sets[j]!;
        const score = Math.max(overlap(a.use, b.use), overlap(a.use, b.description), overlap(b.use, a.description));
        if (score >= OVERLAP_THRESHOLD) findings.push({ code: "overlap", skill: a.name, message: `${a.name} and ${b.name} are for nearly the same requests. An AI may not know which to use: make them clearly different, or merge them.` });
      }
    }
    return { findings, countsKept: counts !== null };
  } catch (error) {
    refusalFrom(error);
  }
}
