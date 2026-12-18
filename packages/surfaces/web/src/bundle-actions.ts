/**
 * A bundle's edit and admin actions (S6): edit, new page, delete, history,
 * undo, remove a source, members.
 *
 * Every change is a core call: editPage, createPage and deletePage go
 * through save, undo and removeSource through the write path, members
 * through core's member functions. A GET that shows a form first asks core's
 * role table whether the person may use it, so they never see a form core
 * would refuse; the POST is refused by core in any case.
 */
import { INDEX, isPage, isRaw, isStuck, LOG, readFrontmatter, Refused, splitPage, titleOf, type BundleId, type BundleRole, type BundleSummary } from "@10x-wiki/core";
import { actionsFor, field, indexOf, pagesIn, readableSummary, summaryOf, titlesOf, type Ctx } from "./context";
import * as forms from "./forms";
import * as health from "./bundle-health";
import { bundleHref, trusted, W } from "./html";
import { renderMarkdown } from "./markdown";
import { editablePage, renderPage } from "./page-view";
import { fragment, page, redirect, securityHeaders } from "./respond";
import { levelItems, validFolder } from "./shell";
import * as views from "./views";

export type Action = "edit" | "new" | "delete" | "history" | "undo" | "remove" | "members" | "tree" | "health" | "folder";
export const ACTIONS: ReadonlySet<string> = new Set<Action>(["edit", "new", "delete", "history", "undo", "remove", "members", "tree", "health", "folder"]);
export const POST_ACTIONS: ReadonlySet<string> = new Set<Action>(["edit", "new", "delete", "undo", "remove", "members", "health", "folder"]);

const WEB = { trigger: "web" } as const;
/** A page body from the editor, JSON-encoded so its line endings arrive as they were. */
const MAX_BODY = 1_000_000;

export async function route(ctx: Ctx, bundle: BundleId, action: Action, path: string, known: (b: BundleSummary) => void): Promise<Response> {
  if (ctx.post && !POST_ACTIONS.has(action)) return page(405, "Not allowed", views.notFound(), ctx.frame, new Headers({ allow: "GET" }));
  switch (action) {
    case "edit":
      return edit(ctx, bundle, path, known);
    case "new":
      return newPage(ctx, bundle, known);
    case "delete":
      return deletePage(ctx, bundle, path, known);
    case "history":
      return history(ctx, bundle, known);
    case "undo":
      return undo(ctx, bundle, path, known);
    case "remove":
      return removeSource(ctx, bundle, path, known);
    case "members":
      return members(ctx, bundle);
    case "tree":
      return tree(ctx, bundle, path);
    case "folder":
      return newFolder(ctx, bundle, path, known);
    case "health":
      if (path) throw new Refused("not_found", "No such page.");
      return health.route(ctx, bundle, known);
  }
}

// ── Tree (UI-SPEC 2.2, answer 3) ─────────────────────────────────────────

/**
 * GET /b/<bundle>/tree?folder=<path>[&after=<n>]: one level of the left
 * panel's tree, as <li> items. Read-only. The level comes from the
 * bundle's index, read through core, so core authorises it like any read:
 * a bundle that doesn't exist and one the person has no role on get the
 * same refusal (A4). Malformed input gets the same answer for every bundle.
 */
async function tree(ctx: Ctx, bundle: BundleId, path: string): Promise<Response> {
  const folder = ctx.url.searchParams.get("folder") ?? "";
  const afterText = ctx.url.searchParams.get("after") ?? "0";
  const after = /^\d{1,6}$/.test(afterText) ? Number(afterText) : -1;
  if (path || after < 0 || !validFolder(folder)) return page(404, "Not found", views.notFound(), ctx.frame);
  const [index, kept] = await Promise.all([indexOf(ctx, bundle), ctx.app.core.folders(ctx.app.principal, bundle)]);
  return fragment(levelItems(bundle, index, folder, null, after, kept), ctx.frame.terms);
}

// ── New folder (D174) ─────────────────────────────────────────────────────

export interface FolderAnswer {
  readonly state: "created" | "bad_format" | "read_only" | "no_access" | "locked" | "unavailable";
  /** The new folder's path under memory/, after created. */
  readonly folder?: string;
  /** Core's own words, for a refusal. */
  readonly message?: string;
}

function folderJson(status: number, body: FolderAnswer): Response {
  const h = securityHeaders();
  h.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers: h });
}

