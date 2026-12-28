/**
 * The skills bank (docs/SKILLS-BANK.md; D132–D138 and D146): one per install, made by
 * an install admin. Contributors and admins keep drafts there; only an admin
 * publishes, in the web app (SK2). Every install member reads what is
 * published (D133).
 *
 * Which bundle is the bank is kept in Settings (SKILLS_BANK_KEY), so
 * authorise knows it without listing bundles; the bundle's kind, set when it
 * is made, says the same in storage (D146).
 *
 * Every change here goes through the bank's lock and one applyChange, with
 * CATALOG.md, RESOLVER.md and log.md rewritten in the same change. No
 * generic function writes here: authorise refuses them (D135).
 */
import { INSTALL, normaliseEmail, type BundleId, type BundleInfo, type BundleRole, type CallContext, type ChangeId, type ChangeKind, type ChangeRecord, type PageEdit, type PageRef, type Principal, type Revision, type Settings, type Trigger } from "@10x-wiki/interfaces";
import { roleAllows } from "./actions";
import { authorise, bundleRoles } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import { audited, requireInstallAdmin, requireManagesMembers, setBundleRole, type MembersDeps } from "./members";
import { hiddenText, withoutHidden } from "./pages";
import { callContext } from "./session";
import { readSkillMeta, skillProblems, type SkillFile } from "./skill-format";
import { skillWarnings, type SkillWarning, type WarningContext } from "./skill-warnings";
import { countSkillRead } from "./skills-health";
import { bankHistory, readSkillsGenerated, skillsGeneratedEdits, skillVersions, type CatalogRow, type SkillVersion } from "./skills-generated";
import { AGENT_FILE, draftDir, DRAFTS_DIR, kindOf, mainFile, publishedDir, REVIEW_FILE, SKILL_FILE, skillFileProblem, skillOf, nameProblem, type SkillKind } from "./skills-layout";
import type { Acting } from "./wiki";
import { W } from "./marks";
import { connectionsUrl, type ReachLinkDeps } from "./reach-links";

/** The Settings key that names the install's skills bank (D146). */
export const SKILLS_BANK_KEY = "skills_bank";
/** Held while the bank is made, so two install admins can't make two. */
export const MAKING = "install:skills";

export const SKILLS_BANK = {
  names: ["Skills", "Company skills", "Skills bank"],
  description: "How the company does things: skills every member's AI can use, each approved by an admin of this bank.",
  audience: "Everyone in the company",
} as const;

export interface SkillsDeps extends MembersDeps, ReachLinkDeps {
  settings?: Settings;
  /** Tells this core which bundle is the bank, once it has made one. */
  rememberSkillsBank?: (bundle: BundleId) => void;
}

const now = (deps: SkillsDeps) => (deps.now ?? (() => new Date()))();
const NO_BANK = "This 10x Wiki has no skills bank yet. An install admin can make one in the web app.";
export const UNAVAILABLE = "10x Wiki can't read its settings right now. Nothing was changed. Try again in a minute.";

/** The bank's id from the settings, or null. */
export function skillsBankOf(settings: Readonly<Record<string, string>>): BundleId | null {
  const id = settings[SKILLS_BANK_KEY];
  return typeof id === "string" && id ? id : null;
}

export async function bankOf(deps: SkillsDeps, ctx: CallContext): Promise<BundleId | null> {
  if (!deps.skillsBank) return null;
  return deps.skillsBank(ctx).catch(() => {
    throw new Refused("unavailable", UNAVAILABLE);
  });
}

export async function requireBank(deps: SkillsDeps, ctx: CallContext): Promise<BundleId> {
  const bank = await bankOf(deps, ctx);
  if (!bank) throw new Refused("not_found", NO_BANK);
  return bank;
}

// ── Making the bank ───────────────────────────────────────────────────────

