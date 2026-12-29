/**
 * Publishing in the skills bank (docs/SKILLS-BANK.md 6.3, 6.4; D132, D133):
 * approve, send back, roll back, retire and bring back. Admins of the bank
 * only, and in the web app only. That is enforced here, not just by leaving out the MCP
 * tools: a caller with a connection's reach (every AI app and device), an
 * agent acting for someone, or any trigger but "web" is refused (SKT10).
 *
 * Each one is one change through the bank's lock, with the generated files
 * in it. Publish, rollback and retire are written to the install's audit log
 * first (D50): skills steer every agent, so install admins see them even
 * without a role in the bank.
 */
import { INSTALL, type BundleId, type CallContext, type ChangeId, type ChangeRecord, type PageEdit, type Principal, type Revision } from "@10x-wiki/interfaces";
import { authorise } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import { audited } from "./members";
import { hiddenText, withoutHidden } from "./pages";
import { callContext } from "./session";
import { readSkillMeta, skillProblems, type SkillFile } from "./skill-format";
import { bankHistory, lastVersion, readSkillsGenerated, rowFor, skillsGeneratedEdits, skillVersions, type CatalogRow, type SkillVersion } from "./skills-generated";
import { draftDir, kindOf, mainFile, nameProblem, publishedDir, REVIEW_FILE, SKILLS_DIR, skillOf, type SkillKind } from "./skills-layout";
import { draftWriters, requireBank, warningContext, writeSkillsChange, type SkillsDeps } from "./skills";
import { skillWarnings } from "./skill-warnings";
import type { Acting } from "./wiki";

const now = (deps: SkillsDeps) => (deps.now ?? (() => new Date()))();
const day = (d: Date) => d.toISOString().slice(0, 10);

export const WEB_ONLY = "Only an admin of the skills bank can do that, in the web app. No AI app or device can publish, send back, roll back, retire or bring back a skill.";

/** The web app, as the person themselves: no connection's reach, no agent, trigger "web" (6.3). */
function requireWeb(principal: Principal, acting: Acting) {
  if (principal.reach || acting.onBehalfOf || acting.trigger !== "web") throw new Refused("read_only", WEB_ONLY);
}

async function admin(deps: SkillsDeps, principal: Principal, acting: Acting, name: string): Promise<{ ctx: CallContext; bank: BundleId }> {
  requireWeb(principal, acting);
  const bank = await requireBank(deps, await callContext(deps, principal));
  const { ctx } = await authorise(deps, principal, null, bank, "publishSkills");
  const named = nameProblem(name);
  if (named) throw new Refused("bad_format", named);
  return { ctx, bank };
}

const who = (ctx: CallContext) => ctx.principal.email.split("@")[0]!;

/** A draft's files and their revisions, REVIEW.md apart. */
async function draftFiles(deps: SkillsDeps, ctx: CallContext, bank: BundleId, name: string) {
  const dir = draftDir(name);
  const refs = await deps.storage.list(ctx, bank, dir);
  const files: (SkillFile & { revision: Revision })[] = [];
  let review: { revision: Revision } | null = null;
  for (const ref of refs) {
    const rel = ref.path.slice(dir.length);
    if (rel === REVIEW_FILE) {
      review = { revision: ref.revision };
      continue;
    }
    const page = await deps.storage.read(ctx, bank, ref.path);
    if (page) files.push({ path: rel, content: page.content, revision: page.revision });
  }
  return { refs, files, review };
}

export interface ApproveInput {
  readonly name: string;
  /** Each draft file's revision as the admin reviewed it, by its path in the skill (REVIEW.md left out). */
  readonly reviewed: Readonly<Record<string, Revision>>;
  /** The admin ticked "I've read these warnings" (SK3). */
  readonly warningsRead?: boolean;
}

export interface Published {
  readonly name: string;
  readonly version: number;
  readonly changeId: ChangeId;
  /** The admin also wrote the draft (D133): shown in the catalog and the audit log. */
  readonly selfApproved: boolean;
}