/**
 * POST /b/<bundle>/folder: New folder in the left panel (UI-SPEC 2.2).
 * Fields: csrf, parent (the folder it goes in, "" for the top) and name.
 * Core makes the folder with its `.keep` and checks the name again. The
 * shell script asks with Accept: application/json and gets a short answer;
 * any other POST gets the bundle view, or the usual refusal page. GET is 405.
 */
async function newFolder(ctx: Ctx, bundle: BundleId, path: string, known: (b: BundleSummary) => void): Promise<Response> {
  if (!ctx.post || path) return page(405, "Not allowed", views.notFound(), ctx.frame, new Headers({ allow: "POST" }));
  const { app } = ctx;
  const parent = field(ctx, "parent", 300).trim();
  const name = field(ctx, "name", 80).trim();
  const folder = parent ? `${parent}/${name}` : name;
  // Malformed input is answered alike for every bundle, before core is asked.
  if (!validFolder(parent)) {
    if (ctx.json) return folderJson(400, { state: "bad_format", message: "That isn't a folder." });
    throw new Refused("bad_format", "That isn't a folder.");
  }
  if (!ctx.json) {
    await allowed(ctx, bundle, "write", known);
    await app.core.createFolder(app.principal, { bundle, folder }, WEB);
    return redirect(bundleHref(bundle));
  }
  try {
    const made = await app.core.createFolder(app.principal, { bundle, folder }, WEB);
    return folderJson(200, { state: "created", folder: made.folder });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    switch (error.code) {
      case "bad_format":
        return folderJson(400, { state: "bad_format", message: error.message.replace(/^Nothing was saved\.\s*/, "").trim() });
      case "read_only":
      case "no_access":
        return folderJson(403, { state: error.code, message: error.message });
      case "locked":
        return folderJson(409, { state: "locked", message: `Someone else is saving to this ${W.one} right now. Try again in a moment.` });
      case "unavailable":
        return folderJson(503, { state: "unavailable", message: "Storage isn't answering right now. Try again in a minute." });
      default:
        throw error;
    }
  }
}

/** The bundle, once core lets the person read it, and what they may do there. Refuses when the role table says no. */
async function allowed(ctx: Ctx, bundle: BundleId, need: "write" | "removeSource", known: (b: BundleSummary) => void): Promise<BundleSummary> {
  const b = await readableSummary(ctx, bundle);
  known(b);
  if (!actionsFor(ctx, b)[need]) {
    throw new Refused("read_only", need === "write" ? `You're a ${views.ROLE[b.role]} in ${b.name}, so you can read here but not change pages.` : `Only ${W.aOne} admin can remove a source from ${b.name}.`);
  }
  return b;
}


function bodyFrom(ctx: Ctx): string | null {
  const raw = ctx.form.get("body_json") ?? "";
  if (raw.length > MAX_BODY * 2) return null;
  try {
    const body = JSON.parse(raw) as unknown;
    return typeof body === "string" && body.length <= MAX_BODY ? body : null;
  } catch {
    return null;
  }
}

const NO_BODY: views.Banner = { kind: "warn", title: "The page text didn't arrive.", lines: ["Nothing was saved. The editor needs JavaScript; reload the page and try again."] };

// ── Edit ──────────────────────────────────────────────────────────────────

