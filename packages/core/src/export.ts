/**
 * Download everything, clone links and restoring a bundle (spec 10; S7).
 * Install admins only, and each one is in the install's audit log before it
 * happens (D37, D50): a download covers every bundle, personal ones
 * included, like an eDiscovery export of every mailbox.
 *
 * Core decides what goes into a download and what a restore accepts. The
 * zip format itself is the surface's job: core hands out and takes in plain
 * files ({ path, text }), so it stays runtime-neutral.
 *
 * A download is read one file at a time and handed on, so no bundle and no
 * zip is ever held in memory whole.
 */
import { INSTALL, normaliseEmail, type BundleExport, type BundleId, type BundleInfo, type BundleRole, type CallContext, type NewAuditEntry, type PageEdit, type Principal } from "@10x-wiki/interfaces";
import { Refused, refusalFrom } from "./errors";
import { audited, requireInstallAdmin, requireManagesMembers, type MembersDeps } from "./members";
import { encodingProblem, INDEX, isPage, isRaw, LOG, MAX_PAGE_BYTES, MAX_RAW_BYTES, pathProblem } from "./pages";
import { bankOf, MAKING, skillsBankOf, SKILLS_BANK_KEY, writeSkillsChange, type SkillsDeps } from "./skills";
import { draftDir, DRAFTS_DIR, MAX_SKILL_FILE_BYTES, nameProblem, publishedDir, REVIEW_FILE, skillFileProblem, skillOf, SKILLS_DIR, SKILLS_GENERATED } from "./skills-layout";
import { recordMembership, validate, writeChange, type Acting, type ChangeLimits } from "./wiki";
import { W } from "./marks";

export interface ExportDeps extends MembersDeps {
  version: string;
}

/** One file in a download or a restore: a path in the archive and its text. */
export interface ArchiveEntry {
  readonly path: string;
  readonly content: string;
}

export interface Download {
  /** A file name for the browser, such as 10x-wiki-2026-12-05.zip. */
  readonly fileName: string;
  /**
   * The files, in order: README, manifest, each bundle's files, the audit
   * log. Read lazily. If it stops early (an error, or the person cancels),
   * the audit log notes that this download did not finish.
   */
  readonly entries: AsyncIterable<ArchiveEntry>;
}

export const EXPORT_FORMAT = "10x-wiki-export";
export const EXPORT_FORMAT_VERSION = 1;
export const MANIFEST = "manifest.json";
export const AUDIT_FILE = "audit-log.json";
export const README = "README.txt";
/** Bundle folders sit under this folder in the archive. */
export const BUNDLES = "bundles";
/**
 * How long a clone link works: long enough to copy and run the command. A
 * link outlives removing its admin, so it is short (security review ID7).
 */
export const CLONE_SECONDS = 600;
/** Install admins see a reminder on the home page once the last download is older than this. */
export const REMIND_AFTER_DAYS = 7;

const DAY = 24 * 3600 * 1000;
const now = (deps: ExportDeps) => (deps.now ?? (() => new Date()))();

// ── Download everything ───────────────────────────────────────────────────

/** What the manifest says about each bundle. */
interface ManifestBundle {
  readonly folder: string;
  readonly id: BundleId;
  readonly name: string;
  readonly description: string;
  readonly audience: string;
  readonly owner: string;
  readonly personal: boolean;
  readonly createdAt: string;
  /** The change the files are at; null for a bundle never saved to. */
  readonly at: string | null;
  readonly files: number;
  readonly members: readonly { readonly email: string; readonly role: string }[];
  /** "skills" for the skills bank (D132); absent for a memory bank. */
  readonly kind?: "skills";
}

/** A folder name from a bundle name: lower-case letters, digits and hyphens, unique in the archive. */
export function folderFor(name: string, used: Set<string>): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "")
      .slice(0, 60)
      .replace(/-+$/, "") || "bundle";
  let folder = base;
  for (let n = 2; used.has(folder); n++) folder = `${base}-${n}`;
  used.add(folder);
  return folder;
}