/**
 * Publishes a draft (6.3): its exact bytes into skills/<name>/, files it no
 * longer has removed, and the draft removed, in one change. Bound to what
 * the admin reviewed: any draft file changed, added or removed since is
 * refused as stale (SKT11). The checks run again; an error refuses it.
 */
export async function approve(deps: SkillsDeps, principal: Principal, input: ApproveInput, acting: Acting): Promise<Published> {
  const { ctx, bank } = await admin(deps, principal, acting, input.name);
  const name = input.name;
  return deps.coordination
    .withBundleLock(bank, async () => {
      const draft = await draftFiles(deps, ctx, bank, name);
      if (!draft.files.length) throw new Refused("not_found", `There's no open draft of ${name}.`);
      const seen = Object.entries(input.reviewed ?? {});
      if (seen.length !== draft.files.length || !draft.files.every((f) => input.reviewed[f.path] === f.revision)) {
        throw new Refused("stale", "The draft changed since you opened it. Review it again.", [draftDir(name)]);
      }
      const problems = skillProblems(name, draft.files);
      const kind = kindOf(draft.files.map((f) => f.path)) ?? "skill";
      const main = mainFile(kind);
      const meta = readSkillMeta(draft.files.find((f) => f.path === main)?.content ?? "");
      if (!problems.length && meta) {
        const members = await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom);
        if (!members.some((m) => m.email === meta.owner)) problems.push(`${main}: metadata.owner (${meta.owner}) isn't a member of this 10x Wiki now.`);
      }
      if (problems.length || !meta) throw new Refused("bad_format", `Not published. The draft has errors to fix first:\n- ${(problems.length ? problems : [`${main} can't be read.`]).join("\n- ")}`);
      const g = await readSkillsGenerated(deps.storage, ctx, bank);
      const warnings = skillWarnings(name, draft.files, await warningContext(deps, ctx, bank, g.rows));
      if (warnings.length && !input.warningsRead) throw new Refused("bad_format", `Not published. The draft has warnings: read them, tick "I've read these", and approve again.\n- ${warnings.map((w) => w.message).join("\n- ")}`);

      const dir = publishedDir(name);
      const current = new Map((await deps.storage.list(ctx, bank, dir)).map((r) => [r.path.slice(dir.length), r]));
      const edits: PageEdit[] = [];
      for (const f of draft.files) {
        const ref = current.get(f.path);
        const now = ref ? await deps.storage.read(ctx, bank, ref.path) : null;
        if (now?.content !== f.content) edits.push({ path: dir + f.path, content: f.content, baseRevision: ref?.revision ?? null });
      }
      const kept = new Set(draft.files.map((f) => f.path));
      for (const [rel, ref] of current) if (!kept.has(rel)) edits.push({ path: ref.path, delete: true, baseRevision: ref.revision });
      if (!edits.length) throw new Refused("bad_format", `The draft is the same as the published ${name}. Discard it instead.`);
      for (const ref of draft.refs) edits.push({ path: ref.path, delete: true, baseRevision: ref.revision });

      const history = await bankHistory(deps.storage, ctx, bank);
      const version = lastVersion(skillVersions(history, name)) + 1;
      const writers = draftWriters(history, name);
      const draftedBy = [...writers].map(([id, how]) => (how.has("ai") ? `${id} (through an AI app)` : id)).sort();
      const selfApproved = writers.has(principal.id);
      const time = now(deps);
      const row = rowFor(name, meta, { version, approvedBy: principal.id, approvedAt: day(time), draftedBy, note: `v${version}: published${selfApproved ? ", drafted and approved by the same person" : ""}` }, kind);
      const rows = [...g.rows.filter((r) => r.name !== name), row];
      const detail = `${name} v${version}${selfApproved ? " (drafted and approved by the same person)" : ""}`;
      const applied = await audited(deps, ctx, { action: "skill_published", subject: null, scope: bank, bundleName: g.name, personal: false, role: null, detail }, () =>
        writeSkillsChange(deps, ctx, bank, edits, { kind: "publish", summary: `publish: ${name} v${version}`, acting, detail: `${detail} published`, rows }),
      );
      return { name, version, changeId: applied.changeId, selfApproved };
    })
    .catch(refusalFrom);
}