async function edit(ctx: Ctx, bundle: BundleId, path: string, known: (b: BundleSummary) => void): Promise<Response> {
  const { app } = ctx;
  if (ctx.post && ctx.json) return editAnswer(ctx, bundle, path);
  if (!editablePage(path)) {
    await readableSummary(ctx, bundle).then(known);
    throw new Refused("not_found", "Only wiki pages can be edited.");
  }
  const current = await app.core.read(app.principal, bundle, path).catch(async (e: unknown) => {
    if (e instanceof Refused && e.code === "not_found") known(await readableSummary(ctx, bundle));
    throw e;
  });
  const b = await allowed(ctx, bundle, "write", known);
  const fm = readFrontmatter(current.content);
  const shown = titleOf(path, current.content);
  const base = { bundle: b, path, pageTitle: shown.title, data: fm?.data ?? null, csrf: app.csrf };

  if (!ctx.post) {
    const parts = splitPage(current.content);
    if (!parts) return page(409, "Can't edit here", views.notAllowed("This page has no details block (frontmatter), so it can't be edited here. Ask your AI to fix the page first.", { label: "Back to the page", href: bundleHref(bundle, path) }), ctx.frame);
    // The page itself, opened in edit mode (UI-SPEC 2.3): old links and the no-script case behave the same.
    return renderPage(ctx, b, path, current, { editing: true });
  }

  const title = field(ctx, "title", 200);
  const description = field(ctx, "description", 300);
  const summary = field(ctx, "summary", 200);
  const baseRevision = field(ctx, "base", 200);
  const body = bodyFrom(ctx);
  const again = (status: number, extra: Partial<forms.EditForm>) =>
    page(status, `Edit ${shown.title}`, forms.editView({ ...base, title, description, summary, body: body ?? "", baseRevision, ...extra }, ctx.now), { ...ctx.frame, scripts: ["editor"] });
  if (body === null) return again(400, { problem: NO_BODY, body: splitPage(current.content)?.body ?? "", baseRevision: current.revision });

  try {
    const saved = await app.core.editPage(app.principal, { bundle, path, baseRevision, title, description, body, summary }, WEB);
    return redirect(`${bundleHref(bundle, path)}?done=${saved ? "saved" : "unchanged"}`);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    if (error.code === "stale") {
      // Gate A9: keep the person's text; show the version saved meanwhile; base the next save on it.
      const latest = (await app.core.changes(app.principal, { bundles: [bundle], path, since: "1970-01-01T00:00:00Z", limit: 1 })).changes[0];
      const theirsFm = readFrontmatter(current.content);
      const theirs = {
        html: trusted(renderMarkdown(theirsFm ? theirsFm.body : current.content, { bundle, path, title: shown.title, pages: pagesIn(await indexOf(ctx, bundle)) })),
        by: latest?.meta.actor ?? "someone",
        at: latest?.meta.time ?? ctx.now.toISOString(),
        trigger: latest?.meta.trigger ?? "ai",
      };
      return again(409, { theirs, baseRevision: current.revision });
    }
    if (error.code === "bad_format") return again(400, { problem: { kind: "warn", title: "Not saved.", lines: error.message.replace(/^Nothing was saved\.\s*/, "").split("\n").filter(Boolean), help: "savingAndEditing" } });
    if (error.code === "locked") return again(409, { problem: { kind: "warn", title: `Not saved. Someone else is saving to this ${W.one} right now.`, lines: ["Your text is below. Save again in a moment."], help: "savingAndEditing" } });
    if (error.code === "unavailable") return again(503, { problem: { kind: "warn", title: "Not saved. Storage isn't answering right now.", lines: ["Your text is below. Save again in a minute."] } });
    if (error.code === "not_found") return again(409, { problem: { kind: "warn", title: "Not saved. This page was deleted while you were editing.", lines: ["Your text is below. Copy it, then make a new page with it, or bring the page back with Undo in History."] } });
    throw error;
  }
}

/**
 * The edit POST's short answer for the shell script (UI-SPEC 2.4), when it
 * asks with Accept: application/json: the same route, the same checks by the
 * host, the same core call. Every refusal keeps the person's text, because
 * the text stays in their tab; this only says what happened.
 */
export type SaveState = "saved" | "unchanged" | "stale" | "read_only" | "no_access" | "bad_format" | "locked" | "unavailable" | "deleted" | "no_body";
export interface SaveAnswer {
  readonly state: SaveState;
  /** The page's revision now: the base for the next save (after saved, unchanged and stale). */
  readonly revision?: string;
  readonly at?: string;
  readonly by?: string;
  readonly trigger?: string;
  /** After stale: their version, rendered and sanitised as the page view renders it. */
  readonly theirsHtml?: string;
  /** Core's own words, for bad_format and refusals. */
  readonly message?: string;
}

function json(status: number, body: SaveAnswer): Response {
  const h = securityHeaders();
  h.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers: h });
}

