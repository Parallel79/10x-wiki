/**
 * Admin (install admins, S6): people, bundles, create bundle, audit log.
 * Core refuses everyone else (requireInstallAdmin); a form-only GET asks
 * core's table (isInstallAdmin) first so no one else sees the form.
 */
import { isInstallAdmin, Refused, type InstallRole } from "@10x-wiki/core";
import { signInLink } from "./bundle-actions";
import { field, type Ctx } from "./context";
import * as forms from "./forms";
import { bundleHref } from "./html";
import { page, redirect } from "./respond";
import * as views from "./views";

const INSTALL_ROLES = new Set(["member", "admin"]);
const BUNDLE_ROLES = new Set(["viewer", "contributor", "admin"]);
const ADMINS_ONLY = "Only an install admin can do that.";

export async function route(ctx: Ctx): Promise<Response> {
  const path = ctx.url.pathname.replace(/\/+$/, "");
  if (path === "/admin") return redirect("/admin/people");
  if (path === "/admin/people") return people(ctx);
  if (ctx.post && path !== "/admin/bundles/new") return page(405, "Not allowed", views.notFound(), ctx.frame, new Headers({ allow: "GET" }));
  if (path === "/admin/bundles") return bundles(ctx);
  if (path === "/admin/bundles/new") return newBundle(ctx);
  if (path === "/admin/audit") return audit(ctx);
  return page(404, "Not found", views.notFound(), ctx.frame);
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
        if (bundle && !BUNDLE_ROLES.has(bundleRole)) throw new Refused("bad_format", "Choose Viewer, Contributor or Admin for the bundle.");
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
        done = { kind: "ok", title: `${r.email} was removed from this 10x Wiki.`, lines: [r.sessionsEnded === null ? "They'll be signed out at their next request." : "Their sessions have ended. Their personal bundle stays."] };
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
  return page(200, "Admin: bundles", forms.bundlesView({ bundles: all, people: people.length }, ctx.now), ctx.frame);
}

async function newBundle(ctx: Ctx): Promise<Response> {
  const { app } = ctx;
  requireAdmin(ctx);
  if (!ctx.post) return page(200, "Create bundle", forms.newBundleView({ name: "", description: "", audience: "", firstAdmin: app.principal.email, csrf: app.csrf }), ctx.frame);
  const input = { name: field(ctx, "name", 80), description: field(ctx, "description", 300), audience: field(ctx, "audience", 120), firstAdmin: field(ctx, "first_admin", 320) };
  try {
    const made = await app.core.createBundle(app.principal, input);
    return redirect(`${bundleHref(made.bundle.id)}/members?done=created`);
  } catch (error) {
    if (!(error instanceof Refused) || !["bad_format", "unavailable"].includes(error.code)) throw error;
    const problem: views.Banner = { kind: "warn", title: "Not created.", lines: error.message.split("\n").map((l) => l.replace(/^- /, "")).filter(Boolean) };
    return page(error.code === "unavailable" ? 503 : 400, "Create bundle", forms.newBundleView({ ...input, csrf: app.csrf, problem }), ctx.frame);
  }
}

async function audit(ctx: Ctx): Promise<Response> {
  const { app, url } = ctx;
  const show = url.searchParams.get("show") ?? "";
  const filter: forms.AuditFilter = show === "personal" || show === "members" || show === "bundles" ? show : "";
  const before = url.searchParams.get("before");
  const log = await app.core.auditLog(app.principal, { limit: 50, ...(before ? { cursor: before } : {}) });
  return page(200, "Admin: audit log", forms.auditView(log.entries, filter, log.cursor, ctx.now), ctx.frame);
}
