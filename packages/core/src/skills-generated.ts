/**
 * The skills bank's generated files (docs/SKILLS-BANK.md 6.1, 6.3; D134):
 * CATALOG.md, RESOLVER.md and log.md, rewritten in every change to the bank,
 * as memory/index.md and memory/log.md are in a memory bank.
 *
 * CATALOG.md is the record of what is published: one machine-read row per
 * skill, as a JSON comment, under a table people read. It is patched, not
 * rebuilt. When it is missing or wasn't written by us, it is rebuilt from
 * skills/ and the bank's history (its publish, rollback and retire changes).
 * RESOLVER.md is made from the rows. Drafts are in neither (SKT4).
 */
import type { BundleId, CallContext, ChangeKind, ChangeRecord, PageEdit, Revision, Storage } from "@10x-wiki/interfaces";
import { appendLog, NOTE, plain } from "./generated";
import { readSkillMeta } from "./skill-format";
import { CATALOG, nameProblem, RESOLVER, SKILL_FILE, SKILLS_DIR, SKILLS_LOG, skillOf } from "./skills-layout";

/** One published skill, as the catalog keeps it. status and version are never in the skill's own file (D131). */
export interface CatalogRow {
  readonly name: string;
  /** Goes up by one at every publish, rollback and reinstate; never down. */
  readonly version: number;
  readonly description: string;
  readonly useWhen: string;
  readonly dontUseWhen: string;
  readonly owner: string;
  /** Who published this version: a principal id (an email for a person). */
  readonly approvedBy: string;
  /** YYYY-MM-DD. */
  readonly approvedAt: string;
}

const ROW = "<!-- 10x-skill ";
const ROW_END = " -->";
const PUBLISHING: readonly ChangeKind[] = ["publish", "rollback", "retire"];

/** JSON that can't end the comment it sits in: no < or > (so no -->), and one line. */
const rowJson = (r: CatalogRow) =>
  JSON.stringify({ name: r.name, version: r.version, description: r.description, useWhen: r.useWhen, dontUseWhen: r.dontUseWhen, owner: r.owner, approvedBy: r.approvedBy, approvedAt: r.approvedAt })
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

