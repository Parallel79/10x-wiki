/**
 * The doctor (S8): Admin → Health. Install admins only.
 *
 * Core runs the checks it can make through the interfaces (the member
 * registry answers, storage takes a test save, the last download's age, the
 * version against the newest release) and the host's checks (secrets, the
 * sign-in provider, KV, Durable Objects), which reach Cloudflare and are
 * passed in. Every result is in plain words with a fix. A check that throws
 * becomes a failure, never an error page: the doctor must work when things
 * are broken.
 */
import { INSTALL, type CallContext, type Principal } from "@10x-wiki/interfaces";
import { refusalFrom } from "./errors";
import { lastDownload, REMIND_AFTER_DAYS, type ExportDeps } from "./export";
import { requireInstallAdmin } from "./members";
import { W } from "./marks";
import { isStuck, shownPath } from "./pages";
import type { SkillsDeps } from "./skills";

export type HealthStatus = "ok" | "warn" | "fail" | "skipped";

export interface CheckResult {
  readonly status: HealthStatus;
  /** What was found, in plain words. */
  readonly detail: string;
  /** What to do about it; null when there's nothing to do. */
  readonly fix?: string | null;
  /** A page in the app or a Cloudflare page that holds the fix. */
  readonly fixLink?: { readonly label: string; readonly href: string } | null;
}

export interface HostCheck {
  readonly id: string;
  readonly title: string;
  run(): Promise<CheckResult>;
}

export interface HealthItem extends CheckResult {
  readonly id: string;
  readonly title: string;
  readonly fix: string | null;
  readonly fixLink: { readonly label: string; readonly href: string } | null;
}

export interface HealthInput {
  /** The host's checks, already wrapped with their own time limits. */
  readonly host: readonly HostCheck[];
  /** The newest released version, or null if it couldn't be found out. */
  latestVersion(): Promise<string | null>;
  /** Where an install admin applies an update; null if this install has no installer address. */
  readonly updateLink: string | null;
  /** Built by Cloudflare from a Git repository: updates come from Sync fork on GitHub (docs/archive/QUICK-INSTALL.md Q3). */
  readonly fromGit?: boolean;
}

export interface HealthReport {
  readonly version: string;
  readonly latest: string | null;
  readonly checkedAt: string;
  readonly items: readonly HealthItem[];
  /** The worst status among the items. */
  readonly overall: HealthStatus;
}

const DAY = 24 * 3600 * 1000;
const RANK: Record<HealthStatus, number> = { ok: 0, skipped: 1, warn: 2, fail: 3 };
const LATER = "If it keeps failing, Cloudflare may be having trouble: check cloudflarestatus.com, then try again later.";

export async function health(deps: ExportDeps & Pick<SkillsDeps, "skillsBank" | "settings">, principal: Principal, input: HealthInput): Promise<HealthReport> {
  const ctx = await requireInstallAdmin(deps, principal);
  const now = (deps.now ?? (() => new Date()))();
  let latest: string | null = null;
  const core: HostCheck[] = [
    { id: "registry", title: "Member list", run: () => registry(deps, ctx) },
    { id: "storage", title: "Storage test save", run: () => storage(deps, ctx) },
    { id: "download", title: "Last download", run: () => download(deps, principal, now) },
    { id: "names", title: "File names", run: () => names(deps, ctx) },
    ...(deps.skillsBank ? [{ id: "skills", title: "Skills bank", run: () => skillsBank(deps, ctx) }] : []),
    {
      id: "version",
      title: "Version",
      run: async () => {
        latest = await input.latestVersion().catch(() => null);
        return version(deps.version, latest, input.updateLink, input.fromGit === true);
      },
    },
  ];
  const all = [...input.host, ...core];
  const items = await Promise.all(all.map((c) => runOne(c)));
  const overall = items.reduce<HealthStatus>((w, i) => (RANK[i.status] > RANK[w] ? i.status : w), "ok");
  return { version: deps.version, latest, checkedAt: now.toISOString(), items, overall };
}

