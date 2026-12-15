/**
 * The skills bank (docs/SKILLS-BANK.md; D131–D138): one per install, made by
 * an install admin. Contributors and admins keep drafts there; only an admin
 * publishes, in the web app (SK2). Every install member reads what is
 * published (D132).
 *
 * Which bundle is the bank is kept in Settings (SKILLS_BANK_KEY), so
 * authorise knows it without listing bundles; the bundle's kind, set when it
 * is made, says the same in storage (D138).
 *
 * Every change here goes through the bank's lock and one applyChange, with
 * CATALOG.md, RESOLVER.md and log.md rewritten in the same change. No
 * generic function writes here: authorise refuses them (D134).
 */
import { INSTALL, normaliseEmail, type BundleId, type BundleInfo, type BundleRole, type CallContext, type ChangeId, type ChangeKind, type PageEdit, type PageRef, type Principal, type Revision, type Settings } from "@10x-wiki/interfaces";
import { roleAllows } from "./actions";
import { authorise, bundleRoles } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import { audited, requireInstallAdmin, requireManagesMembers, setBundleRole, type MembersDeps } from "./members";
import { hiddenText, withoutHidden } from "./pages";
import { callContext } from "./session";
import { readSkillMeta, skillProblems, type SkillFile } from "./skill-format";
import { readSkillsGenerated, skillsGeneratedEdits, type CatalogRow } from "./skills-generated";
import { draftDir, DRAFTS_DIR, REVIEW_FILE, SKILL_FILE, skillOf, nameProblem, SKILLS_DIR } from "./skills-layout";
import type { Acting } from "./wiki";
import { W } from "./marks";

/** The Settings key that names the install's skills bank (D138). */
export const SKILLS_BANK_KEY = "skills_bank";
/** Held while the bank is made, so two install admins can't make two. */
const MAKING = "install:skills";

export const SKILLS_BANK = {
  names: ["Skills", "Company skills", "Skills bank"],
  description: "How the company does things: skills every member's AI can use, each approved by an admin of this bank.",
  audience: "Everyone in the company",
} as const;

export interface SkillsDeps extends MembersDeps {
  settings?: Settings;
  /** Tells this core which bundle is the bank, once it has made one. */
  rememberSkillsBank?: (bundle: BundleId) => void;
}

const now = (deps: SkillsDeps) => (deps.now ?? (() => new Date()))();
const NO_BANK = "This 10x Wiki has no skills bank yet. An install admin can make one in the web app.";
const UNAVAILABLE = "10x Wiki can't read its settings right now. Nothing was changed. Try again in a minute.";

/** The bank's id from the settings, or null. */
export function skillsBankOf(settings: Readonly<Record<string, string>>): BundleId | null {
  const id = settings[SKILLS_BANK_KEY];
  return typeof id === "string" && id ? id : null;
}

async function bankOf(deps: SkillsDeps, ctx: CallContext): Promise<BundleId | null> {
  if (!deps.skillsBank) return null;
  return deps.skillsBank(ctx).catch(() => {
    throw new Refused("unavailable", UNAVAILABLE);
  });
}

async function requireBank(deps: SkillsDeps, ctx: CallContext): Promise<BundleId> {
  const bank = await bankOf(deps, ctx);
  if (!bank) throw new Refused("not_found", NO_BANK);
  return bank;
}

// ── Making the bank ───────────────────────────────────────────────────────

/**
 * Install admins: makes the install's one skills bank (D132), with its first
 * admin. The bundle, then the settings that name it, then the role, so a
 * failure part-way leaves either nothing anyone can reach or a bank that a
 * second try finishes. A second bank is refused (SKT2).
 */