const MAX_COMMENT = 4000;

/** Sends a draft back with a comment (6.3): REVIEW.md in the draft, with who and when. Its authors see it. */
export async function sendBack(deps: SkillsDeps, principal: Principal, input: { name: string; comment: string }, acting: Acting): Promise<{ changeId: ChangeId }> {
  const { ctx, bank } = await admin(deps, principal, acting, input.name);
  const name = input.name;
  const comment = withoutHidden(String(input.comment ?? "")).trim();
  if (!comment) throw new Refused("bad_format", "Say what to change, so the author knows.");
  if (comment.length > MAX_COMMENT) throw new Refused("bad_format", `Keep the comment under ${MAX_COMMENT} characters.`);
  const hidden = hiddenText(comment);
  if (hidden) throw new Refused("bad_format", `The comment ${hidden}`);
  return deps.coordination
    .withBundleLock(bank, async () => {
      const draft = await draftFiles(deps, ctx, bank, name);
      if (!draft.files.length) throw new Refused("not_found", `There's no open draft of ${name}.`);
      const time = now(deps);
      const content = `# Sent back\n\nBy ${principal.email} on ${day(time)}.\n\n${comment}\n`;
      const edits: PageEdit[] = [{ path: `${draftDir(name)}${REVIEW_FILE}`, content, baseRevision: draft.review?.revision ?? null }];
      const applied = await writeSkillsChange(deps, ctx, bank, edits, { kind: "review", summary: `send back: ${name}`, acting, detail: `draft of ${name} sent back` });
      return { changeId: applied.changeId };
    })
    .catch(refusalFrom);
}

/**
 * Takes a skill out of use (6.3): deletes skills/<name>/. The history keeps
 * it, and a rollback reinstates it (SKT14). Bound to the change the admin saw,
 * as rollback is (D189).
 */
export async function retire(deps: SkillsDeps, principal: Principal, input: SeenSkill, acting: Acting): Promise<{ changeId: ChangeId }> {
  const { ctx, bank } = await admin(deps, principal, acting, input.name);
  const name = input.name;
  return deps.coordination
    .withBundleLock(bank, async () => {
      const [refs, history] = await Promise.all([deps.storage.list(ctx, bank, publishedDir(name)), bankHistory(deps.storage, ctx, bank)]);
      requireSeen(input, skillVersions(history, name), "Nothing was retired. Look again before you retire it.");
      if (!refs.length) throw new Refused("not_found", `There's no published skill called ${name}.`);
      const g = await readSkillsGenerated(deps.storage, ctx, bank);
      const was = g.rows.find((r) => r.name === name);
      const detail = `${name}${was ? ` (was v${was.version})` : ""}`;
      const edits: PageEdit[] = refs.map((r) => ({ path: r.path, delete: true, baseRevision: r.revision }));
      const applied = await audited(deps, ctx, { action: "skill_retired", subject: null, scope: bank, bundleName: g.name, personal: false, role: null, detail }, () =>
        writeSkillsChange(deps, ctx, bank, edits, { kind: "retire", summary: `retire: ${name}`, acting, detail: `${detail} retired`, rows: g.rows.filter((r) => r.name !== name) }),
      );
      return { changeId: applied.changeId };
    })
    .catch(refusalFrom);
}

/** A skill as the admin saw it: its latest publish, rollback or retire then. */
export interface SeenSkill {
  readonly name: string;
  readonly change: ChangeId;
}

/**
 * Refuses as stale if the skill has had a newer publish, rollback or retire
 * than the one the admin saw (D189). Call it under the bank's lock. A name
 * that was never published is left to the caller.
 */