async function runOne(c: HostCheck): Promise<HealthItem> {
  try {
    const r = await c.run();
    return { id: c.id, title: c.title, status: r.status, detail: r.detail, fix: r.fix ?? null, fixLink: r.fixLink ?? null };
  } catch {
    return { id: c.id, title: c.title, status: "fail", detail: "This check couldn't run.", fix: LATER, fixLink: null };
  }
}

async function registry(deps: ExportDeps, ctx: CallContext): Promise<CheckResult> {
  try {
    const members = await deps.permissions.listMembers(ctx, INSTALL);
    const admins = members.filter((m) => m.role === "admin").length;
    if (admins === 0) return { status: "fail", detail: "The member list has no install admin.", fix: "Ask Parallel79 for help: nobody can manage this 10x Wiki." };
    return { status: "ok", detail: `The member list answers: ${members.length} member${members.length === 1 ? "" : "s"}, ${admins} install admin${admins === 1 ? "" : "s"}.` };
  } catch {
    return { status: "fail", detail: "The member list (a Durable Object) didn't answer.", fix: LATER };
  }
}

async function storage(deps: ExportDeps, ctx: CallContext): Promise<CheckResult> {
  try {
    await deps.storage.selfTest(ctx);
    return { status: "ok", detail: "Storage saved a test file and gave it back." };
  } catch (error) {
    const why = error instanceof Error && error.message ? ` (${error.message})` : "";
    return { status: "fail", detail: `Storage couldn't make a test save${why}. Saving pages will fail too.`, fix: `${LATER} Download everything as soon as it works again.` };
  }
}

async function download(deps: ExportDeps, principal: Principal, now: Date): Promise<CheckResult> {
  const last = await lastDownload(deps, principal).catch(refusalFrom);
  const link = { label: "Download everything", href: "/admin/download" };
  if (!last) return { status: "warn", detail: "Nobody has downloaded a copy of everything yet. Nothing backs up the storage for you, so a download is the only copy outside Cloudflare.", fix: "Download everything now, and keep the zip somewhere safe.", fixLink: link };
  const days = Math.floor((now.getTime() - Date.parse(last.time)) / DAY);
  const when = days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  if (days >= REMIND_AFTER_DAYS) return { status: "warn", detail: `The last download was ${when}, by ${last.by}.`, fix: "Download everything now. Once a week is a good habit.", fixLink: link };
  return { status: "ok", detail: `The last download was ${when}, by ${last.by}.` };
}

/** Files saved before the path checks whose path they now refuse: nobody can open them (FIX-PLAN D-L). */
async function names(deps: ExportDeps, ctx: CallContext): Promise<CheckResult> {
  const bundles = await deps.storage.listBundles(ctx);
  const found = (await Promise.all(bundles.map(async (b) => (await deps.storage.list(ctx, b.id)).filter((f) => isStuck(f.path)).map((f) => ({ bundle: b, path: f.path }))))).flat();
  if (!found.length) return { status: "ok", detail: "Every page and source has a name people can read." };
  const shown = found.slice(0, 10).map((f) => `${f.bundle.name}: ${shownPath(f.path)}`);
  const more = found.length > 10 ? `, and ${found.length - 10} more` : "";
  const first = found[0]!;
  return {
    status: "warn",
    detail: `${found.length === 1 ? "1 file was" : `${found.length} files were`} saved before 10x Wiki checked names, and ${found.length === 1 ? "its name has" : "their names have"} hidden characters, so nobody can open ${found.length === 1 ? "it" : "them"}: ${shown.join("; ")}${more}.`,
    fix: `${W.AOne} admin of each ${W.one} can delete them: open the file from the ${W.one}'s page list, then Delete.`,
    fixLink: { label: "Open the first", href: `/b/${encodeURIComponent(first.bundle.id)}/${first.path.split("/").map(encodeURIComponent).join("/")}` },
  };
}