export async function createSkillsBank(deps: SkillsDeps, principal: Principal, input: { firstAdmin?: string } = {}): Promise<{ bundle: BundleInfo; historyWritten: boolean }> {
  const ctx = await requireInstallAdmin(deps, principal);
  requireManagesMembers(deps);
  const settings = deps.settings;
  if (!settings) throw new Refused("bad_format", "This install can't keep settings, so it can't have a skills bank.");
  if (!deps.storage.capabilities.createsBundles) throw new Refused("bad_format", `This storage can't create ${W.many} from here.`);
  const admin = normaliseEmail(input.firstAdmin ?? principal.email);
  if (!admin) throw new Refused("bad_format", "Give the skills bank's first admin's email.");
  if (!(await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).some((m) => m.email === admin)) {
    throw new Refused("bad_format", `${admin} isn't a member of this 10x Wiki yet. Invite them first, from People.`);
  }
  const bundle = await deps.coordination
    .withBundleLock(MAKING, async () => {
      const named = skillsBankOf(await settings.all(ctx).catch(() => refusalUnavailable()));
      const listed = await deps.storage.listBundles(ctx);
      if (named) {
        const bank = listed.find((b) => b.id === named);
        // A bank whose first admin was never given (a failure part-way) is finished here; any other is the one bank.
        if (bank && !(await deps.permissions.listMembers(ctx, bank.id)).some((m) => m.role === "admin")) return bank;
        throw new Refused("bad_format", "This 10x Wiki already has a skills bank. An install has one only.");
      }
      const taken = new Set(listed.map((b) => b.name.toLowerCase()));
      const name = [...SKILLS_BANK.names, ...Array.from({ length: 98 }, (_, i) => `Skills ${i + 2}`)].find((n) => !taken.has(n.toLowerCase()));
      if (!name) throw new Refused("bad_format", `Rename the ${W.one} called Skills first: the skills bank takes that name.`);
      const made = await audited(deps, ctx, { action: "bundle_created", subject: admin, scope: INSTALL, bundleName: name, personal: false, role: null }, () =>
        deps.storage.createBundle(ctx, { name, description: SKILLS_BANK.description, audience: SKILLS_BANK.audience, kind: "skills" }),
      );
      await settings.set(ctx, SKILLS_BANK_KEY, made.id);
      return made;
    })
    .catch(refusalFrom);
  deps.rememberSkillsBank?.(bundle.id);
  const { historyWritten } = await setBundleRole(deps, principal, bundle.id, admin, "admin");
  return { bundle, historyWritten };
}

const refusalUnavailable = (): never => {
  throw new Refused("unavailable", UNAVAILABLE);
};

// ── Listing ───────────────────────────────────────────────────────────────

export interface SkillSummary {
  readonly name: string;
  readonly description: string;
  readonly useWhen: string;
  readonly dontUseWhen: string;
  readonly version: number;
  readonly owner: string;
  readonly approvedBy: string;
  readonly approvedAt: string;
}

export interface DraftSummary {
  readonly name: string;
  /** Pass back to saveDraft or discardDraft: a change since is refused as stale. */
  readonly draftRevision: string;
  /** Whether a skill of that name is published: the draft changes it. */
  readonly published: boolean;
  /** An admin sent it back with a comment (SK2). */
  readonly sentBack: boolean;
}

export interface SkillList {
  /** The bank, or null when the install has none. */
  readonly bank: BundleId | null;
  /** The caller's role there, within the connection's reach; null when the connection wasn't given it. */
  readonly role: BundleRole | null;
  readonly skills: readonly SkillSummary[];
  /** Contributors and admins only: open drafts' names and state, never content. */
  readonly drafts?: readonly DraftSummary[];
  /** Why there is nothing, when the connection's reach leaves the bank out (as D129 says it). */
  readonly notGiven?: string;
}

export const NOT_GIVEN = "This connection wasn't given the skills bank, so it can't list or read skills. To change that, the person disconnects this app under Connected apps in the web app, then connects it again and ticks the skills bank.";

const summaryOf = (r: CatalogRow): SkillSummary => ({ ...r });

/** Published skills for every install member (D132); drafts' names for contributors and admins (D-S6). */
export async function listSkills(deps: SkillsDeps, principal: Principal): Promise<SkillList> {
  const ctx = await callContext(deps, principal);
  if (!(await deps.permissions.isMember(ctx))) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  const bank = await bankOf(deps, ctx);
  if (!bank) return { bank: null, role: null, skills: [] };
  const { role, own } = await bundleRoles(deps, ctx, bank);
  if (!role) return { bank, role: null, skills: [], notGiven: NOT_GIVEN };
  await authorise(deps, principal, null, bank, "readSkills");
  try {
    const g = await readSkillsGenerated(deps.storage, ctx, bank);
    const skills = g.rows.map(summaryOf);
    // Drafts take the person's own role and read reach, as drafting does (D133).
    if (!roleAllows(own ?? role, "draftSkills")) return { bank, role, skills };
    const published = new Set(skills.map((s) => s.name));
    const drafts = [...draftsIn(await deps.storage.list(ctx, bank, DRAFTS_DIR))].map(([name, refs]) => ({
      name,
      draftRevision: draftRevision(refs)!,
      published: published.has(name),
      sentBack: refs.some((r) => r.path === `${draftDir(name)}${REVIEW_FILE}`),
    }));
    return { bank, role, skills, drafts };
  } catch (error) {
    refusalFrom(error);
  }
}

/** The files of each open draft, by skill name. */
function draftsIn(refs: readonly PageRef[]): Map<string, PageRef[]> {
  const out = new Map<string, PageRef[]>();
  for (const ref of refs) {
    const name = skillOf(ref.path, DRAFTS_DIR);
    if (!name || nameProblem(name)) continue;
    out.set(name, [...(out.get(name) ?? []), ref]);
  }
  return out;
}