/**
 * Everything, as files for a zip (S7 decision 1): a folder per bundle with
 * its pages, raw/, index and log; manifest.json with each bundle's details,
 * members and roles; and the install's audit log. Recorded in the audit
 * log first, so a download is never unrecorded.
 */
export async function downloadEverything(deps: ExportDeps, principal: Principal): Promise<Download> {
  const ctx = await requireInstallAdmin(deps, principal);
  const started = now(deps);
  const entry: NewAuditEntry = { action: "downloaded", time: started.toISOString(), subject: null, scope: INSTALL, bundleName: null, personal: false, role: null, failedOf: null };
  const recorded = await deps.audit.record(ctx, entry).catch(() => {
    throw new Refused("unavailable", "The audit log isn't answering, so nothing was downloaded. Try again in a minute.");
  });
  // Snapshot every bundle up front (cheap: the file list, not the files), so the manifest can come first.
  const bundles = [...(await deps.storage.listBundles(ctx).catch(refusalFrom))].sort((a, b) => Number(a.personal) - Number(b.personal) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  const used = new Set<string>();
  const exports: { folder: string; exp: BundleExport }[] = [];
  const manifest: ManifestBundle[] = [];
  for (const b of bundles) {
    const exp = await deps.storage.export(ctx, b.id).catch(refusalFrom);
    const members = await deps.permissions.listMembers(ctx, b.id).catch(refusalFrom);
    const folder = `${BUNDLES}/${folderFor(b.name, used)}`;
    exports.push({ folder, exp });
    manifest.push({ folder, id: b.id, name: b.name, description: b.description, audience: b.audience, owner: b.owner, personal: b.personal, createdAt: b.createdAt, at: exp.at, files: exp.count, members: members.map((m) => ({ email: m.email, role: m.role })), ...(b.kind ? { kind: b.kind } : {}) });
  }
  const installMembers = (await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).map((m) => ({ email: m.email, role: m.role }));
  const header = {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    app: "10x Wiki",
    version: deps.version,
    exportedAt: started.toISOString(),
    exportedBy: principal.email,
    bundles: manifest,
    installMembers,
  };

  async function* entries(): AsyncGenerator<ArchiveEntry> {
    let finished = false;
    try {
      yield { path: README, content: readme(started, manifest.length) };
      yield { path: MANIFEST, content: `${JSON.stringify(header, null, 2)}\n` };
      for (const { folder, exp } of exports) {
        for await (const file of exp.files()) yield { path: `${folder}/${file.path}`, content: file.content };
      }
      // Last, so it includes this download's own entry.
      const log = [];
      let cursor: string | undefined;
      do {
        const page = await deps.audit.list(ctx, { limit: 200, ...(cursor ? { cursor } : {}) });
        log.push(...page.entries);
        cursor = page.cursor ?? undefined;
      } while (cursor);
      yield { path: AUDIT_FILE, content: `${JSON.stringify({ entries: log }, null, 2)}\n` };
      finished = true;
    } finally {
      if (!finished) await deps.audit.record(ctx, { ...entry, time: now(deps).toISOString(), failedOf: recorded.id }).catch(() => undefined);
    }
  }
  return { fileName: `10x-wiki-${started.toISOString().slice(0, 10)}.zip`, entries: entries() };
}

function readme(at: Date, bundles: number): string {
  return `10x Wiki: everything, downloaded ${at.toISOString().slice(0, 16).replace("T", " ")} UTC

This zip is a copy of every bundle in your 10x Wiki (${bundles} in all), personal
bundles included. Keep it somewhere safe: it may hold confidential notes.

What's inside
- bundles/<name>/memory/   each bundle's wiki pages, as Markdown files
- bundles/<name>/raw/      the sources filed in it, as they arrived
- bundles/<name>/memory/index.md and log.md   its index and change log
- bundles/<name>/skills/ and drafts/   the skills bank's published skills and drafts
- manifest.json            each bundle's name, description, owner and members
- audit-log.json           the install's audit log, newest first

To put a bundle back, an install admin opens Admin, then Download, then
"Restore a bundle from a zip", and chooses this file. It comes back as a new
bundle; nothing that's already there is changed.

The pages are plain text, so any text editor can open them. The history of
each change is not in this zip: use a bundle's clone link for that.
`;
}

/** When everything was last downloaded in full, and by whom; null if never. */
export interface LastDownload {
  readonly time: string;
  readonly by: string;
}

/** The last download that finished (one later noted as failed doesn't count). Install admins only. */
export async function lastDownload(deps: ExportDeps, principal: Principal): Promise<LastDownload | null> {
  const ctx = await requireInstallAdmin(deps, principal);
  return latestDownload(deps, ctx);
}

async function latestDownload(deps: ExportDeps, ctx: CallContext): Promise<LastDownload | null> {
  const failed = new Set<string>();
  let cursor: string | undefined;
  for (let pages = 0; pages < 5; pages++) {
    const page = await deps.audit.list(ctx, { actions: ["downloaded"], limit: 50, ...(cursor ? { cursor } : {}) }).catch(refusalFrom);
    for (const e of page.entries) {
      if (e.failedOf) failed.add(e.failedOf);
      else if (!failed.has(e.id)) return { time: e.time, by: e.actor };
    }
    if (!page.cursor) break;
    cursor = page.cursor;
  }
  return null;
}

export interface DownloadReminder {
  /** Null when nobody has downloaded everything yet. */
  readonly last: LastDownload | null;
  /** Whole days since the last download. */
  readonly days: number | null;
}

/**
 * For the home page: a reminder when the last download is more than seven
 * days old, or there has never been one. Null when there's nothing to say.
 * Install admins only.
 */
export async function downloadReminder(deps: ExportDeps, principal: Principal): Promise<DownloadReminder | null> {
  const ctx = await requireInstallAdmin(deps, principal);
  const last = await latestDownload(deps, ctx);
  if (!last) return { last: null, days: null };
  const days = Math.floor((now(deps).getTime() - Date.parse(last.time)) / DAY);
  return days >= REMIND_AFTER_DAYS ? { last, days } : null;
}

// ── Clone link ────────────────────────────────────────────────────────────

export interface CloneLink {
  readonly bundle: BundleInfo;
  readonly remote: string;
  /** Shown once, then forgotten: not stored, logged or put in an address. */
  readonly token: string;
  readonly expiresAt: string;
}

/**
 * A read-only way for git to fetch one bundle with its whole history, for
 * an hour (S7 decision 2). Install admins only, any bundle, personal ones
 * included: like the download, it is part of the full export (D37), and it
 * is in the audit log before the token is made.
 */
export async function cloneLink(deps: ExportDeps, principal: Principal, bundle: BundleId): Promise<CloneLink> {
  const ctx = await requireInstallAdmin(deps, principal);
  if (!deps.storage.capabilities.clones) throw new Refused("bad_format", "This storage keeps no history that git can fetch.");
  const info = (await deps.storage.listBundles(ctx).catch(refusalFrom)).find((b) => b.id === bundle);
  if (!info) throw new Refused("not_found", `There's no such ${W.one}.`);
  const access = await audited(deps, ctx, { action: "clone_link", subject: null, scope: bundle, bundleName: info.name, personal: info.personal, role: null }, () => deps.storage.cloneAccess(ctx, bundle, CLONE_SECONDS));
  return { bundle: info, remote: access.remote, token: access.token, expiresAt: access.expiresAt };
}

// ── Restore a bundle from a zip ───────────────────────────────────────────

/** A download, opened by the surface. Core reads only what it needs, within its limits. */
export interface RestoreArchive {
  /** Every file in the archive with the size it says it unpacks to. Folders are left out. */
  readonly files: readonly { readonly path: string; readonly size: number }[];
  /**
   * A file's text. Must refuse (throw, with a message in plain words) if it
   * unpacks to more than its stated size, is damaged, or isn't text.
   */
  text(path: string): Promise<string>;
}

/** A restore holds at most this much, all in one change. */
export const RESTORE_LIMITS: ChangeLimits = { files: 5000, bytes: 32 * 1024 * 1024 };
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;

export interface RestoreChoice {
  readonly folder: string;
  readonly name: string;
  readonly personal: boolean;
  readonly owner: string;
  readonly files: number;
}

export interface Restored {
  readonly kind: "restored";
  readonly bundle: BundleInfo;
  /** The name it had in the zip, when it had to change because that name is taken here. */
  readonly renamedFrom: string | null;
  readonly pages: number;
  readonly sources: number;
  /** Roles given back, to people who are members here. */
  readonly roles: readonly { readonly email: string; readonly role: BundleRole }[];
  /** Roles not given back: those people aren't members of this install. */
  readonly skipped: readonly { readonly email: string; readonly role: string }[];
  /** False if the content couldn't be written (the bundle was created empty). */
  readonly contentWritten: boolean;
  /** For the skills bank: how many skills came back, every one as a draft (D137). */
  readonly skillDrafts?: number;
}

export type RestoreOutcome = { readonly kind: "choose"; readonly bundles: readonly RestoreChoice[] } | Restored;

const refuse = (why: string) => new Refused("bad_format", why);

type ManifestChoice = RestoreChoice & { description: string; audience: string; members: { email: string; role: string }[]; kind?: "skills" };

function readManifest(text: string): { bundles: ManifestChoice[]; exportedAt: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw refuse("This zip's manifest.json is damaged, so it can't be restored.");
  }
  const m = data as Record<string, unknown>;
  if (!m || typeof m !== "object" || m.format !== EXPORT_FORMAT) throw refuse("This zip wasn't made by 10x Wiki's Download everything, so it can't be restored.");
  if (m.formatVersion !== EXPORT_FORMAT_VERSION) throw refuse("This zip was made by a newer version of 10x Wiki. Update this install first, then restore it.");
  if (!Array.isArray(m.bundles)) throw refuse(`This zip's manifest.json lists no ${W.many}.`);
  const str = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
  const bundles = m.bundles.map((raw: unknown) => {
    const b = raw as Record<string, unknown>;
    if (!b || typeof b !== "object" || !str(b.folder, 200) || !/^bundles\/[a-z0-9][a-z0-9-]{0,80}$/.test(b.folder as string) || !str(b.name, 200) || !(b.name as string).trim()) {
      throw refuse(`This zip's manifest.json has ${W.aOne} it can't read.`);
    }
    const members = Array.isArray(b.members) ? b.members : [];
    return {
      folder: b.folder as string,
      name: (b.name as string).replace(/\s+/g, " ").trim(),
      description: str(b.description, 1000) ? (b.description as string) : "",
      audience: str(b.audience, 300) ? (b.audience as string) : "",
      owner: str(b.owner, 320) ? (b.owner as string) : "",
      personal: b.personal === true,
      files: typeof b.files === "number" ? b.files : 0,
      ...(b.kind === "skills" ? { kind: "skills" as const } : {}),
      members: members.flatMap((x: unknown) => {
        const r = x as Record<string, unknown>;
        return r && str(r.email, 320) && str(r.role, 20) ? [{ email: r.email as string, role: r.role as string }] : [];
      }),
    };
  });
  if (new Set(bundles.map((b) => b.folder)).size !== bundles.length) throw refuse("This zip's manifest.json names the same folder twice.");
  return { bundles, exportedAt: str(m.exportedAt, 40) ? (m.exportedAt as string) : "" };
}

