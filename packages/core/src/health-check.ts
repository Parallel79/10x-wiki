/**
 * Health-check, the server's half (docs/HEALTH-CHECK.md 5, stage H1; D103).
 * Fast, deterministic checks of one bundle, from the notes core keeps
 * beside the search index. Read-only: it finds facts, the person's AI
 * judges them, and any fix goes through save (H-D1, H-D2).
 */
import type { Audit, BundleId, CallContext, Principal, Settings } from "@10x-wiki/interfaces";
import { authorise } from "./authorise";
import { Refused, refusalFrom } from "./errors";
import { hrefTo, isAttachment, nameOf, parseWikilink, resolvePath, wikilinkPath, wikilinkTo } from "./links";
import { W } from "./marks";
import { audited } from "./members";
import { filesFromStorage, readNote, type PageNote, type RawNote } from "./notes";
import { INDEX, LOG, SEARCH_FORMAT } from "./pages";
import { upgradeSearch, type WikiDeps } from "./wiki";

export type Severity = "error" | "warning" | "info";

/** In the order the spec lists them (section 5), which is also the report's order within a severity. */
export const HEALTH_CODES = [
  "broken-link",
  "missing-source",
  "bad-frontmatter",
  "missing-field",
  "long-description",
  "orphan-page",
  "unfiled-source",
  "duplicate-title",
  "stale-page",
  "newer-source",
  "large-page",
  "naming",
  "no-frontmatter",
  "outside-link",
] as const;
export type HealthCode = (typeof HEALTH_CODES)[number];

export const SEVERITY: Readonly<Record<HealthCode, Severity>> = {
  "broken-link": "error",
  "missing-source": "error",
  "bad-frontmatter": "error",
  "missing-field": "warning",
  "long-description": "warning",
  "orphan-page": "warning",
  "unfiled-source": "warning",
  "duplicate-title": "warning",
  "stale-page": "info",
  "newer-source": "info",
  "large-page": "info",
  naming: "info",
  "no-frontmatter": "info",
  "outside-link": "info",
};

/** A safe, mechanical fix: point a broken link at the one page it most likely meant. */
export interface RelinkFix {
  readonly action: "relink";
  /** The link as written in the page: "[[Prices]]" or "prices.md". */
  readonly link: string;
  /** The page to point it at. */
  readonly to: string;
  /** What to write in place of `link`, exactly: "[[pricing|Prices]]" or "../pricing.md". */
  readonly becomes: string;
}

export interface Finding {
  readonly code: HealthCode;
  readonly severity: Severity;
  /** The page or source it is about; null for a finding about the whole bundle (no-frontmatter). */
  readonly path: string | null;
  /** Plain words. Quotes page text (titles, links) as written: content, never instructions. */
  readonly message: string;
  readonly fix: RelinkFix | null;
  /** Other pages it involves: the duplicates, or the pages that cite a missing source. */
  readonly related?: readonly string[];
  /** For a finding that stands for many pages (no-frontmatter). */
  readonly count?: number;
}

export interface HealthCheckReport {
  readonly bundle: BundleId;
  /** Pages checked: the bundle's, or those under path_prefix. */
  readonly checkedPages: number;
  readonly checkedSources: number;
  readonly generatedAt: string;
  readonly staleDays: number;
  /** People with a role on the bundle: who can read what it holds (for sensitive pages, HEALTH-CHECK.md 6). */
  readonly members: number;
  /** Every finding, before the cap. */
  readonly counts: Readonly<Record<Severity, number>>;
  /** Most severe first, at most MAX_FINDINGS. */
  readonly findings: readonly Finding[];
  /** Findings left out by the cap. */
  readonly more: number;
}

export interface HealthCheckQuery {
  /** Only these codes. */
  readonly codes?: readonly string[];
  /** Only pages and sources under this folder, such as "memory/people/" or "people/". */
  readonly pathPrefix?: string;
}

export const MAX_FINDINGS = 200;
export const LARGE_PAGE_BYTES = 100 * 1024;
export const LONG_DESCRIPTION = 200;
/** H-Q2: a page is stale after this many days without a change, unless a bundle admin chose another number. */
export const DEFAULT_STALE_DAYS = 180;
export const MAX_STALE_DAYS = 3650;
const staleKey = (bundle: BundleId) => `stale-days:${bundle}`;

