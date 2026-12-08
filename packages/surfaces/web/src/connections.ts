/**
 * Connected apps (FIX-PLAN F4; review ID1): each person sees the AI apps
 * and browsers signed in as them, and ends any of them. An install admin
 * sees the same for any member, from Admin → People. Core decides whose
 * sessions anyone may see or end; this page only shows them.
 */
import { Refused, type BundleId, type Reach, type SessionInfo } from "@10x-wiki/core";
import { field, type Ctx } from "./context";
import { html, shortDate, type Html, W } from "./html";
import { page, redirect } from "./respond";
import * as views from "./views";

const csrfField = (token: string) => html`<input type="hidden" name="csrf" value="${token}">`;

/** Bundle names for showing a scope, from what the viewer may know. */
function reachText(reach: Reach | null, names: ReadonlyMap<BundleId, string>): Html {
  if (!reach) return html`Everything you can do`;
  const list = (ids: "all" | readonly string[], all: string) => (ids === "all" ? all : ids.length ? ids.map((id) => names.get(id) ?? `a ${W.one} you can no longer see`).join(", ") : "nothing");
  return html`Reads: ${list(reach.read, `every ${W.one}`)}. Changes: ${list(reach.write, `every ${W.one}`)}.`;
}

export interface ConnectionsView {
  /** Whose: null for the viewer's own. */
  readonly whose: { readonly email: string; readonly member: string } | null;
  readonly sessions: readonly SessionInfo[];
  readonly names: ReadonlyMap<BundleId, string>;
  readonly csrf: string;
  readonly done: views.Banner | null;
}

export function connectionsView(v: ConnectionsView, now: Date): Html {
  const action = v.whose ? `/admin/connections?member=${encodeURIComponent(v.whose.member)}` : "/account/connections";
  const apps = v.sessions.filter((s) => s.kind === "app");
  const devices = v.sessions.filter((s) => s.kind === "device");
  const web = v.sessions.filter((s) => s.kind === "web");
  const row = (s: SessionInfo) => html`<li class="connection">
<div><strong>${s.kind === "device" ? s.app : s.host}</strong> ${s.kind === "device" ? "" : html`<span class="small">calls itself ${s.app}</span>`}
<p class="small">Connected ${shortDate(s.created, now)}${s.expires ? html`, ends ${shortDate(s.expires, now)}` : ""}. ${s.kind === "web" ? "" : reachText(s.reach, v.names)}</p></div>
<form method="post" action="${action}">${csrfField(v.csrf)}<input type="hidden" name="do" value="disconnect"><input type="hidden" name="session" value="${s.id}"><button class="btn small ghost danger-text" type="submit">${s.kind === "web" ? "Sign out" : "Disconnect"}</button></form>
</li>`;
  return html`<main class="main">
<div class="page-head"><div><h1>${v.whose ? html`Connected apps of ${v.whose.email}` : "Connected apps"}</h1></div></div>
${views.banner(v.done)}
<section class="panel spaced">
<h2>AI apps</h2>
<p>Each one can do what you chose when you connected it, as ${v.whose ? "them" : "you"}. If you don't recognise one, disconnect it.</p>
${apps.length ? html`<ul class="connections">${apps.map(row)}</ul>` : html`<p class="note">No AI app is connected.</p>`}
</section>
<section class="panel spaced">
<h2>Obsidian</h2>
<p>Each device syncs notes with what you chose when you signed it in, as ${v.whose ? "them" : "you"}. Disconnecting one stops its sync at its next request; its notes stay on the device.</p>
${devices.length ? html`<ul class="connections">${devices.map(row)}</ul>` : html`<p class="note">No Obsidian device is signed in.</p>`}
</section>
<section class="panel spaced">
<h2>Signed in to the web app</h2>
${web.length ? html`<ul class="connections">${web.map(row)}</ul>` : html`<p class="note">Not signed in anywhere.</p>`}
</section>
<section class="panel spaced">
<h2>Sign out everywhere</h2>
<p>Ends every AI app connection, Obsidian device and web sign-in ${v.whose ? "they hold" : "you hold, this one included"}, at once.</p>
<form method="post" action="${action}">${csrfField(v.csrf)}<input type="hidden" name="do" value="everywhere"><button class="btn danger" type="submit">Sign out everywhere</button></form>
</section>
</main>`;
}

/** GET and POST /account/connections (anyone), and /admin/connections?member=<id> (install admins). */
export async function route(ctx: Ctx, admin: boolean): Promise<Response> {
  const { app } = ctx;
  const member = admin ? ctx.url.searchParams.get("member") ?? "" : null;
  if (admin && !member) return page(404, "Not found", views.notFound(), ctx.frame);
  let whose: ConnectionsView["whose"] = null;
  if (admin) {
    const found = (await app.core.installMembers(app.principal)).find((m) => m.id === member);
    if (!found) throw new Refused("not_found", "That person isn't a member of this 10x Wiki.");
    whose = { email: found.email, member: found.id };
  }
  let done: views.Banner | null = null;
  if (ctx.post) {
    const what = field(ctx, "do", 20);
    if (what === "disconnect") {
      const ended = await app.core.disconnect(app.principal, field(ctx, "session", 200), member);
      done = ended ? { kind: "ok", title: "Disconnected.", lines: ["It can't reach anything from its next request."] } : { kind: "warn", title: "Already gone.", lines: ["That connection had already ended."] };
    } else if (what === "everywhere") {
      if (whose) {
        await app.core.signOutEverywhere(app.principal, member);
        done = { kind: "ok", title: `${whose.email} is signed out everywhere.`, lines: ["Every AI app they connected must be connected again."] };
      } else {
        await app.core.signOutEverywhere(app.principal);
        return redirect("/sign-in");
      }
    } else done = { kind: "warn", title: "That form wasn't understood.", lines: ["Reload the page and try again."] };
  }
  const [sessions, names] = await Promise.all([app.core.connections(app.principal, member), bundleNames(ctx, admin)]);
  return page(200, whose ? `Connected apps: ${whose.email}` : "Connected apps", connectionsView({ whose, sessions, names, csrf: app.csrf, done }, ctx.now), ctx.frame);
}

async function bundleNames(ctx: Ctx, admin: boolean): Promise<Map<BundleId, string>> {
  const { app } = ctx;
  if (admin) return new Map((await app.core.allBundles(app.principal)).map((b) => [b.bundle.id, b.bundle.name]));
  return new Map((await app.core.listBundles(app.principal)).map((b) => [b.id, b.name]));
}

