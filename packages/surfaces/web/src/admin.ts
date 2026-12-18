/**
 * Admin (install admins, S6): people, bundles, create bundle, audit log.
 * Core refuses everyone else (requireInstallAdmin); a form-only GET asks
 * core's table (isInstallAdmin) first so no one else sees the form.
 */
import { CLONE_SECONDS, folderFor, isInstallAdmin, Refused, type InstallRole } from "@10x-wiki/core";
import { signInLink } from "./bundle-actions";
import { field, type Ctx } from "./context";
import * as connections from "./connections";
import * as forms from "./forms";
import * as exportViews from "./export-views";
import { healthView } from "./health-views";
import { BUNDLE_FOLDER_HINT, openUpload } from "./restore-upload";
import { bundleHref, W } from "./html";
import { page, redirect, securityHeaders } from "./respond";
import { zipStream } from "./zip";
import * as views from "./views";

const INSTALL_ROLES = new Set(["member", "admin"]);
const BUNDLE_ROLES = new Set(["viewer", "contributor", "admin"]);
const ADMINS_ONLY = "Only an install admin can do that.";

export async function route(ctx: Ctx): Promise<Response> {
  const path = ctx.url.pathname.replace(/\/+$/, "");
  if (path === "/admin") return redirect("/admin/people");
  if (path === "/admin/people") return people(ctx);
  if (path === "/admin/download") return download(ctx);
  if (path === "/admin/restore") return restore(ctx);
  if (path === "/admin/health") return health(ctx);
  if (path === "/admin/settings") return settings(ctx);
  if (path === "/admin/connections") {
    requireAdmin(ctx);
    return connections.route(ctx, true);
  }
  if (ctx.post && path !== "/admin/bundles/new") return page(405, "Not allowed", views.notFound(), ctx.frame, new Headers({ allow: "GET" }));
  if (path === "/admin/bundles") return bundles(ctx);
  if (path === "/admin/bundles/new") return newBundle(ctx);
  if (path === "/admin/audit") return audit(ctx);
  return page(404, "Not found", views.notFound(), ctx.frame);
}

/** What this install calls a bundle (D75). Core checks the words and who may change them. */
async function settings(ctx: Ctx): Promise<Response> {
  const { app } = ctx;
  requireAdmin(ctx);
  let current = ctx.frame.terms ?? (await app.core.terms(app.principal));
  let typed = { one: current.one, many: current.many };
  let done: views.Banner | null = null;
  let status = 200;
  let host = "";
  let hosts: string[] | null = null;
  if (ctx.post) {
    const what = field(ctx, "do", 20);
    try {
      if (what === "add_host" || what === "remove_host") {
        host = field(ctx, "host", 300);
        hosts = await app.core.setAppHost(app.principal, host, what === "add_host");
        done = what === "add_host" ? { kind: "ok", title: `AI apps at ${host.trim().toLowerCase()} may connect.` } : { kind: "ok", title: `AI apps at ${host} can no longer connect.`, lines: ["Apps already connected stay connected until someone disconnects them."] };
        host = "";
      } else {
        typed = { one: field(ctx, "one", 200), many: field(ctx, "many", 200) };
        current = await app.core.setTerms(app.principal, what === "reset" ? null : typed);
        typed = { one: current.one, many: current.many };
        done = { kind: "ok", title: "Saved.", lines: [`Everyone sees “${current.one}” from their next page.`] };
      }
    } catch (error) {
      if (!(error instanceof Refused) || !["bad_format", "unavailable"].includes(error.code)) throw error;
      status = error.code === "unavailable" ? 503 : 400;
      done = { kind: "warn", title: "Not saved.", lines: error.message.split("\n").map((l) => l.replace(/^- /, "")).filter((l) => l && !/^Nothing was changed/.test(l)) };
    }
  }
  // The page is drawn with the words now in use, so a save shows at once.
  hosts ??= await app.core.appHosts();
  return page(status, "Admin: settings", forms.settingsView({ ...typed, hosts, host, current, csrf: app.csrf, done }), { ...ctx.frame, terms: current });
}