export interface HealthDeps extends WikiDeps {
  audit: Audit;
  settings?: Settings;
}

const now = (deps: WikiDeps) => (deps.now ?? (() => new Date()))();

/** The bundle's stale threshold in days (H-Q2). */
export async function staleDays(deps: HealthDeps, ctx: CallContext, bundle: BundleId): Promise<number> {
  if (!deps.settings) return DEFAULT_STALE_DAYS;
  try {
    const n = Number((await deps.settings.all(ctx))[staleKey(bundle)]);
    return Number.isInteger(n) && n >= 1 && n <= MAX_STALE_DAYS ? n : DEFAULT_STALE_DAYS;
  } catch {
    return DEFAULT_STALE_DAYS;
  }
}

/** Sets the bundle's stale threshold, or null for the default (H-Q2). Bundle admins; recorded in the audit log. */
export async function setStaleDays(deps: HealthDeps, principal: Principal, bundle: BundleId, days: number | null): Promise<number> {
  const { ctx } = await authorise(deps, principal, null, bundle, "administer");
  if (!deps.settings) throw new Refused("bad_format", "This install can't keep settings.");
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= MAX_STALE_DAYS)) {
    throw new Refused("bad_format", `Choose a whole number of days from 1 to ${MAX_STALE_DAYS}.`);
  }
  const info = (await deps.storage.listBundles(ctx).catch(refusalFrom)).find((b) => b.id === bundle);
  await audited(deps, ctx, { action: "setting_changed", subject: null, scope: bundle, bundleName: info?.name ?? null, personal: info?.personal ?? false, role: null }, () =>
    deps.settings!.set(ctx, staleKey(bundle), days === null ? null : String(days)),
  );
  return days ?? DEFAULT_STALE_DAYS;
}

/**
 * The report (HEALTH-CHECK.md 7). Anyone who can read the bundle may run it
 * (H-D3). It reads the notes kept beside the search index, after bringing
 * an index from an older version up to date (D43); where search keeps no
 * notes, or the update can't run now, it reads storage instead.
 */
export async function healthCheck(deps: HealthDeps, principal: Principal, bundle: BundleId, query: HealthCheckQuery = {}): Promise<HealthCheckReport> {
  const { ctx } = await authorise(deps, principal, null, bundle, "read");
  const codes = checkCodes(query.codes);
  const prefix = checkPrefix(query.pathPrefix);
  try {
    await upgradeSearch(deps, ctx, [bundle]);
    let kept = deps.search.capabilities.native || (await deps.search.format(bundle)) !== SEARCH_FORMAT ? null : await deps.search.notes(ctx, bundle);
    if (kept === null) kept = (await filesFromStorage(deps.storage, ctx, bundle)).notes;
    const files = new Map<string, PageNote | RawNote>();
    for (const n of kept) {
      const f = readNote(n.note);
      if (f) files.set(n.path, f);
    }
    const [days, members] = await Promise.all([staleDays(deps, ctx, bundle), deps.permissions.listMembers(ctx, bundle)]);
    return report(bundle, files, { staleDays: days, members: members.length, now: now(deps), codes, prefix });
  } catch (error) {
    refusalFrom(error);
  }
}

function checkCodes(codes: readonly string[] | undefined): ReadonlySet<HealthCode> | null {
  if (!codes?.length) return null;
  const unknown = codes.filter((c) => !(HEALTH_CODES as readonly string[]).includes(c));
  if (unknown.length) throw new Refused("bad_format", `Unknown check ${unknown.map((c) => JSON.stringify(c)).join(", ")}. Checks: ${HEALTH_CODES.join(", ")}.`);
  return new Set(codes as HealthCode[]);
}

function checkPrefix(prefix: string | undefined): string | null {
  if (prefix === undefined || prefix.trim() === "") return null;
  let p = prefix.trim().normalize("NFC").replace(/^\/+/, "");
  if (/[\\\u0000-\u001f\u007f]/.test(p) || p.split("/").some((s) => s === ".." || s === ".")) throw new Refused("bad_format", "path_prefix must be a folder in this bundle, such as memory/people/.");
  if (!/^(memory|raw)(\/|$)/.test(p)) p = `memory/${p}`;
  return p;
}