async function editAnswer(ctx: Ctx, bundle: BundleId, path: string): Promise<Response> {
  const { app } = ctx;
  const body = bodyFrom(ctx);
  if (body === null) return json(400, { state: "no_body", message: NO_BODY.title });
  const baseRevision = field(ctx, "base", 200);
  if (!editablePage(path)) return json(404, { state: "deleted", message: "Only wiki pages can be edited." });
  try {
    const saved = await app.core.editPage(app.principal, { bundle, path, baseRevision, title: field(ctx, "title", 200), description: field(ctx, "description", 300), body, summary: field(ctx, "summary", 200) }, WEB);
    const at = ctx.now.toISOString();
    if (!saved) return json(200, { state: "unchanged", revision: baseRevision, at });
    return json(200, { state: "saved", revision: saved.revisions[path] ?? baseRevision, at, by: app.principal.email, trigger: "web" });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    switch (error.code) {
      case "stale": {
        // Gate A9: their version for the right panel; the next save is based on it.
        const current = await app.core.read(app.principal, bundle, path).catch(() => null);
        if (!current) return json(409, { state: "deleted" }); // deleted right after the clash
        const latest = (await app.core.changes(app.principal, { bundles: [bundle], path, since: "1970-01-01T00:00:00Z", limit: 1 })).changes[0];
        const fm = readFrontmatter(current.content);
        const theirsHtml = renderMarkdown(fm ? fm.body : current.content, { bundle, path, title: titleOf(path, current.content).title, pages: pagesIn(await indexOf(ctx, bundle)) });
        return json(409, { state: "stale", revision: current.revision, at: latest?.meta.time ?? ctx.now.toISOString(), by: latest?.meta.actor ?? "someone", trigger: latest?.meta.trigger ?? "ai", theirsHtml });
      }
      case "read_only":
      case "no_access":
        return json(403, { state: error.code, message: error.message });
      case "bad_format":
        return json(400, { state: "bad_format", message: error.message.replace(/^Nothing was saved\.\s*/, "").trim() });
      case "locked":
        return json(409, { state: "locked" });
      case "unavailable":
        return json(503, { state: "unavailable" });
      case "not_found":
        return json(409, { state: "deleted" });
      default:
        throw error;
    }
  }
}

// ── New page ──────────────────────────────────────────────────────────────

async function newPage(ctx: Ctx, bundle: BundleId, known: (b: BundleSummary) => void): Promise<Response> {
  const { app } = ctx;
  const b = await allowed(ctx, bundle, "write", known);
  const frame = { ...ctx.frame, scripts: ["editor"] as const };
  if (!ctx.post) {
    // From New page or New folder in the panel (UI-SPEC 2.2): the file name starts in that folder. Core checks it again.
    const asked = ctx.url.searchParams.get("folder") ?? "";
    const folder = asked && validFolder(asked) && /^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(asked) ? asked : "";
    return page(200, "New page", forms.newPageView({ bundle: b, title: "", description: "", kind: "reference", file: folder ? `${folder}/` : "", folder, body: "", csrf: app.csrf }), frame);
  }
  const input = { title: field(ctx, "title", 200), description: field(ctx, "description", 300), kind: field(ctx, "kind", 40), file: field(ctx, "file", 200) };
  const body = bodyFrom(ctx);
  const again = (status: number, problem: views.Banner) => page(status, "New page", forms.newPageView({ bundle: b, ...input, body: body ?? "", csrf: app.csrf, problem }), frame);
  if (body === null) return again(400, NO_BODY);
  try {
    const created = await app.core.createPage(app.principal, { bundle, type: input.kind, title: input.title, description: input.description, body, ...(input.file.trim() ? { file: input.file } : {}) }, WEB);
    return redirect(`${bundleHref(bundle, created.path)}?done=created`);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    if (error.code === "bad_format") return again(400, { kind: "warn", title: "Not created.", lines: error.message.replace(/^Nothing was saved\.[^\n]*\n?/, "").split("\n").map((l) => l.replace(/^- /, "")).filter(Boolean) });
    if (error.code === "locked") return again(409, { kind: "warn", title: `Not created. Someone else is saving to this ${W.one} right now.`, lines: ["Your text is below. Try again in a moment."] });
    if (error.code === "unavailable") return again(503, { kind: "warn", title: "Not created. Storage isn't answering right now.", lines: ["Your text is below. Try again in a minute."] });
    throw error;
  }
}

// ── Delete ────────────────────────────────────────────────────────────────