function requireSeen(seen: SeenSkill, versions: readonly SkillVersion[], nothingDone: string): void {
  const latest = versions[versions.length - 1];
  if (!latest || latest.change === seen.change) return;
  throw new Refused(
    "stale",
    latest.content === null ? `${seen.name} isn't published any more. Nothing was changed.` : `${seen.name} changed since you opened this page, and is now v${lastVersion(versions)}. ${nothingDone}`,
  );
}

export interface RolledBack {
  readonly name: string;
  /** The new version; null when nothing is published after it (the first publish was undone). */
  readonly version: number;
  readonly published: boolean;
  readonly note: string;
  readonly changeId: ChangeId;
}

/**
 * Undoes the skill's latest publish, rollback or retire (6.4), with undo's
 * revertChange: the skill's files go back to what they were before it, as a
 * new version. The draft folder and the generated files are skipped, and
 * the generated files are written anew in the same change. Rolling back a
 * rollback puts back what it undid; rolling back a retire reinstates. So it
 * is bound to the change the admin saw: sent twice, it would undo itself (D189).
 */
export async function rollback(deps: SkillsDeps, principal: Principal, input: SeenSkill, acting: Acting): Promise<RolledBack> {
  const { ctx, bank } = await admin(deps, principal, acting, input.name);
  const name = input.name;
  return deps.coordination
    .withBundleLock(bank, async () => {
      const history = await bankHistory(deps.storage, ctx, bank);
      const versions = skillVersions(history, name);
      if (!versions.length) throw new Refused("not_found", `${name} has never been published, so there's nothing to roll back.`);
      requireSeen(input, versions, "Nothing was rolled back. Look again before you roll it back.");
      return undoLatest(deps, principal, acting, ctx, bank, name, history, versions);
    })
    .catch(refusalFrom);
}

/** Undoes the last of `versions` (oldest first, at least one), under the lock the caller holds. */
async function undoLatest(deps: SkillsDeps, principal: Principal, acting: Acting, ctx: CallContext, bank: BundleId, name: string, history: readonly ChangeRecord[], versions: readonly SkillVersion[]): Promise<RolledBack> {
  const dir = publishedDir(name);
  const latest = versions[versions.length - 1]!;
  const target = history.find((c) => c.id === latest.change)!;
  const version = lastVersion(versions) + 1;
  // What this rollback publishes: the content from before the change it undoes.
  const content = versions.length > 1 ? versions[versions.length - 2]!.content : null;
  const note = content === null ? `v${version}: rolled back, so nothing is published` : latest.content === null ? `v${version}: reinstated with v${content}'s content` : `v${version}: rollback to v${content}'s content`;
  const g = await readSkillsGenerated(deps.storage, ctx, bank);
  const time = now(deps);
  let published = false;
  const detail = `${name} ${note}`;
  const applied = await audited(deps, ctx, { action: "skill_rolled_back", subject: null, scope: bank, bundleName: g.name, personal: false, role: null, detail }, () =>
    deps.storage.revertChange(
      ctx,
      bank,
      target.id,
      { actor: principal.id, onBehalfOf: null, trigger: acting.trigger, time: time.toISOString(), sourceId: null, summary: `rollback: ${name} ${note}`, kind: "rollback" },
      {
        skip: target.paths.filter((p) => !p.startsWith(dir)),
        alsoApply: async (restored) => {
          // The main file after the rollback: SKILL.md, else AGENT.md (a change may have turned one into the other).
          const after = async (kind: SkillKind) => {
            const r = restored.find((x) => x.path === `${dir}${mainFile(kind)}`);
            return r ? r.content : ((await deps.storage.read(ctx, bank, `${dir}${mainFile(kind)}`))?.content ?? null);
          };
          const skillText = await after("skill");
          const kind: SkillKind = skillText !== null ? "skill" : "agent";
          const text = skillText ?? (await after("agent"));
          const meta = text === null ? null : readSkillMeta(text);
          published = meta !== null;
          const rows: CatalogRow[] = g.rows.filter((r) => r.name !== name);
          if (meta) rows.push(rowFor(name, meta, { version, approvedBy: principal.id, approvedAt: day(time), draftedBy: [], note }, kind));
          return skillsGeneratedEdits(g, { kind: "rollback", summary: `rollback: ${name}`, who: who(ctx), time: time.toISOString(), detail }, rows);
        },
      },
    ),
  );
  return { name, version, published, note, changeId: applied.changeId };
}