/**
 * Install admins: makes the install's one skills bank (D133), with its first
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
  /** A skill, or an agent (SK6): get_agent reads an agent. */
  readonly kind: SkillKind;
  readonly description: string;
  readonly useWhen: string;
  readonly dontUseWhen: string;
  readonly version: number;
  readonly owner: string;
  readonly approvedBy: string;
  readonly approvedAt: string;
  /** What this version is: "v4: published", "v5: rollback to v3's content". */
  readonly note: string;
}

export interface DraftSummary {
  readonly name: string;
  readonly kind: SkillKind;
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

/** Followed by how to let it (notGiven). */
export const NOT_GIVEN = "This connection wasn't given the skills bank, so it can't list or read skills.";

/**
 * How the person lets a connection read the skills bank: Change under
 * Connected apps, where the bank is a read-only tick (D156). Not the Allow
 * page (D145): that gives change, and reading is all the bank needs.
 */
const notGiven = (deps: SkillsDeps) => {
  const list = connectionsUrl(deps);
  const where = list ? `opens ${list}, presses Change and` : "presses Change under Connected apps in the web app and,";
  return `${NOT_GIVEN} To let it, the person ${where} under "It may read" ticks the skills bank.`;
};

/** The skills bank as a choice of what a connection may reach (D156): read only, for anyone who can read it. */
export async function skillsBankChoice(deps: SkillsDeps, principal: Principal): Promise<{ id: BundleId; name: string } | null> {
  const ctx = await callContext(deps, principal);
  const bank = await bankOf(deps, ctx);
  if (!bank || !(await bundleRoles(deps, ctx, bank)).role) return null;
  const info = (await deps.storage.listBundles(ctx).catch(refusalFrom)).find((b) => b.id === bank);
  return info ? { id: bank, name: info.name } : null;
}

const summaryOf = (r: CatalogRow): SkillSummary => ({ name: r.name, kind: r.kind, description: r.description, useWhen: r.useWhen, dontUseWhen: r.dontUseWhen, version: r.version, owner: r.owner, approvedBy: r.approvedBy, approvedAt: r.approvedAt, note: r.note });

/** Published skills for every install member (D133); drafts' names for contributors and admins (D-S6). */
export async function listSkills(deps: SkillsDeps, principal: Principal): Promise<SkillList> {
  const ctx = await callContext(deps, principal);
  if (!(await deps.permissions.isMember(ctx))) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  const bank = await bankOf(deps, ctx);
  if (!bank) return { bank: null, role: null, skills: [] };
  const { role, own } = await bundleRoles(deps, ctx, bank);
  if (!role) return { bank, role: null, skills: [], notGiven: notGiven(deps) };
  await authorise(deps, principal, null, bank, "readSkills");
  try {
    const g = await readSkillsGenerated(deps.storage, ctx, bank);
    const skills = g.rows.map(summaryOf);
    // Drafts take the person's own role and read reach, as drafting does (D134).
    if (!roleAllows(own ?? role, "draftSkills")) return { bank, role, skills };
    const published = new Set(skills.map((s) => s.name));
    const drafts = [...draftsIn(await deps.storage.list(ctx, bank, DRAFTS_DIR))].map(([name, refs]) => ({
      name,
      kind: kindOf(refs.map((r) => r.path.slice(draftDir(name).length))) ?? "skill",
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
export function draftsIn(refs: readonly PageRef[]): Map<string, PageRef[]> {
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
  /** The checks' warnings (SK3): they don't refuse a draft; an admin reads them before approving. */
  readonly warnings: readonly SkillWarning[];
}

/** What a draft's warnings compare it with: the published skills and the memory banks' names. */
export async function warningContext(deps: SkillsDeps, ctx: CallContext, bank: BundleId, rows?: readonly CatalogRow[]): Promise<WarningContext> {
  const [published, bundles] = await Promise.all([rows ?? readSkillsGenerated(deps.storage, ctx, bank).then((g) => g.rows), deps.storage.listBundles(ctx)]);
  return {
    published: published.map((r) => ({ name: r.name, useWhen: r.useWhen, description: r.description, kind: r.kind })),
    memoryBanks: bundles.filter((b) => !b.personal && b.kind !== "skills" && b.id !== bank).map((b) => b.name),
  };
}

const MAX_SUMMARY = 300;
/** Summaries only core writes in the bank's history. */
export const DISCARD = "discard:";

/**
 * Saves a draft of one skill, replacing the draft that was there (D134:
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
    const main = mainFile(kindOf(files.map((f) => f.path)) ?? "skill");
    const owner = readSkillMeta(files.find((f) => f.path === main)!.content)?.owner ?? "";
    const members = await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom);
    if (!members.some((m) => m.email === owner)) problems.push(`${main}: metadata.owner (${owner}) isn't a member of this 10x Wiki. Give a member's email.`);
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
      const warnings = skillWarnings(name, files, await warningContext(deps, ctx, bank));
      if (!edits.length) return { name, changeId: null, draftRevision: draftRevision(current), revisions: {}, warnings };
      const applied = await writeSkillsChange(deps, ctx, bank, edits, { kind: "draft", summary, acting, detail: `draft of ${name}${current.length ? " changed" : " started"}` });
      return { name, changeId: applied.changeId, draftRevision: draftRevision(await deps.storage.list(ctx, bank, dir)), revisions: applied.revisions, warnings };
    })
    .catch(refusalFrom);
}

export function requireRevision(current: readonly PageRef[], given: string | null, name: string) {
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
      return { name, changeId: applied.changeId, draftRevision: null, revisions: applied.revisions, warnings: [] };
    })
    .catch(refusalFrom);
}

/**
 * Who wrote the open draft of a skill: everyone who made a draft change to
 * it since it was last discarded or published (for an AI's change, the
 * person it acted for too). Each with how: "through an AI app" if any of
 * their changes came that way.
 */
export function draftWriters(changes: readonly ChangeRecord[], name: string): Map<string, Set<Trigger>> {
  const dir = draftDir(name);
  const published = publishedDir(name);
  let writers = new Map<string, Set<Trigger>>();
  const add = (who: string, trigger: Trigger) => writers.set(who, (writers.get(who) ?? new Set()).add(trigger));
  for (const c of changes) {
    if (!c.paths.some((p) => p.startsWith(dir))) continue;
    const ended = (c.meta.kind === "draft" && c.meta.summary.startsWith(DISCARD)) || (c.meta.kind === "publish" && c.paths.some((p) => p.startsWith(published)));
    if (ended) writers = new Map();
    else if (c.meta.kind === "draft") {
      add(c.meta.actor, c.meta.trigger);
      if (c.meta.onBehalfOf) add(c.meta.onBehalfOf, c.meta.trigger);
    }
  }
  return writers;
}

async function draftAuthors(deps: SkillsDeps, ctx: CallContext, bank: BundleId, name: string): Promise<Set<string>> {
  return new Set(draftWriters(await bankHistory(deps.storage, ctx, bank), name).keys());
}

// ── Reading one skill ─────────────────────────────────────────────────────

export interface PublishedFile {
  readonly name: string;
  /** Its path in the skill: SKILL.md, tests.md or references/<file>.md. */
  readonly file: string;
  /** Exactly the bytes an admin approved (SKT12). */
  readonly content: string;
  readonly revision: Revision;
  /** The catalog's row: version, approver and date. */
  readonly skill: CatalogRow;
  /** Every file of the published skill, relative to its folder, SKILL.md first. */
  readonly files: readonly string[];
}

/** Same words for a draft-only, retired or unknown name, so a draft's existence isn't revealed (SKT23). */
export const NO_SKILL = (name: string) => `There's no published skill called ${name}. Call list_skills for the company's skills.`;

/** Same words for an agent-only, retired or unknown name (SK6). */
export const NO_AGENT = (name: string) => `There's no published agent called ${name}. Call list_skills for the company's skills and agents.`;

/**
 * A published file of a skill or an agent, for every install member (D133).
 * Never a draft. With no file, its SKILL.md (an agent's AGENT.md). With a
 * kind, a name of the other kind is refused, naming the tool that reads it.
 */
export async function readSkill(deps: SkillsDeps, principal: Principal, name: string, file?: string, options: { count?: boolean; kind?: SkillKind } = {}): Promise<PublishedFile> {
  const ctx0 = await callContext(deps, principal);
  if (!(await deps.permissions.isMember(ctx0))) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  const bank = await requireBank(deps, ctx0);
  const { ctx } = await authorise(deps, principal, null, bank, "readSkills");
  if (nameProblem(name)) throw new Refused("not_found", NO_SKILL(String(name).slice(0, 80)));
  const missing = options.kind === "agent" ? NO_AGENT : NO_SKILL;
  const bad = file === undefined ? null : skillFileProblem(file);
  if (bad) throw new Refused("bad_format", bad);
  try {
    const g = await readSkillsGenerated(deps.storage, ctx, bank);
    const skill = g.rows.find((r) => r.name === name);
    if (!skill) throw new Refused("not_found", missing(name));
    if (options.kind && skill.kind !== options.kind) {
      throw new Refused("not_found", skill.kind === "agent" ? `${name} is an agent, not a skill: call get_agent for it.` : `${name} is a skill, not an agent: call get_skill for it.`);
    }
    const main = mainFile(skill.kind);
    const path = file ?? main;
    const page = await deps.storage.read(ctx, bank, `${publishedDir(name)}${path}`);
    if (!page) throw new Refused("not_found", path === main ? missing(name) : `${name} has no file ${path}.`);
    // get_skill counts SKILL.md (get_agent AGENT.md), by day, with no principal (6.8). A reference file isn't counted.
    if (options.count && path === main) await countSkillRead(deps, bank, name, skill.kind);
    const dir = publishedDir(name);
    const files = (await deps.storage.list(ctx, bank, dir)).map((r) => r.path.slice(dir.length)).sort((a, b) => (a === main ? -1 : b === main ? 1 : a < b ? -1 : 1));
    return { name, file: path, content: page.content, revision: page.revision, skill, files };
  } catch (error) {
    refusalFrom(error);
  }
}

/** An agent's own words on what it uses: skill names and memory bank names, in its order. */
export interface AgentUses {
  readonly skills: readonly string[];
  readonly reads: readonly string[];
}

const AGENTS_AT_ONCE = 20;

/**
 * What published agents say they use, for the web app's library (D182): the
 * names are the caller's, from listSkills. It reads only skills/<name>/AGENT.md,
 * where nothing but approved files are, with readSkill's checks once for all
 * of them and neither the catalog nor a file list per agent. Never counted
 * as a use. Null for one that can't be read, isn't an agent or isn't
 * published, alike: a draft is never told apart (SKT23).
 */
export async function agentUses(deps: SkillsDeps, principal: Principal, names: readonly string[]): Promise<Map<string, AgentUses | null>> {
  const ctx0 = await callContext(deps, principal);
  if (!(await deps.permissions.isMember(ctx0))) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  const bank = await requireBank(deps, ctx0);
  const { ctx } = await authorise(deps, principal, null, bank, "readSkills");
  const read = async (name: string): Promise<AgentUses | null> => {
    if (nameProblem(name)) return null;
    const page = await deps.storage.read(ctx, bank, `${publishedDir(name)}${AGENT_FILE}`).catch(() => null);
    const meta = page && readSkillMeta(page.content);
    return meta ? { skills: meta.skills, reads: meta.reads } : null;
  };
  const out = new Map<string, AgentUses | null>();
  const wanted = [...new Set(names)];
  for (let i = 0; i < wanted.length; i += AGENTS_AT_ONCE) {
    const batch = wanted.slice(i, i + AGENTS_AT_ONCE);
    (await Promise.all(batch.map(read))).forEach((uses, j) => out.set(batch[j]!, uses));
  }
  return out;
}

export interface DraftView {
  readonly name: string;
  readonly draftRevision: string;
  /** Path in the skill → content and revision. Pass the revisions back to approve (SKT11). */
  readonly files: readonly { readonly path: string; readonly content: string; readonly revision: Revision }[];
  /** The last "send back" comment, if any. */
  readonly review: string | null;
  /** The published files it would replace; empty for a new skill. */
  readonly published: readonly SkillFile[];
  /** The checks' errors, as at save. */
  readonly errors: readonly string[];
  /** The checks' warnings (SK3): an admin ticks "I've read these" to approve. */
  readonly warnings: readonly SkillWarning[];
  /** Who wrote it since it was last started. */
  readonly writers: readonly string[];
}

/** One open draft with what it would replace and its checks: contributors and admins (D133). */
export async function readDraft(deps: SkillsDeps, principal: Principal, name: string): Promise<DraftView> {
  const ctx0 = await callContext(deps, principal);
  const bank = await requireBank(deps, ctx0);
  const { ctx } = await authorise(deps, principal, null, bank, "draftSkills");
  if (nameProblem(name)) throw new Refused("not_found", `There's no open draft of ${String(name).slice(0, 80)}.`);
  try {
    const dir = draftDir(name);
    const refs = await deps.storage.list(ctx, bank, dir);
    if (!refs.length) throw new Refused("not_found", `There's no open draft of ${name}.`);
    const files: { path: string; content: string; revision: Revision }[] = [];
    let review: string | null = null;
    for (const ref of refs) {
      const page = await deps.storage.read(ctx, bank, ref.path);
      if (!page) continue;
      const rel = ref.path.slice(dir.length);
      if (rel === REVIEW_FILE) review = page.content;
      else files.push({ path: rel, content: page.content, revision: page.revision });
    }
    const pub = publishedDir(name);
    const published: SkillFile[] = [];
    for (const ref of await deps.storage.list(ctx, bank, pub)) {
      const page = await deps.storage.read(ctx, bank, ref.path);
      if (page) published.push({ path: ref.path.slice(pub.length), content: page.content });
    }
    const writers = [...draftWriters(await bankHistory(deps.storage, ctx, bank), name).keys()].sort();
    const warnings = skillWarnings(name, files, await warningContext(deps, ctx, bank));
    return { name, draftRevision: draftRevision(refs)!, files, review, published, errors: skillProblems(name, files), warnings, writers };
  } catch (error) {
    refusalFrom(error);
  }
}

/** A skill's versions, newest first (6.3), for every install member. */
export async function skillHistory(deps: SkillsDeps, principal: Principal, name: string): Promise<SkillVersion[]> {
  const ctx0 = await callContext(deps, principal);
  if (!(await deps.permissions.isMember(ctx0))) throw new Refused("not_a_member", `${principal.email} is not a member of this 10x Wiki.`);
  const bank = await requireBank(deps, ctx0);
  const { ctx } = await authorise(deps, principal, null, bank, "readSkills");
  if (nameProblem(name)) return [];
  return skillVersions(await bankHistory(deps.storage, ctx, bank).catch(refusalFrom), name).reverse();
}

/**
 * The bank's latest changes, newest first, for the web app's History screen (6.9):
 * contributors and admins, as for drafts. No undo: rollback is per skill.
 */
export async function bankChanges(deps: SkillsDeps, principal: Principal, limit = 100): Promise<{ changes: ChangeRecord[]; more: boolean }> {
  const ctx0 = await callContext(deps, principal);
  const bank = await requireBank(deps, ctx0);
  const { ctx } = await authorise(deps, principal, null, bank, "draftSkills");
  const all = await bankHistory(deps.storage, ctx, bank).catch(refusalFrom); // storage gives oldest first
  const newest = all.slice(-Math.min(Math.max(1, limit), 200)).reverse();
  return { changes: newest, more: all.length > newest.length };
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