/**
 * One value for a draft as it stands: a hash of its files' paths and
 * revisions. Null when there is no draft. Not a security check: it only
 * tells a caller that someone else changed the draft since they read it.
 */
export function draftRevision(refs: readonly PageRef[]): string | null {
  if (!refs.length) return null;
  const text = [...refs]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((r) => `${r.path}\u0000${r.revision}`)
    .join("\n");
  const fnv = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return `d${fnv(0x811c9dc5)}${fnv(0x5bd1e995)}`;
}

// ── Drafts ────────────────────────────────────────────────────────────────

export interface DraftInput {
  /** The skill's name: its folder, and the frontmatter's name. */
  readonly name: string;
  /** The whole draft: paths relative to the skill's folder. Files left out are removed from the draft. */
  readonly files: readonly SkillFile[];
  /** One line saying what changed. */
  readonly summary?: string;
  /** From listSkills' drafts, when one is open; null or absent for a new draft. */
  readonly draftRevision?: string | null;
}

export interface DraftSaved {
  readonly name: string;
  /** Null when nothing changed. */
  readonly changeId: ChangeId | null;
  readonly draftRevision: string | null;
  readonly revisions: Readonly<Record<string, Revision | null>>;
}

const MAX_SUMMARY = 300;
/** Summaries only core writes in the bank's history. */
const DISCARD = "discard:";

/**
 * Saves a draft of one skill, replacing the draft that was there (D133:
 * contributors and admins, with the connection's read reach). Every error
 * in 6.2 refuses it, with each reason, so an AI can fix them and try again.
 * A person in the web app gets hidden characters taken out of what they
 * typed (D87); an AI's are refused, so it rewrites.
 */
export async function saveDraft(deps: SkillsDeps, principal: Principal, input: DraftInput, acting: Acting): Promise<DraftSaved> {
  const ctx0 = await callContext(deps, principal);
  const bank = await requireBank(deps, ctx0);
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, bank, "draftSkills");
  const web = acting.trigger === "web";
  const files = input.files.map((f) => ({ path: String(f.path), content: web ? withoutHidden(String(f.content)) : String(f.content) }));
  const summary = (web ? withoutHidden(input.summary ?? "") : (input.summary ?? "")).replace(/\s+/g, " ").trim() || `Draft of ${input.name}`;
  const problems = skillProblems(input.name, files);
  if (summary.length > MAX_SUMMARY) problems.push(`The summary is over ${MAX_SUMMARY} characters.`);
  const hidden = hiddenText(summary);
  if (hidden) problems.push(`The summary ${hidden}`);
  if (summary.toLowerCase().startsWith(DISCARD)) problems.push(`A summary can't start with "${DISCARD}". 10x Wiki writes those itself.`);
  if (!problems.length) {
    const owner = readSkillMeta(files.find((f) => f.path === SKILL_FILE)!.content)?.owner ?? "";
    const members = await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom);
    if (!members.some((m) => m.email === owner)) problems.push(`${SKILL_FILE}: metadata.owner (${owner}) isn't a member of this 10x Wiki. Give a member's email.`);
  }
  if (problems.length) throw new Refused("bad_format", `Nothing was saved. Fix these:\n- ${problems.join("\n- ")}`);
  const name = input.name;
  const dir = draftDir(name);

  return deps.coordination
    .withBundleLock(bank, async () => {
      const current = await deps.storage.list(ctx, bank, dir);
      requireRevision(current, input.draftRevision ?? null, name);
      const kept = new Map(current.map((r) => [r.path.slice(dir.length), r]));
      const edits: PageEdit[] = [];
      for (const f of files) {
        const ref = kept.get(f.path);
        if (!ref) {
          edits.push({ path: dir + f.path, content: f.content, baseRevision: null });
          continue;
        }
        const page = await deps.storage.read(ctx, bank, ref.path);
        if (page?.content !== f.content) edits.push({ path: ref.path, content: f.content, baseRevision: ref.revision });
      }
      const sent = new Set(files.map((f) => f.path));
      // REVIEW.md stays until an admin's next review: it's their comment, not the author's file.
      for (const [rel, ref] of kept) if (!sent.has(rel) && rel !== REVIEW_FILE) edits.push({ path: ref.path, delete: true, baseRevision: ref.revision });
      if (!edits.length) return { name, changeId: null, draftRevision: draftRevision(current), revisions: {} };
      const applied = await writeSkillsChange(deps, ctx, bank, edits, { kind: "draft", summary, acting, detail: `draft of ${name}${current.length ? " changed" : " started"}` });
      return { name, changeId: applied.changeId, draftRevision: draftRevision(await deps.storage.list(ctx, bank, dir)), revisions: applied.revisions };
    })
    .catch(refusalFrom);
}