function requireAdmin(ctx: Ctx) {
  if (!isInstallAdmin(ctx.installRole)) throw new Refused("read_only", ADMINS_ONLY);
}

async function people(ctx: Ctx): Promise<Response> {
  const { app } = ctx;
  let done: views.Banner | null = null;
  let invited: forms.Invited | null = null;
  let status = 200;
  if (ctx.post) {
    const what = field(ctx, "do", 20);
    try {
      if (what === "invite") {
        const installRole = field(ctx, "install_role", 20);
        const bundle = field(ctx, "bundle", 200);
        const bundleRole = field(ctx, "bundle_role", 20);
        if (!INSTALL_ROLES.has(installRole)) throw new Refused("bad_format", "Choose Member or Admin.");
        if (bundle && !BUNDLE_ROLES.has(bundleRole)) throw new Refused("bad_format", `Choose Viewer, Contributor or Admin for the ${W.one}.`);
        const r = await app.core.invite(app.principal, { email: field(ctx, "email", 320).trim(), installRole: installRole as InstallRole, bundle: bundle || null, bundleRole: bundle ? (bundleRole as "viewer") : null });
        const where = bundle ? ((await app.core.allBundles(app.principal)).find((b) => b.bundle.id === bundle)?.bundle.name ?? null) : null;
        invited = { email: r.member.email, role: bundle ? (views.ROLE as Record<string, string>)[bundleRole]! : "Member", where, link: signInLink(ctx, bundle || undefined) };
      } else if (what === "role") {
        const role = field(ctx, "role", 20);
        if (!INSTALL_ROLES.has(role)) throw new Refused("bad_format", "Choose Member or Admin.");
        const m = await app.core.setInstallRole(app.principal, field(ctx, "member", 200), role as InstallRole);
        done = { kind: "ok", title: `${m.email} is now ${role === "admin" ? "an install Admin" : "a Member"}.` };
      } else if (what === "remove") {
        const r = await app.core.removeFromInstall(app.principal, field(ctx, "member", 200));
        done = { kind: "ok", title: `${r.email} was removed from this 10x Wiki.`, lines: [r.sessionsEnded === null ? "They'll be signed out at their next request." : `Their sessions have ended. Their personal ${W.one} stays.`, `A clone link they already got works until it expires, at most ${CLONE_SECONDS / 60} minutes after it was made.`] };
      } else throw new Refused("bad_format", "That form wasn't understood. Reload the page and try again.");
    } catch (error) {
      if (!(error instanceof Refused) || !["bad_format", "not_found", "unavailable"].includes(error.code)) throw error;
      done = { kind: "warn", title: "Nothing changed.", lines: [error.message] };
      status = error.code === "unavailable" ? 503 : 400;
    }
    // Someone who made themselves a Member has no Admin any more.
    if ((await app.core.installRole(app.principal)) !== "admin") return redirect("/");
  }
  const [list, all] = await Promise.all([app.core.installMembers(app.principal), app.core.allBundles(app.principal)]);
  const view = forms.peopleView({ people: list, bundles: all.map((b) => b.bundle), me: app.principal.email, csrf: app.csrf, done, invited });
  return page(status, "Admin: people", view, { ...ctx.frame, admin: true, scripts: ["copy"] });
}

async function bundles(ctx: Ctx): Promise<Response> {
  const { app } = ctx;
  const [all, people] = await Promise.all([app.core.allBundles(app.principal), app.core.installMembers(app.principal)]);
  return page(200, `Admin: ${W.many}`, forms.bundlesView({ bundles: all, people: people.length }, ctx.now), ctx.frame);
}