const cell = (text: string) => plain(text).replace(/\|/g, "\\|");
const byName = (a: CatalogRow, b: CatalogRow) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export function renderCatalog(bankName: string, rows: readonly CatalogRow[]): string {
  const sorted = [...rows].sort(byName);
  const lines = [`# ${plain(bankName)}: catalog`, NOTE, "", "Every published skill. 10x Wiki keeps this file: it changes only when an admin publishes, rolls back or retires a skill.", ""];
  if (!sorted.length) lines.push("No skills are published yet.");
  else {
    lines.push("| Skill | Version | Owner | Approved by | Approved |", "|---|---|---|---|---|");
    for (const r of sorted) lines.push(`| ${cell(r.name)} | ${r.version} | ${cell(r.owner)} | ${cell(r.approvedBy)} | ${cell(r.approvedAt)} |`);
  }
  lines.push("");
  for (const r of sorted) lines.push(`${ROW}${rowJson(r)}${ROW_END}`);
  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

const str = (v: unknown): v is string => typeof v === "string";

/** Our own catalog's rows. Null if it isn't one we wrote, or a row doesn't read back: then it is rebuilt. */
export function parseCatalog(content: string): CatalogRow[] | null {
  if (!content.includes(NOTE)) return null;
  const rows: CatalogRow[] = [];
  for (const line of content.split("\n")) {
    if (!line.startsWith(ROW)) continue;
    if (!line.endsWith(ROW_END)) return null;
    let r: Record<string, unknown>;
    try {
      r = JSON.parse(line.slice(ROW.length, -ROW_END.length)) as Record<string, unknown>;
    } catch {
      return null;
    }
    const fields = [r.name, r.description, r.useWhen, r.dontUseWhen, r.owner, r.approvedBy, r.approvedAt];
    if (!fields.every(str) || nameProblem(r.name as string) || !Number.isInteger(r.version) || (r.version as number) < 1) return null;
    if (rows.some((x) => x.name === r.name)) return null;
    rows.push({
      name: r.name as string,
      version: r.version as number,
      description: r.description as string,
      useWhen: r.useWhen as string,
      dontUseWhen: r.dontUseWhen as string,
      owner: r.owner as string,
      approvedBy: r.approvedBy as string,
      approvedAt: r.approvedAt as string,
    });
  }
  return rows;
}

/** Which skill for which request, for people and AI apps. Published skills only. */
export function renderResolver(bankName: string, rows: readonly CatalogRow[]): string {
  const lines = [`# ${plain(bankName)}: resolver`, NOTE, "", "Which company skill fits which request. Read the skill (get_skill) before acting on it. If two fit, ask the person which one.", ""];
  if (!rows.length) lines.push("No skills are published yet.");
  for (const r of [...rows].sort(byName)) lines.push(`- **${plain(r.name)}** (v${r.version}): use when ${plain(r.useWhen)} Not for: ${plain(r.dontUseWhen)}`);
  return `${lines.join("\n")}\n`;
}

/** Every change in the bank, oldest first. */
async function history(storage: Storage, ctx: CallContext, bundle: BundleId): Promise<ChangeRecord[]> {
  const out: ChangeRecord[] = [];
  let cursor: string | undefined;
  do {
    const page = await storage.listChanges(ctx, bundle, { limit: 200, ...(cursor ? { cursor } : {}) });
    out.push(...page.changes);
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return out;
}

/**
 * The catalog's rows from what is in skills/ now, with versions and approvers
 * from the bank's history (SKT15). Only skills functions write skills/, so a
 * skill there was put there by a publish, rollback or retire change.
 */
export async function rebuildCatalog(storage: Storage, ctx: CallContext, bundle: BundleId): Promise<CatalogRow[]> {
  const versions = new Map<string, number>();
  const last = new Map<string, ChangeRecord>();
  for (const c of await history(storage, ctx, bundle)) {
    const kind = c.meta.kind;
    if (!kind || !PUBLISHING.includes(kind)) continue;
    for (const name of new Set(c.paths.map((p) => skillOf(p, SKILLS_DIR)).filter((n): n is string => n !== null))) {
      if (kind !== "retire") versions.set(name, (versions.get(name) ?? 0) + 1);
      last.set(name, c);
    }
  }
  const rows: CatalogRow[] = [];
  for (const ref of await storage.list(ctx, bundle, SKILLS_DIR)) {
    const name = skillOf(ref.path, SKILLS_DIR);
    if (!name || ref.path !== `${SKILLS_DIR}${name}/${SKILL_FILE}` || nameProblem(name)) continue;
    const page = await storage.read(ctx, bundle, ref.path);
    const meta = page ? readSkillMeta(page.content) : null;
    if (!meta) continue;
    const by = last.get(name);
    rows.push({
      name,
      version: Math.max(versions.get(name) ?? 1, 1),
      description: meta.description,
      useWhen: meta.useWhen,
      dontUseWhen: meta.dontUseWhen,
      owner: meta.owner,
      approvedBy: by?.meta.actor ?? "",
      approvedAt: by?.meta.time.slice(0, 10) ?? "",
    });
  }
  return rows.sort(byName);
}

export interface SkillsGenerated {
  readonly name: string;
  readonly rows: CatalogRow[];
  readonly catalog: { content: string; revision: Revision } | null;
  readonly resolver: { content: string; revision: Revision } | null;
  readonly log: { content: string; revision: Revision } | null;
}

/** The bank's generated files as they stand, and the catalog's rows (rebuilt if the catalog isn't ours). */
export async function readSkillsGenerated(storage: Storage, ctx: CallContext, bundle: BundleId): Promise<SkillsGenerated> {
  const [all, catalog, resolver, log] = await Promise.all([storage.listBundles(ctx), storage.read(ctx, bundle, CATALOG), storage.read(ctx, bundle, RESOLVER), storage.read(ctx, bundle, SKILLS_LOG)]);
  const name = all.find((b) => b.id === bundle)?.name ?? "Skills";
  const rows = (catalog ? parseCatalog(catalog.content) : null) ?? (await rebuildCatalog(storage, ctx, bundle));
  return { name, rows, catalog, resolver, log };
}

/** One line in the bank's log.md. */
export interface SkillsLogLine {
  readonly kind: ChangeKind;
  readonly summary: string;
  readonly who: string;
  readonly time: string;
  readonly detail: string;
}

/**
 * The three generated files, for one change: the catalog and resolver from
 * the rows (the ones given, or as they stand), and one more log line.
 */
export function skillsGeneratedEdits(g: SkillsGenerated, line: SkillsLogLine, rows: readonly CatalogRow[] = g.rows): PageEdit[] {
  const log = appendLog(g.log?.content ?? null, g.name, { ...line, created: 0, changed: 0, deleted: 0 });
  const edit = (path: string, content: string, current: { revision: Revision } | null): PageEdit => ({ path, content, baseRevision: current?.revision ?? null });
  return [edit(CATALOG, renderCatalog(g.name, rows), g.catalog), edit(RESOLVER, renderResolver(g.name, rows), g.resolver), edit(SKILLS_LOG, log, g.log)];
}