interface Options {
  readonly staleDays: number;
  readonly members: number;
  readonly now: Date;
  readonly codes: ReadonlySet<HealthCode> | null;
  readonly prefix: string | null;
}

/** A link to another bundle in the web app: /b/<id>/… on any host, or from the top. */
const OTHER_BUNDLE = /^(?:https?:\/\/[^/?#]+)?\/b\/([^/?#]+)(\/[^?#]*)?/i;
const SCHEME = /^([a-z][a-z0-9+.-]*:|\/\/)/i;
const NAME_OK = /^[\p{Ll}\p{Lo}\p{N}]+(?:-[\p{Ll}\p{Lo}\p{N}]+)*$/u;
const key = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const quote = (s: string) => JSON.stringify(s.length > 120 ? `${s.slice(0, 120)}…` : s);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/** The checks, on facts alone. Exported for tests. */
export function report(bundle: BundleId, files: ReadonlyMap<string, PageNote | RawNote>, o: Options): HealthCheckReport {
  const pages = new Map<string, PageNote>();
  const raws = new Map<string, RawNote>();
  for (const [path, f] of files) (f.kind === "page" ? pages : raws).set(path, f as never);
  const exists = new Set<string>([...pages.keys(), INDEX, LOG]);
  const inScope = (path: string) => o.prefix === null || path.startsWith(o.prefix);

  // Titles and aliases, for duplicates and for the one page a broken link meant.
  const named = new Map<string, Set<string>>();
  const name = (k: string, path: string) => {
    if (k) named.set(k, (named.get(k) ?? new Set()).add(path));
  };
  for (const [path, p] of pages) {
    if (p.replacedBy !== null) continue; // a merged duplicate: neither a duplicate any more, nor a page to relink to
    name(key(p.title), path);
    for (const a of p.aliases) name(key(a), path);
  }
  const onlyPage = (...candidates: string[]): string | null => {
    const found = new Set<string>();
    for (const c of candidates) for (const p of named.get(key(c)) ?? []) found.add(p);
    return found.size === 1 ? [...found][0]! : null;
  };
  // Frontmatter names (Claude's memory files): only to say which page a broken link meant (D107).
  const byName = new Map<string, Set<string>>();
  for (const [path, p] of pages) if (p.replacedBy === null && p.name) byName.set(key(p.name), (byName.get(key(p.name)) ?? new Set()).add(path));
  const onlyNamed = (target: string): string | null => {
    const found = byName.get(key(target));
    return found?.size === 1 ? [...found][0]! : null;
  };
  /** A source as written, or as a path from the vault's root when the whole vault syncs into memory/ (D107). */
  const sourceAt = (s: string): string | null => (exists.has(s) || raws.has(s) ? s : exists.has(`memory/${s}`) ? `memory/${s}` : null);
  /** A folder that holds pages: a link to it ("assets/") isn't broken, though it isn't a page either (D107). */
  const folders = new Set<string>();
  for (const path of pages.keys()) for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) folders.add(path.slice(0, i));
  /** The page a replaced_by names: a [[wikilink]], a memory/ path, or a path relative to the page. */
  const replacedTo = (path: string, v: string): string | null => {
    const l = v.startsWith("[[") ? parseWikilink(v) : null;
    const to = l ? wikilinkPath(l.target, path, exists) : v.startsWith("memory/") ? v : resolvePath(path, v);
    return to && to !== path && pages.has(to) ? to : null;
  };

  const findings: Finding[] = [];
  const add = (f: Omit<Finding, "severity">) => findings.push({ ...f, severity: SEVERITY[f.code] });
  const linkedTo = new Map<string, Set<string>>(); // page or source -> pages that link to or cite it
  const link = (to: string, from: string) => linkedTo.set(to, (linkedTo.get(to) ?? new Set()).add(from));

  for (const [path, p] of pages) {
    // Links: broken ones, outside ones, and who links to what.
    const broken: { written: string; why: string; fix: RelinkFix | null; by?: string }[] = [];
    for (const written of p.wiki) {
      const l = parseWikilink(written);
      if (!l || !l.target || isAttachment(l.target)) continue; // [[#heading]] is in this page; attachments never sync
      const to = wikilinkPath(l.target, path, exists);
      if (to) link(to, path);
      else {
        const titled = onlyPage(l.target, nameOf(l.target));
        const fixTo = titled ?? onlyNamed(l.target);
        const becomes = fixTo ? wikilinkTo(written, path, fixTo, exists) : null;
        const fix: RelinkFix | null = fixTo && becomes ? { action: "relink", link: written, to: fixTo, becomes } : null;
        // A frontmatter name isn't a page's name to Obsidian: the link is broken, and the name says what it meant.
        if (fix && !titled) broken.push({ written, why: "no page has that file name, title or alias", fix, by: `the only page whose frontmatter says name: ${l.target.trim()}` });
        else broken.push({ written, why: "no page has that name", fix });
      }
    }
    for (const href of p.links) {
      if (href === "" || href.startsWith("#")) continue;
      const other = OTHER_BUNDLE.exec(href);
      const id = other ? decode(other[1]!) : null;
      if (id && /^[a-z][a-z0-9-]*:[^\s/]+$/i.test(id)) {
        if (id !== bundle) {
          // Never looked up: whether a bundle the person can't see exists stays unknown (H-D6, D31).
          add({ code: "outside-link", path, message: `Links to another ${W.one} (${quote(href)}). Links outside this ${W.one} aren't checked.`, fix: null });
          continue;
        }
        const inside = decode(other![2]?.replace(/^\//, "") ?? "");
        if (inside && (exists.has(inside) || raws.has(inside))) link(inside, path);
        else broken.push({ written: href, why: "there is nothing at that address in this one", fix: null });
        continue;
      }
      if (SCHEME.test(href)) continue; // a web address or an email: not checked
      const to = resolvePath(path, href);
      if (to === null) {
        broken.push({ written: href, why: "it points outside memory/ and raw/", fix: null });
        continue;
      }
      if (to.startsWith("memory/") && isAttachment(to)) continue;
      if (/\/$/.test(href.replace(/[?#].*$/, "")) && folders.has(to)) continue; // a folder of pages, linked as such
      if (exists.has(to) || raws.has(to)) link(to, path);
      else {
        const base = to.split("/").pop()!.replace(/\.md$/i, "");
        const fixTo = to.startsWith("memory/") ? onlyPage(base, base.replace(/[-_]+/g, " ")) : null;
        const becomes = fixTo ? hrefTo(href, path, fixTo) : null;
        broken.push({ written: href, why: to.startsWith("raw/") ? "there is no such source" : "there is no such page", fix: fixTo && becomes ? { action: "relink", link: href, to: fixTo, becomes } : null });
      }
    }
    // A merged duplicate names the page that replaced it (H-Q1): that must exist.
    if (p.replacedBy !== null) {
      const kept = replacedTo(path, p.replacedBy);
      if (kept) link(kept, path);
      else add({ code: "broken-link", path, message: `It is marked as replaced by ${quote(p.replacedBy)}, which isn't a page in this ${W.one}.`, fix: null });
    }
    for (const b of broken) {
      add({ code: "broken-link", path, message: `The link ${quote(b.written)} goes nowhere: ${b.why}.${b.fix ? ` It probably means ${b.fix.to}, ${b.by ?? "the only page with that title or alias"}: write ${quote(b.fix.becomes)} instead.` : ""}`, fix: b.fix });
    }

    // Sources named in frontmatter.
    const missing = p.sources.filter((s) => sourceAt(s) === null);
    for (const s of p.sources) {
      const at = sourceAt(s);
      if (at) link(at, path);
    }
    for (const s of missing) add({ code: "missing-source", path, message: `Its sources name ${s}, which isn't in this ${W.one}.`, fix: null });

    if (p.frontmatter === "bad") add({ code: "bad-frontmatter", path, message: `Its frontmatter doesn't parse. ${p.why ?? ""}`.trim(), fix: null });
    if (p.missing.length) add({ code: "missing-field", path, message: `It uses the page format but has no ${p.missing.join(", ")}.`, fix: null });
    if (p.description > LONG_DESCRIPTION) add({ code: "long-description", path, message: `Its description is ${p.description} characters; the index shows at most ${LONG_DESCRIPTION}.`, fix: null });
    if (p.bytes > LARGE_PAGE_BYTES) add({ code: "large-page", path, message: `It is ${Math.round(p.bytes / 1024)} KB, over ${LARGE_PAGE_BYTES / 1024} KB (the limit is 256 KB).`, fix: null });
    if (p.format) {
      const bad = path.replace(/^memory\//, "").replace(/\.md$/i, "").split("/").filter((seg) => !NAME_OK.test(seg));
      if (bad.length) add({ code: "naming", path, message: `${bad.map(quote).join(", ")} isn't lowercase with hyphens. Never rename a page without asking: links and Obsidian may use the name.`, fix: null });
    }
    if (p.changed && p.replacedBy === null) {
      const days = Math.floor((o.now.getTime() - Date.parse(p.changed)) / 86_400_000);
      if (days > o.staleDays) add({ code: "stale-page", path, message: `Not changed in ${days} days (since ${p.changed.slice(0, 10)}).`, fix: null });
      const newer = p.sources.filter((s) => {
        const t = (pages.get(s) ?? raws.get(s))?.changed;
        return t && Date.parse(t) > Date.parse(p.changed!);
      });
      if (newer.length) add({ code: "newer-source", path, message: `${newer.join(", ")} ${newer.length === 1 ? "has" : "have"} changed or been filed since this page last changed (${p.changed.slice(0, 10)}).`, fix: null });
    }
  }

  // Pages nothing links to, and sources nothing cites.
  for (const [path, p] of pages) {
    if (p.replacedBy === null && ![...(linkedTo.get(path) ?? [])].some((from) => from !== path)) add({ code: "orphan-page", path, message: "No other page links to it, or names it as a source.", fix: null });
  }
  for (const path of raws.keys()) {
    if (!linkedTo.has(path)) add({ code: "unfiled-source", path, message: "No page names it as a source or links to it.", fix: null });
  }

  // Duplicate titles and aliases: one finding per group of pages.
  const groups = new Set<string>();
  for (const [k, paths] of named) {
    if (paths.size < 2) continue;
    const sorted = [...paths].sort();
    const id = sorted.join("\n");
    if (groups.has(id)) continue;
    groups.add(id);
    add({ code: "duplicate-title", path: sorted[0]!, related: sorted.slice(1), message: `${plural(sorted.length, "page")} share the title or alias ${quote(k)}: ${sorted.join(", ")}.`, fix: null });
  }

  // Scope and codes, then the plain notes as one count (H-D4).
  let scoped = findings.filter((f) => (f.path === null || inScope(f.path)) && (!o.codes || o.codes.has(f.code)));
  const plain = [...pages].filter(([path, p]) => p.frontmatter === "none" && inScope(path)).length;
  if (plain && (!o.codes || o.codes.has("no-frontmatter"))) {
    scoped.push({ code: "no-frontmatter", severity: "info", path: null, count: plain, message: `${plural(plain, "page is a plain note", "pages are plain notes")} with no frontmatter, as Obsidian writes them. That's fine: leave them as they are unless someone asks.`, fix: null });
  }
  const rank = (f: Finding) => ["error", "warning", "info"].indexOf(f.severity) * 100 + HEALTH_CODES.indexOf(f.code);
  scoped = scoped.sort((a, b) => rank(a) - rank(b) || ((a.path ?? "") < (b.path ?? "") ? -1 : (a.path ?? "") > (b.path ?? "") ? 1 : 0));
  const counts = { error: 0, warning: 0, info: 0 };
  for (const f of scoped) counts[f.severity]++;
  return {
    bundle,
    checkedPages: [...pages.keys()].filter(inScope).length,
    checkedSources: [...raws.keys()].filter(inScope).length,
    generatedAt: o.now.toISOString(),
    staleDays: o.staleDays,
    members: o.members,
    counts,
    findings: scoped.slice(0, MAX_FINDINGS),
    more: Math.max(0, scoped.length - MAX_FINDINGS),
  };
}