/** A name not used by any bundle here: the zip's own, or "<name> (restored 5 Dec 2026)". */
function freeName(name: string, taken: readonly BundleInfo[], today: Date): string {
  const used = new Set(taken.map((b) => b.name.toLowerCase()));
  if (!used.has(name.toLowerCase()) && name.length <= 80) return name;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const base = `${name.slice(0, 50).trim()} (restored ${today.getUTCDate()} ${months[today.getUTCMonth()]} ${today.getUTCFullYear()})`;
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base} ${n}`;
  return candidate;
}

/**
 * Restores one bundle from a download into a new bundle (S7 decision 3).
 * Install admins only. Nothing that exists is changed. Pages and sources
 * arrive as one change through the write path, with the same checks as a
 * save (larger limits). The index is rebuilt. The log starts again with one
 * "restore" line; the zip's log is kept as raw/restored-log-<date>.md. Roles
 * come back for people who are members here; the rest are listed. Like any install admin, the restorer gets no role on it unless
 * the zip gave them one (D31).
 *
 * Without `choice`, a zip holding several bundles asks which one.
 */
export async function restoreBundle(deps: ExportDeps & SkillsDeps, principal: Principal, archive: RestoreArchive, choice: string | null, acting: Acting = { trigger: "web" }): Promise<RestoreOutcome> {
  const ctx = await requireInstallAdmin(deps, principal);
  requireManagesMembers(deps);
  if (!deps.storage.capabilities.createsBundles) throw refuse(`This storage can't create ${W.many} from here.`);

  // 1. The manifest says what's in the zip.
  const manifestFile = archive.files.find((f) => f.path === MANIFEST);
  if (!manifestFile) throw refuse("This zip has no manifest.json, so it isn't a 10x Wiki download. Choose the zip that Download everything gave you.");
  if (manifestFile.size > MAX_MANIFEST_BYTES) throw refuse("This zip's manifest.json is too large to be one 10x Wiki wrote.");
  const manifest = readManifest(await readText(archive, MANIFEST));
  if (!manifest.bundles.length) throw refuse(`This zip holds no ${W.many}.`);
  const choices: RestoreChoice[] = manifest.bundles.map(({ folder, name, personal, owner, files }) => ({ folder, name, personal, owner, files }));
  const picked = choice ? manifest.bundles.find((b) => b.folder === choice) : manifest.bundles.length === 1 ? manifest.bundles[0] : undefined;
  if (choice && !picked) throw refuse(`That ${W.one} isn't in this zip. Choose one from the list.`);
  if (!picked) return { kind: "choose", bundles: choices };
  if (picked.kind === "skills") return restoreSkillsBank(deps, ctx, archive, picked, manifest.exportedAt, acting);

  // 2. Its files: checked by path and size before anything is unpacked.
  const prefix = `${picked.folder}/`;
  const mine = archive.files.filter((f) => f.path.startsWith(prefix)).map((f) => ({ ...f, rel: f.path.slice(prefix.length) }));
  const problems: string[] = [];
  let total = 0;
  for (const f of mine) {
    total += f.size;
    if (f.rel === INDEX) continue; // rebuilt from the pages
    const max = f.rel === LOG || isRaw(f.rel) ? MAX_RAW_BYTES : MAX_PAGE_BYTES;
    const bad = f.rel === LOG ? null : pathProblem(f.rel);
    if (bad) problems.push(`${f.path}: ${bad}`);
    else if (f.size > max) problems.push(`${f.path}: too large (${Math.ceil(f.size / 1024)} KB).`);
  }
  if (mine.length > RESTORE_LIMITS.files) problems.push(`The ${W.one} has ${mine.length} files; a restore takes at most ${RESTORE_LIMITS.files}.`);
  if (total > RESTORE_LIMITS.bytes) problems.push(`The ${W.one} is ${Math.ceil(total / (1024 * 1024))} MB unpacked; a restore takes at most ${RESTORE_LIMITS.bytes / (1024 * 1024)} MB.`);
  if (problems.length) throw refuse(`Nothing was restored. This zip has files that can't be restored:\n- ${problems.slice(0, 20).join("\n- ")}${problems.length > 20 ? `\n- and ${problems.length - 20} more` : ""}`);

  // 3. Unpack and check them as a save would. The zip's log is kept as a
  // source, not as the log: its lines would read as if 10x Wiki wrote them
  // here (security review AI-L3). The new log starts with the restore.
  const restoredOn = now(deps);
  const day = /^\d{4}-\d{2}-\d{2}/.exec(manifest.exportedAt ?? "")?.[0] ?? null;
  let oldLog: string | null = null;
  let keptLog: string | null = null;
  const changes: { path: string; content: string; baseRevision: null }[] = [];
  for (const f of mine) {
    if (f.rel === INDEX) continue;
    const content = await readText(archive, f.path);
    if (f.rel === LOG) oldLog = content;
    else changes.push({ path: f.rel, content, baseRevision: null });
  }
  if (oldLog !== null) {
    const base = `raw/restored-log-${day ?? restoredOn.toISOString().slice(0, 10)}`;
    let path = `${base}.md`;
    for (let n = 2; changes.some((c) => c.path === path); n++) path = `${base}-${n}.md`;
    changes.push({ path, content: oldLog, baseRevision: null });
    keptLog = path;
  }
  const from = day ? ` of ${day}` : "";
  const summary = `restore: from a download${from}`;
  let edits: PageEdit[] = [];
  try {
    edits = changes.length ? validate({ bundle: picked.folder, changes, summary }, RESTORE_LIMITS) : [];
  } catch (error) {
    if (error instanceof Refused) throw refuse(error.message.replace(/^Nothing was saved\. Fix these and save again:/, "Nothing was restored. These files don't follow the page rules:"));
    throw error;
  }
  // Pages may cite sources that aren't in the zip: a save doesn't check that any more (D90),
  // so a bundle can hold such a page, and its download must restore.

  // 4. Who can have their role back: members of this install.
  const installMembers = new Set((await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).map((m) => m.email));
  // A personal bundle comes back only to a current member: one owned by an
  // email nobody holds would go to whoever is invited with it next (review AZ3).
  const owner = picked.personal ? normaliseEmail(picked.owner) : null;
  if (picked.personal && (!owner || !installMembers.has(owner))) {
    throw refuse(`Nothing was restored. This is the personal ${W.one} of ${picked.owner || "someone the zip doesn't name"}, who isn't a member of this 10x Wiki now. Invite them first, or restore a shared ${W.one}.`);
  }
  const { roles, skipped } = rolesFrom(picked, installMembers);

  // 5. A new bundle, then its content as one change, then roles.
  const taken = await deps.storage.listBundles(ctx).catch(refusalFrom);
  const name = freeName(picked.name, taken, restoredOn);
  const bundle = await audited(deps, ctx, { action: "restored", subject: owner, scope: INSTALL, bundleName: name, personal: picked.personal, role: null }, () =>
    deps.storage.createBundle(ctx, { name, description: picked.description, audience: picked.audience, personal: picked.personal, ...(owner ? { owner } : picked.owner ? { owner: picked.owner } : {}) }),
  );
  let contentWritten = true;
  if (edits.length) {
    const pages = edits.filter((e) => isPage(e.path)).length;
    const sources = edits.filter((e) => isRaw(e.path) && e.path !== keptLog).length;
    contentWritten = await deps.coordination
      .withBundleLock(bundle.id, () =>
        writeChange(deps, ctx, bundle.id, edits, { summary, kind: "restore", sourceId: null, acting, previousLog: null, detail: `${pages} page${pages === 1 ? "" : "s"}, ${sources} source${sources === 1 ? "" : "s"}`, replaceSearch: true }),
      )
      .then(
        () => true,
        () => false,
      );
  }
  const given: { email: string; role: BundleRole }[] = [];
  if (contentWritten) {
    for (const r of roles) {
      await audited(deps, ctx, { action: "bundle_role", subject: r.email, scope: bundle.id, bundleName: name, personal: picked.personal, role: r.role }, () => deps.permissions.setRole(ctx, bundle.id, r.email, r.role));
      given.push(r);
    }
    // A shared bundle's members see membership changes in its history (D49); personal: audit log only (D37).
    if (!picked.personal && given.length) {
      const who = given.length <= 5 ? given.map((r) => `${r.email} as ${r.role}`).join(", ") : `${given.length} people`;
      await recordMembership(deps, ctx, bundle.id, `roles restored for ${who}`, acting).catch(() => undefined);
    }
  }
  return {
    kind: "restored",
    bundle,
    renamedFrom: name === picked.name ? null : picked.name,
    pages: edits.filter((e) => isPage(e.path)).length,
    sources: edits.filter((e) => isRaw(e.path) && e.path !== keptLog).length,
    roles: given,
    skipped: contentWritten ? skipped : [...roles, ...skipped],
    contentWritten,
  };
}