async function newBundle(ctx: Ctx): Promise<Response> {
  const { app } = ctx;
  requireAdmin(ctx);
  // The creator's AI apps, for "Let your AI apps change it" (D141). Obsidian devices sync a folder: not offered.
  const apps = (await app.core.connections(app.principal).catch(() => [])).filter((s) => s.kind === "app" && s.reach !== null);
  const creator = app.principal.email;
  if (!ctx.post) return page(200, `Create ${W.one}`, forms.newBundleView({ name: "", description: "", audience: "", firstAdmin: creator, csrf: app.csrf, apps, creator }, ctx.now), ctx.frame);
  const input = { name: field(ctx, "name", 80), description: field(ctx, "description", 300), audience: field(ctx, "audience", 120), firstAdmin: field(ctx, "first_admin", 320) };
  const offered = field(ctx, "apps_offered", 2) === "1";
  const ticked = new Set(ctx.form.getAll("connection").slice(0, 100).map((v) => String(v).slice(0, 200)));
  try {
    const made = await app.core.createBundle(app.principal, input);
    // Only when they made themselves its first admin: the box is theirs to tick, and the bundle theirs to change.
    if (offered && input.firstAdmin.trim().toLowerCase() === creator.toLowerCase()) {
      for (const connection of ticked) {
        // The bundle exists either way: an app that can't be given it is left as it was, and the log says why.
        await app.core.allowBundle(app.principal, connection, made.bundle.id).catch((error) => app.log?.({ event: "new_bundle_app_failed", code: error instanceof Refused ? error.code : "unknown" }));
      }
    }
    return redirect(`${bundleHref(made.bundle.id)}/members?done=created`);
  } catch (error) {
    if (!(error instanceof Refused) || !["bad_format", "unavailable"].includes(error.code)) throw error;
    const problem: views.Banner = { kind: "warn", title: "Not created.", lines: error.message.split("\n").map((l) => l.replace(/^- /, "")).filter(Boolean) };
    return page(error.code === "unavailable" ? 503 : 400, `Create ${W.one}`, forms.newBundleView({ ...input, csrf: app.csrf, problem, apps, creator, ticked: offered ? ticked : null }, ctx.now), ctx.frame);
  }
}

async function audit(ctx: Ctx): Promise<Response> {
  const { app, url } = ctx;
  const show = url.searchParams.get("show") ?? "";
  const filter: forms.AuditFilter = show === "personal" || show === "members" || show === "bundles" || show === "downloads" ? show : "";
  const before = url.searchParams.get("before");
  const log = await app.core.auditLog(app.principal, { limit: 50, ...(before ? { cursor: before } : {}) });
  return page(200, "Admin: audit log", forms.auditView(log.entries, filter, log.cursor, ctx.now), ctx.frame);
}

// ── Download, clone link, restore (S7) ────────────────────────────────────

const DOWNLOAD_DONE: Record<string, views.Banner> = {};

async function download(ctx: Ctx): Promise<Response> {
  const { app } = ctx;
  if (ctx.post) {
    const what = field(ctx, "do", 20);
    if (what === "download") {
      // Core checks the role and writes the audit entry before anything is read.
      const d = await app.core.downloadEverything(app.principal);
      const h = securityHeaders();
      h.set("content-type", "application/zip");
      h.set("content-disposition", `attachment; filename="${d.fileName}"`);
      const body = zipStream(d.entries, ctx.now, (error) => app.log?.({ event: "download_failed", code: error instanceof Error ? error.name : "unknown" }));
      return new Response(body, { status: 200, headers: h });
    }
    if (what === "clone") {
      try {
        const link = await app.core.cloneLink(app.principal, field(ctx, "bundle", 200));
        const folder = folderFor(link.bundle.name, new Set());
        return page(200, "Clone link", exportViews.cloneView(link, folder, ctx.now), { ...ctx.frame, scripts: ["copy"] });
      } catch (error) {
        if (!(error instanceof Refused) || !["bad_format", "not_found", "unavailable"].includes(error.code)) throw error;
        return downloadPage(ctx, error.code === "unavailable" ? 503 : 400, { kind: "warn", title: "No clone link was made.", lines: [error.message] });
      }
    }
    return downloadPage(ctx, 400, { kind: "warn", title: "That form wasn't understood. Reload the page and try again." });
  }
  return downloadPage(ctx, 200, DOWNLOAD_DONE[ctx.url.searchParams.get("done") ?? ""] ?? null);
}