async function deletePage(ctx: Ctx, bundle: BundleId, path: string, known: (b: BundleSummary) => void): Promise<Response> {
  const { app } = ctx;
  if (isStuck(path)) return deleteStuck(ctx, bundle, path, known);
  if (!editablePage(path)) {
    await readableSummary(ctx, bundle).then(known);
    throw new Refused("not_found", "Only wiki pages can be deleted.");
  }
  const current = await app.core.read(app.principal, bundle, path).catch(async (e: unknown) => {
    if (e instanceof Refused && e.code === "not_found") known(await readableSummary(ctx, bundle));
    throw e;
  });
  const b = await allowed(ctx, bundle, "write", known);
  const { title } = titleOf(path, current.content);
  if (!ctx.post) return page(200, `Delete ${title}`, forms.deleteConfirm(b, path, title, current.revision, app.csrf), ctx.frame);
  try {
    await app.core.deletePage(app.principal, { bundle, path, baseRevision: field(ctx, "base", 200) }, WEB);
  } catch (error) {
    if (error instanceof Refused && error.code === "stale") {
      return page(409, "Not deleted", views.message({ icon: "alert", warn: true, title: "Not deleted. The page changed after you opened Delete.", lines: ["Look at it again first, then delete it if you still want to."], actions: [{ label: "Open the page", href: bundleHref(bundle, path), ghost: true }] }), ctx.frame);
    }
    throw error;
  }
  return redirect(`${bundleHref(bundle)}?done=deleted`);
}

/** A file saved before the path checks, which nobody can open: bundle admins delete it here (FIX-PLAN D-L). */
async function deleteStuck(ctx: Ctx, bundle: BundleId, path: string, known: (b: BundleSummary) => void): Promise<Response> {
  const { app } = ctx;
  const b = await allowed(ctx, bundle, "removeSource", known);
  if (!ctx.post) return page(200, "Delete this file", forms.stuckConfirm(b, path, app.csrf), ctx.frame);
  await app.core.deleteStuck(app.principal, bundle, path, WEB);
  return redirect(`${bundleHref(bundle)}?done=deleted`);
}

// ── History and undo ──────────────────────────────────────────────────────

const HISTORY_LIMIT = 100;