const BUNDLE_ROLES: readonly string[] = ["viewer", "contributor", "admin"];

/** Roles from a zip: given back to people who are members here; the rest listed. */
function rolesFrom(picked: ManifestChoice, installMembers: ReadonlySet<string>) {
  const roles: { email: string; role: BundleRole }[] = [];
  const skipped: { email: string; role: string }[] = [];
  for (const m of picked.members) {
    const email = normaliseEmail(m.email);
    if (email && BUNDLE_ROLES.includes(m.role) && installMembers.has(email)) roles.push({ email, role: m.role as BundleRole });
    else skipped.push({ email: email ?? m.email, role: m.role });
  }
  return { roles, skipped };
}

/**
 * Restores the skills bank from a download (D137, D-S11): a new skills bank
 * where every skill is a draft and nothing is published, so nothing reaches
 * anyone's AI until an admin of the bank approves it. A skill with an open
 * draft in the zip comes back as that draft; any other as its published
 * files. Refused when the install has a skills bank (one per install). Its
 * generated files are written anew; the zip's are left out.
 */
async function restoreSkillsBank(deps: ExportDeps & SkillsDeps, ctx: CallContext, archive: RestoreArchive, picked: ManifestChoice, exportedAt: string, acting: Acting): Promise<Restored> {
  const settings = deps.settings;
  if (!settings) throw refuse("This install can't keep settings, so it can't have a skills bank.");
  if (await bankOf(deps, ctx)) throw refuse("Nothing was restored. This 10x Wiki already has a skills bank, and an install has one only.");
  const prefix = `${picked.folder}/`;
  const mine = archive.files.filter((f) => f.path.startsWith(prefix)).map((f) => ({ ...f, rel: f.path.slice(prefix.length) }));
  const problems: string[] = [];
  const wanted: { path: string; rel: string; name: string; file: string; draft: boolean }[] = [];
  for (const f of mine) {
    if (SKILLS_GENERATED.includes(f.rel)) continue; // written anew
    const draft = f.rel.startsWith(DRAFTS_DIR);
    const name = skillOf(f.rel, draft ? DRAFTS_DIR : SKILLS_DIR);
    const file = name ? f.rel.slice((draft ? draftDir(name) : publishedDir(name)).length) : "";
    const bad = !name ? "isn't a skill's file" : nameProblem(name) ?? (draft && file === REVIEW_FILE ? null : skillFileProblem(file));
    if (bad) problems.push(`${f.path}: ${bad}`);
    else if (f.size > MAX_SKILL_FILE_BYTES) problems.push(`${f.path}: too large (${Math.ceil(f.size / 1024)} KB).`);
    else wanted.push({ path: f.path, rel: f.rel, name: name!, file, draft });
  }
  if (wanted.length > RESTORE_LIMITS.files) problems.push(`The skills bank has ${wanted.length} files; a restore takes at most ${RESTORE_LIMITS.files}.`);
  if (problems.length) throw refuse(`Nothing was restored. This zip has files that can't be restored:\n- ${problems.slice(0, 20).join("\n- ")}${problems.length > 20 ? `\n- and ${problems.length - 20} more` : ""}`);
  // Each skill once: its draft if the zip has one, its published files if not.
  const drafted = new Set(wanted.filter((w) => w.draft).map((w) => w.name));
  const edits: PageEdit[] = [];
  for (const w of wanted) {
    if (!w.draft && drafted.has(w.name)) continue;
    const content = await readText(archive, w.path);
    const encoding = encodingProblem(content);
    if (encoding) throw refuse(`Nothing was restored. ${w.path}: ${encoding}`);
    edits.push({ path: `${draftDir(w.name)}${w.file}`, content, baseRevision: null });
  }
  const skills = new Set(wanted.map((w) => w.name)).size;
  const installMembers = new Set((await deps.permissions.listMembers(ctx, INSTALL).catch(refusalFrom)).map((m) => m.email));
  const { roles, skipped } = rolesFrom(picked, installMembers);
  const restoredOn = now(deps);
  const bundle = await deps.coordination
    .withBundleLock(MAKING, async () => {
      if (skillsBankOf(await settings.all(ctx))) throw refuse("Nothing was restored. This 10x Wiki already has a skills bank, and an install has one only.");
      const taken = await deps.storage.listBundles(ctx);
      const name = freeName(picked.name, taken, restoredOn);
      const made = await audited(deps, ctx, { action: "restored", subject: null, scope: INSTALL, bundleName: name, personal: false, role: null }, () =>
        deps.storage.createBundle(ctx, { name, description: picked.description, audience: picked.audience, kind: "skills" }),
      );
      await settings.set(ctx, SKILLS_BANK_KEY, made.id);
      return made;
    })
    .catch(refusalFrom);
  deps.rememberSkillsBank?.(bundle.id);
  const day = /^\d{4}-\d{2}-\d{2}/.exec(exportedAt)?.[0] ?? null;
  const contentWritten = edits.length
    ? await deps.coordination
        .withBundleLock(bundle.id, () =>
          writeSkillsChange(deps, ctx, bundle.id, edits, { kind: "restore", summary: `restore: from a download${day ? ` of ${day}` : ""}`, acting, detail: `${skills} skill${skills === 1 ? "" : "s"} restored as drafts; none published`, rows: [] }),
        )
        .then(
          () => true,
          () => false,
        )
    : true;
  const given: { email: string; role: BundleRole }[] = [];
  if (contentWritten) {
    for (const r of roles) {
      await audited(deps, ctx, { action: "bundle_role", subject: r.email, scope: bundle.id, bundleName: bundle.name, personal: false, role: r.role }, () => deps.permissions.setRole(ctx, bundle.id, r.email, r.role));
      given.push(r);
    }
    if (given.length) {
      const who = given.length <= 5 ? given.map((r) => `${r.email} as ${r.role}`).join(", ") : `${given.length} people`;
      await recordMembership(deps, ctx, bundle.id, `roles restored for ${who}`, acting).catch(() => undefined);
    }
  }
  return {
    kind: "restored",
    bundle,
    renamedFrom: bundle.name === picked.name ? null : picked.name,
    pages: 0,
    sources: 0,
    roles: given,
    skipped: contentWritten ? skipped : [...roles, ...skipped],
    contentWritten,
    skillDrafts: skills,
  };
}

async function readText(archive: RestoreArchive, path: string): Promise<string> {
  try {
    return await archive.text(path);
  } catch (error) {
    throw refuse(`Nothing was restored. ${path} couldn't be unpacked: ${error instanceof Error ? error.message : "it is damaged."}`);
  }
}