async function downloadPage(ctx: Ctx, status: number, done: views.Banner | null): Promise<Response> {
  const { app } = ctx;
  const [last, all] = await Promise.all([app.core.lastDownload(app.principal), app.core.allBundles(app.principal)]);
  const view = exportViews.downloadView({ last, bundles: all.map((b) => b.bundle), csrf: app.csrf, done, clonable: true }, ctx.now);
  return page(status, "Admin: download", view, { ...ctx.frame, admin: true });
}

async function restore(ctx: Ctx): Promise<Response> {
  const { app } = ctx;
  requireAdmin(ctx);
  const form = (problem: views.Banner | null, status = 200, choices: import("@10x-wiki/core").RestoreChoice[] | null = null) =>
    page(status, `Restore ${W.aOne}`, exportViews.restoreView({ csrf: app.csrf, problem, choices, maxMb: MAX_UPLOAD_MB }), ctx.frame);
  if (!ctx.post) return form(null);
  const opened = openUpload(app.upload ?? null);
  if ("problem" in opened) return form({ kind: "warn", title: "Nothing was restored.", lines: [opened.problem] }, 400);
  const choice = field(ctx, "bundle", 200) || null;
  if (choice && !BUNDLE_FOLDER_HINT.test(choice)) return form({ kind: "warn", title: "Nothing was restored.", lines: [`Choose ${W.aOne} from the list.`] }, 400);
  try {
    const outcome = await app.core.restoreBundle(app.principal, opened.archive, choice);
    if (outcome.kind === "choose") return form({ kind: "warn", title: `Choose the ${W.one} to restore.`, lines: [`This zip holds more than one ${W.one}.`] }, 200, [...outcome.bundles]);
    return page(200, "Restored", exportViews.restoredView(outcome), ctx.frame);
  } catch (error) {
    if (!(error instanceof Refused) || !["bad_format", "not_found", "unavailable"].includes(error.code)) throw error;
    // The banner's title says "Nothing was restored." already; core's refusals often start with it too.
    const lines = error.message.replace(/^Nothing was restored\.\s*/, "").split("\n").map((l) => l.replace(/^- /, "")).filter(Boolean);
    return form({ kind: "warn", title: "Nothing was restored.", lines }, error.code === "unavailable" ? 503 : 400);
  }
}

const MAX_UPLOAD_MB = 32;

// ── Health: the doctor (S8) ───────────────────────────────────────────────

/**
 * GET runs every check; POST (do=deep) adds the deeper sign-in checks with
 * the token the admin pasted. Core refuses anyone but an install admin
 * before a check runs. The token goes to the host's checks only: it is
 * never shown, stored or logged.
 */
async function health(ctx: Ctx): Promise<Response> {
  const { app } = ctx;
  const ops = app.ops;
  let host = ops?.checks() ?? [];
  let problem: views.Banner | null = null;
  let deepDone = false;
  let status = 200;
  if (ctx.post) {
    requireAdmin(ctx);
    const token = field(ctx, "token", 300).trim();
    if (field(ctx, "do", 20) !== "deep") [problem, status] = [{ kind: "warn", title: "That form wasn't understood. Reload the page and try again." }, 400];
    else if (!ops?.accessChecks) [problem, status] = [{ kind: "warn", title: "This 10x Wiki can't make that check." }, 400];
    else if (!token) [problem, status] = [{ kind: "warn", title: "Paste the Cloudflare token first." }, 400];
    else {
      host = [...host, ...ops.accessChecks(token)];
      deepDone = true;
    }
  }
  const report = await app.core.health(app.principal, {
    host,
    latestVersion: () => ops?.latestVersion() ?? Promise.resolve(null),
    updateLink: ops?.updateLink ?? null,
    fromGit: ops?.fromGit === true,
  });
  const deep = ops?.accessChecks ? { tokenLink: ops.checkTokenLink, tokensPage: ops.tokensPage } : null;
  return page(status, "Admin: health", healthView({ report, csrf: app.csrf, problem, deepDone, deep }, ctx.now), { ...ctx.frame, admin: true });
}