function requireRevision(current: readonly PageRef[], given: string | null, name: string) {
  const now = draftRevision(current);
  if (now === given) return;
  if (now === null) throw new Refused("stale", `There's no open draft of ${name} now: it was approved or discarded. Call list_skills, then start again without a draft revision.`, [draftDir(name)]);
  throw new Refused("stale", `The draft of ${name} changed since you read it, or someone else started one. Call list_skills for its draft revision, read it again, and redo your change.`, [draftDir(name)]);
}

/**
 * Deletes a draft (6.3): the people who wrote it since it was last started,
 * or an admin of the bank. Its history keeps it.
 */
export async function discardDraft(deps: SkillsDeps, principal: Principal, input: { name: string; draftRevision: string | null }, acting: Acting): Promise<DraftSaved> {
  const ctx0 = await callContext(deps, principal);
  const bank = await requireBank(deps, ctx0);
  const { ctx } = await authorise(deps, principal, acting.onBehalfOf ?? null, bank, "draftSkills");
  const named = nameProblem(input.name);
  if (named) throw new Refused("bad_format", named);
  const name = input.name;
  const dir = draftDir(name);
  return deps.coordination
    .withBundleLock(bank, async () => {
      const current = await deps.storage.list(ctx, bank, dir);
      if (!current.length) throw new Refused("not_found", `There's no open draft of ${name}.`);
      requireRevision(current, input.draftRevision, name);
      const { own, role } = await bundleRoles(deps, ctx, bank, acting.onBehalfOf ?? null);
      if (!roleAllows(own ?? role, "publishSkills")) {
        const authors = await draftAuthors(deps, ctx, bank, name);
        if (!authors.has(principal.id) || (acting.onBehalfOf && !authors.has(acting.onBehalfOf.id))) {
          throw new Refused("read_only", "Only the people who wrote this draft, or an admin of the skills bank, can discard it.");
        }
      }
      const edits: PageEdit[] = current.map((r) => ({ path: r.path, delete: true, baseRevision: r.revision }));
      const applied = await writeSkillsChange(deps, ctx, bank, edits, { kind: "draft", summary: `${DISCARD} ${name}`, acting, detail: `draft of ${name} discarded` });
      return { name, changeId: applied.changeId, draftRevision: null, revisions: applied.revisions };
    })
    .catch(refusalFrom);
}

/**
 * Who wrote the open draft of a skill: everyone who made a draft change to
 * it since it was last discarded or published (for an AI's change, the
 * person it acted for too).
 */
async function draftAuthors(deps: SkillsDeps, ctx: CallContext, bank: BundleId, name: string): Promise<Set<string>> {
  const dir = draftDir(name);
  const published = `${SKILLS_DIR}${name}/`;
  let authors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await deps.storage.listChanges(ctx, bank, { limit: 200, ...(cursor ? { cursor } : {}) });
    for (const c of page.changes) {
      if (!c.paths.some((p) => p.startsWith(dir))) continue;
      const ended = (c.meta.kind === "draft" && c.meta.summary.startsWith(DISCARD)) || (c.meta.kind === "publish" && c.paths.some((p) => p.startsWith(published)));
      if (ended) authors = new Set();
      else if (c.meta.kind === "draft") {
        authors.add(c.meta.actor);
        if (c.meta.onBehalfOf) authors.add(c.meta.onBehalfOf);
      }
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return authors;
}

// ── Writing ───────────────────────────────────────────────────────────────

export interface SkillsWriteOptions {
  readonly kind: ChangeKind;
  readonly summary: string;
  readonly acting: Acting;
  /** Shown in the log line. */
  readonly detail: string;
  /** The catalog's rows after this change; default: as they stand. */
  readonly rows?: readonly CatalogRow[];
}

/**
 * One change to the bank, under the lock the caller holds: the edits, and
 * CATALOG.md, RESOLVER.md and log.md rewritten, all or nothing (6.3). The
 * bank isn't in the search index, so there is nothing else to update.
 */
export async function writeSkillsChange(deps: SkillsDeps, ctx: CallContext, bank: BundleId, edits: readonly PageEdit[], o: SkillsWriteOptions) {
  const time = now(deps).toISOString();
  const g = await readSkillsGenerated(deps.storage, ctx, bank);
  const generated = skillsGeneratedEdits(g, { kind: o.kind, summary: o.summary, who: ctx.principal.email.split("@")[0]!, time, detail: o.detail }, o.rows);
  return deps.storage.applyChange(ctx, bank, {
    edits: [...edits, ...generated],
    meta: { actor: ctx.principal.id, onBehalfOf: o.acting.onBehalfOf?.id ?? null, trigger: o.acting.trigger, time, sourceId: null, summary: o.summary, kind: o.kind },
  });
}