/** The install's one skills bank (D133, D150): the settings name a bank that exists, no other bank is marked as one, and it has an admin. */
async function skillsBank(deps: ExportDeps & Pick<SkillsDeps, "skillsBank">, ctx: CallContext): Promise<CheckResult> {
  const named = await deps.skillsBank!(ctx);
  const bundles = await deps.storage.listBundles(ctx);
  const marked = bundles.filter((b) => b.kind === "skills");
  const bank = named ? bundles.find((b) => b.id === named) : undefined;
  const link = { label: "Open Skills", href: "/skills" };
  if (!named && !marked.length) return { status: "ok", detail: "This 10x Wiki has no skills bank. Make one from Skills when your company wants to share skills." };
  if (!named || !bank) {
    return {
      status: "fail",
      detail: named ? "The settings name a skills bank that no longer exists, so nobody's AI gets company skills." : `${marked.map((b) => b.name).join(", ")} ${marked.length === 1 ? "is" : "are"} marked as a skills bank, but the settings name none, so nobody's AI gets company skills.`,
      fix: "Ask Parallel79 for help: the settings must name the one skills bank.",
    };
  }
  const others = marked.filter((b) => b.id !== bank.id);
  if (others.length) {
    return {
      status: "warn",
      detail: `${bank.name} is the skills bank. ${others.map((b) => b.name).join(", ")} ${others.length === 1 ? "is" : "are"} also marked as one and ${others.length === 1 ? "is" : "are"} not used.`,
      fix: `Move anything worth keeping into ${bank.name} as drafts. Nothing reads the others.`,
      fixLink: link,
    };
  }
  const admins = (await deps.permissions.listMembers(ctx, bank.id)).filter((m) => m.role === "admin").length;
  if (!admins) {
    return {
      status: "warn",
      detail: `${bank.name} has no admin, so nobody can publish, roll back or retire a skill.`,
      fix: "Give someone Admin on the skills bank.",
      fixLink: { label: "Skills bank members", href: `/b/${encodeURIComponent(bank.id)}/members` },
    };
  }
  return { status: "ok", detail: `${bank.name} is the skills bank, with ${admins} admin${admins === 1 ? "" : "s"}.`, fixLink: null };
}

export function version(current: string, latest: string | null, updateLink: string | null, fromGit = false): CheckResult {
  if (latest === null && updateLink === null && fromGit) {
    return {
      status: "skipped",
      detail: `This is version ${current}. Cloudflare builds it from your copy of the 10x Wiki repository on GitHub.`,
      fix: `To update: open your copy on GitHub and press Sync fork. Cloudflare builds and deploys it by itself, and it keeps every ${W.one}, member and setting.`,
    };
  }
  if (latest === null && updateLink === null) {
    return { status: "skipped", detail: `This is version ${current}. It wasn't deployed by the installer, so it can't look up newer versions.`, fix: "Update it the way it was deployed (wrangler deploy from the repository)." };
  }
  if (latest === null) return { status: "skipped", detail: `This is version ${current}. The newest version couldn't be looked up just now.`, fix: "Try again later. Nothing is wrong with this 10x Wiki." };
  if (compareVersions(latest, current) > 0) {
    return {
      status: "warn",
      detail: `This is version ${current}. Version ${latest} is out.`,
      fix: updateLink ? `Update: it keeps every ${W.one}, member and setting.` : "Ask whoever installed this 10x Wiki to update it.",
      fixLink: updateLink ? { label: `Update to ${latest}`, href: updateLink } : null,
    };
  }
  return { status: "ok", detail: `This is version ${current}, the newest.` };
}

/** -1, 0 or 1 for dotted versions such as 0.1.0 and 0.10.2. Anything that isn't one compares as 0.0.0. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => (/^\d+(\.\d+){0,3}$/.test(v) ? v.split(".").map(Number) : [0]);
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

export interface UpdateNotice {
  readonly current: string;
  readonly latest: string;
  readonly link: string | null;
}

/** The "a newer version exists" line for install admins; null for everyone else, or when up to date. */
export async function updateNotice(deps: ExportDeps, principal: Principal, latest: string | null, link: string | null): Promise<UpdateNotice | null> {
  await requireInstallAdmin(deps, principal);
  if (latest === null || compareVersions(latest, deps.version) <= 0) return null;
  return { current: deps.version, latest, link };
}