async function historyPage(ctx: Ctx, bundle: BundleId, known: (b: BundleSummary) => void, done: views.Banner | null, status = 200): Promise<Response> {
  const { app } = ctx;
  const b = await readableSummary(ctx, bundle);
  known(b);
  const only = ctx.url.searchParams.get("page");
  const [result, titles] = await Promise.all([
    app.core.changes(app.principal, { bundles: [bundle], since: "1970-01-01T00:00:00Z", limit: HISTORY_LIMIT, ...(only ? { path: only } : {}) }),
    titlesOf(ctx, bundle),
  ]);
  const pageInfo = only ? { path: only, title: titles.get(only) ?? only.replace(/^memory\//, "") } : null;
  const view = forms.historyView({ bundle: b, can: actionsFor(ctx, b), changes: result.changes, more: result.more, titles, page: pageInfo, done }, ctx.now);
  return page(status, pageInfo ? `History of ${pageInfo.title}` : `${b.name}: history`, view, ctx.frame);
}

function history(ctx: Ctx, bundle: BundleId, known: (b: BundleSummary) => void): Promise<Response> {
  const done = ctx.url.searchParams.get("done") === "undone" ? ({ kind: "ok", title: "Undone.", lines: ["The undo is a new change in the history, so it can be undone too."] } as const) : null;
  return historyPage(ctx, bundle, known, done);
}

async function undo(ctx: Ctx, bundle: BundleId, change: string, known: (b: BundleSummary) => void): Promise<Response> {
  const { app } = ctx;
  const b = await allowed(ctx, bundle, "write", known);
  if (!change) throw new Refused("not_found", "Which change?");
  if (!ctx.post) {
    const [recent, titles] = await Promise.all([app.core.changes(app.principal, { bundles: [bundle], since: "1970-01-01T00:00:00Z", limit: 200 }), titlesOf(ctx, bundle)]);
    const found = recent.changes.find((c) => c.id === change) ?? null;
    return page(200, "Undo", forms.undoConfirm(b, change, found, titles, ctx.now, app.csrf), ctx.frame);
  }
  try {
    await app.core.undo(app.principal, bundle, change, WEB);
  } catch (error) {
    if (error instanceof Refused && ["conflict", "already_undone", "bad_format", "not_found"].includes(error.code)) {
      return historyPage(ctx, bundle, known, { kind: "warn", title: "Not undone.", lines: [error.message], help: "undoTrouble" }, 409);
    }
    throw error;
  }
  return redirect(`${bundleHref(bundle)}/history?done=undone`);
}

// ── Remove a filed source (bundle admins, D36) ────────────────────────────

async function removeSource(ctx: Ctx, bundle: BundleId, path: string, known: (b: BundleSummary) => void): Promise<Response> {
  const { app } = ctx;
  if (!isRaw(path)) {
    await readableSummary(ctx, bundle).then(known);
    throw new Refused("not_found", "Only sources in raw/ can be removed.");
  }
  const current = await app.core.read(app.principal, bundle, path).catch(async (e: unknown) => {
    if (e instanceof Refused && e.code === "not_found") known(await readableSummary(ctx, bundle));
    throw e;
  });
  const b = await allowed(ctx, bundle, "removeSource", known);
  if (!ctx.post) {
    const [cited, titles] = await Promise.all([app.core.citedBy(app.principal, bundle, path), titlesOf(ctx, bundle)]);
    return page(200, "Remove source", views.sourceView(b, path, current.content, actionsFor(ctx, b), forms.removeSourceConfirm(b, path, cited, titles, app.csrf)), ctx.frame);
  }
  await app.core.removeSource(app.principal, bundle, path, WEB);
  return redirect(`${bundleHref(bundle)}?done=removed`);
}

// ── Members ───────────────────────────────────────────────────────────────

const BUNDLE_ROLES = new Set(["viewer", "contributor", "admin"]);
const roleName = (r: string) => (views.ROLE as Record<string, string>)[r] ?? r;
const HISTORY_FAILED = `The ${W.one}'s history couldn't be updated this time; the audit log has the change.`;

/** The sign-in link to send someone added to a bundle. Not a secret: only that email can use it. */
export const signInLink = (ctx: Ctx, bundle?: BundleId) => `${ctx.url.origin}/sign-in${bundle ? `?next=${encodeURIComponent(bundleHref(bundle))}` : ""}`;

async function members(ctx: Ctx, bundle: BundleId): Promise<Response> {
  const { app } = ctx;
  // Core refuses with no_access when the person has no role and isn't an install admin (A4).
  let state = await app.core.bundleMembers(app.principal, bundle);
  let done: views.Banner | null = ctx.url.searchParams.get("done") === "created" ? { kind: "ok", title: `${W.One} created.`, lines: ["Its first admin is below. Add more people here."] } : null;
  let invited: forms.Invited | null = null;
  let status = 200;

  if (ctx.post) {
    const what = field(ctx, "do", 20);
    try {
      if (what === "add" || what === "role") {
        const role = field(ctx, "role", 20);
        if (!BUNDLE_ROLES.has(role)) throw new Refused("bad_format", "Choose Viewer, Contributor or Admin.");
        const email = field(ctx, "email", 320).trim();
        const r = await app.core.setBundleRole(app.principal, bundle, email, role as BundleRole);
        const extra = r.historyWritten ? [] : [HISTORY_FAILED];
        if (what === "add") invited = { email: r.member.email, role: roleName(role), where: state.bundle.name, link: signInLink(ctx, bundle) };
        done = what === "add" ? (extra.length ? { kind: "warn", title: "Added.", lines: extra } : null) : { kind: "ok", title: `${r.member.email} is now ${roleName(role)}.`, lines: extra };
      } else if (what === "remove") {
        const r = await app.core.removeFromBundle(app.principal, bundle, field(ctx, "member", 200));
        done = { kind: "ok", title: `${r.email} was removed from ${state.bundle.name}.`, lines: r.historyWritten ? [] : [HISTORY_FAILED] };
      } else throw new Refused("bad_format", "That form wasn't understood. Reload the page and try again.");
    } catch (error) {
      if (!(error instanceof Refused) || !["bad_format", "not_found", "locked", "unavailable"].includes(error.code)) throw error;
      done = { kind: "warn", title: "Nothing changed.", lines: [error.message] };
      status = error.code === "unavailable" ? 503 : error.code === "locked" ? 409 : 400;
    }
    // Their own role may have changed: show what they may now do, or nothing.
    const after = await app.core.bundleMembers(app.principal, bundle).catch((e: unknown) => {
      if (e instanceof Refused && (e.code === "read_only" || e.code === "no_access")) return null;
      throw e;
    });
    if (!after) return redirect(bundleHref(bundle));
    state = after;
  }
  const summary = await summaryOf(ctx, bundle);
  const view = forms.membersView({ bundle: state.bundle, summary, can: actionsFor(ctx, summary, state.bundle.personal), members: state.members, me: app.principal.email, csrf: app.csrf, done, invited });
  return page(status, `${state.bundle.name}: members`, view, { ...ctx.frame, scripts: ["copy"] });
}