/** A skill or agent that was published and isn't now: retired, or rolled back to nothing. */
export interface OutOfUse {
  readonly name: string;
  readonly kind: SkillKind;
  readonly how: "retire" | "rollback";
  /** A principal id: an email for a person. */
  readonly by: string;
  /** ISO time. */
  readonly at: string;
  /** The change that took it out of use: bringing it back undoes this one and no other. */
  readonly change: ChangeId;
  /** The version whose content comes back. */
  readonly content: number;
  /** The version it comes back as. */
  readonly next: number;
}

/** What is out of use, from the bank's whole history, the latest first: the bank's admins (D187). A name with only a draft is never here. */
export async function outOfUse(deps: SkillsDeps, principal: Principal): Promise<OutOfUse[]> {
  const bank = await requireBank(deps, await callContext(deps, principal));
  const { ctx } = await authorise(deps, principal, null, bank, "publishSkills");
  // Each name's own changes, so the versions of one aren't looked for in every other's.
  const of = new Map<string, { record: ChangeRecord; at: number }[]>();
  (await bankHistory(deps.storage, ctx, bank).catch(refusalFrom)).forEach((record, at) => {
    for (const name of new Set(record.paths.map((p) => skillOf(p, SKILLS_DIR)))) {
      if (!name) continue;
      const own = of.get(name);
      if (own) own.push({ record, at });
      else of.set(name, [{ record, at }]);
    }
  });
  const out: (OutOfUse & { order: number })[] = [];
  for (const [name, own] of of) {
    const versions = skillVersions(own.map((c) => c.record), name);
    const latest = versions[versions.length - 1];
    const content = versions[versions.length - 2]?.content ?? null; // only something published can be taken out of use
    if (!latest || latest.content !== null || latest.kind === "publish" || content === null) continue;
    const { record, at } = own.find((c) => c.record.id === latest.change)!;
    const kind: SkillKind = record.paths.includes(`${publishedDir(name)}${mainFile("agent")}`) ? "agent" : "skill";
    out.push({ name, kind, how: latest.kind, by: latest.by, at: latest.at, change: latest.change, content, next: lastVersion(versions) + 1, order: at });
  }
  return out.sort((a, b) => b.order - a.order).map(({ order: _, ...o }) => o);
}

/**
 * Publishes again what a retired skill, or one rolled back to nothing, last
 * had (D187): a rollback bound to the change the admin saw. A rollback undoes
 * whatever came last, so on its own a double press would take the skill away
 * again; here anything newer, or anything published, is refused as stale.
 */
export async function bringBack(deps: SkillsDeps, principal: Principal, input: SeenSkill, acting: Acting): Promise<RolledBack> {
  const { ctx, bank } = await admin(deps, principal, acting, input.name);
  const name = input.name;
  return deps.coordination
    .withBundleLock(bank, async () => {
      const history = await bankHistory(deps.storage, ctx, bank);
      const versions = skillVersions(history, name);
      const latest = versions[versions.length - 1];
      if (!latest) throw new Refused("not_found", "There's nothing to bring back under that name.");
      if ((await deps.storage.list(ctx, bank, publishedDir(name))).length) throw new Refused("stale", `${name} is published already, as v${lastVersion(versions)}. Nothing was changed.`);
      if (latest.change !== input.change) throw new Refused("stale", `${name} changed since you opened this page. Look again before you bring it back.`);
      return undoLatest(deps, principal, acting, ctx, bank, name, history, versions);
    })
    .catch(refusalFrom);
}
