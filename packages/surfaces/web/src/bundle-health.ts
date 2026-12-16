/**
 * A bundle's Health tab (docs/HEALTH-CHECK.md 8; stage H3, D105): the
 * health-check report for anyone who can read the bundle (H-D3), grouped by
 * severity, each finding linking to its page; a ready prompt to copy for the
 * person's own AI, and one for a weekly scheduled report (H4, D106); and,
 * for the bundle's admins, when pages count as out of date (H-Q2).
 *
 * No fix buttons (H-D2): fixing is the AI's job, through save, so every fix
 * shows up in History and can be undone. The report is computed on request
 * and never stored (H-D7). Every finding's text is page content, quoted by
 * core and escaped here like any other text.
 */
import { DEFAULT_STALE_DAYS, MAX_STALE_DAYS, Refused, fixPrompt, weeklyCheckPrompt, type BundleActions, type BundleId, type BundleSummary, type Finding, type HealthCheckReport, type Severity } from "@10x-wiki/core";
import { actionsFor, field, readableSummary, titlesOf, type Ctx } from "./context";
import { bundleHref, html, W, type Html } from "./html";
import { learnMore } from "./help";
import { page, redirect } from "./respond";
import * as views from "./views";

const SEVERITY_LABEL: Record<Severity, string> = { error: "Error", warning: "Warning", info: "For information" };
const GROUP: Record<Severity, string> = { error: "Errors", warning: "Warnings", info: "For information" };
/** The admin doctor's styles (S8): fail, warn and skipped read as red, amber and grey. */
const STATE: Record<Severity, string> = { error: "fail", warning: "warn", info: "skipped" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The ready prompts live in core, which the health-check guide quotes too. */
export { fixPrompt, weeklyCheckPrompt };

export interface HealthTab {
  readonly bundle: BundleSummary;
  readonly report: HealthCheckReport;
  readonly titles: ReadonlyMap<string, string>;
  /** Core's role table: write means their AI can fix what it finds; settings, that they set the threshold. */
  readonly can: BundleActions;
  readonly csrf: string;
  readonly done?: views.Banner | null;
  /** What was typed when the threshold was refused. */
  readonly typed?: string;
}

function summary(r: HealthCheckReport): Html {
  const { error, warning, info } = r.counts;
  const state = error ? "fail" : warning ? "warn" : "ok";
  const title = error ? plural(error, "error") + (warning ? ` and ${plural(warning, "warning")}` : "") : warning ? plural(warning, "warning") : "No errors or warnings";
  return html`<div class="health-summary ${state}" role="status">${state === "ok" ? views.ICON.check : views.ICON.alert}<div><strong>${title}</strong><p>${plural(r.checkedPages, "page")} and ${plural(r.checkedSources, "source")} checked just now${info ? `; ${info} for information` : ""}. ${r.members === 1 ? "1 person" : `${r.members} people`} can read this ${W.one}.</p></div></div>`;
}

/** Where a finding points: its page by title, a source by name, or the whole bundle. */
function place(b: BundleSummary, f: Finding, titles: ReadonlyMap<string, string>): Html {
  if (f.path === null) return html`${f.code === "no-frontmatter" ? "Plain notes" : `This ${W.one}`}`;
  const label = titles.get(f.path) ?? f.path.replace(/^memory\//, "");
  return html`<a href="${bundleHref(b.id, f.path)}">${label}</a>${titles.has(f.path) ? html` <span class="small">${f.path.replace(/^memory\//, "")}</span>` : ""}`;
}

function finding(b: BundleSummary, f: Finding, titles: ReadonlyMap<string, string>): Html {
  const related = f.related?.length
    ? html`<p>Also: ${f.related.map((p, i) => html`${i ? ", " : ""}<a href="${bundleHref(b.id, p)}">${titles.get(p) ?? p.replace(/^memory\//, "")}</a>`)}</p>`
    : "";
  // The message already says what to write; the person's AI makes the fix, through save (H-D2).
  const fix = f.fix ? html`<p class="fix"><strong>Safe fix.</strong> Your AI can make it for you.</p>` : "";
  return html`<li class="check ${STATE[f.severity]}"><span class="state">${f.severity === "info" ? views.ICON.clock : views.ICON.alert}${SEVERITY_LABEL[f.severity]}</span><div><h3>${place(b, f, titles)}</h3><p>${f.message}</p>${related}${fix}</div></li>`;
}

function groups(b: BundleSummary, r: HealthCheckReport, titles: ReadonlyMap<string, string>): Html {
  const parts = (["error", "warning", "info"] as const).map((s) => {
    const shown = r.findings.filter((f) => f.severity === s);
    if (!shown.length) return "";
    const total = r.counts[s];
    return html`<section class="health-group" aria-labelledby="h-${s}"><h2 id="h-${s}">${GROUP[s]} <span class="count">${total}</span></h2><ul class="checks">${shown.map((f) => finding(b, f, titles))}</ul>${total > shown.length ? html`<p class="note">${plural(total - shown.length, "more")} not shown here. Your AI can go through them all.</p>` : ""}</section>`;
  });
  return html`${parts}`;
}

function fixBox(v: HealthTab): Html {
  const b = v.bundle;
  const says = v.can.write
    ? html`<p>Fixing is your AI's job. Copy this into Claude or another AI app connected to this 10x Wiki. It reviews what needs judgement, shows you every change and waits for your yes. Each fix is saved as one change you'll see in <a href="${bundleHref(b.id)}/history">History</a>, and Undo takes it back.</p>`
    : html`<p>You're a viewer here, so your AI can explain what it finds but can't fix it. Ask a contributor or admin of ${b.name}, or copy this for them.</p>`;
  return html`<section class="panel health-box" aria-labelledby="fix-h"><h2 id="fix-h">Fix with your AI</h2>${says}
<div class="copy-row"><label class="sr-only" for="fix-prompt">Prompt for your AI</label><textarea id="fix-prompt" rows="3" readonly>${fixPrompt(b.name)}</textarea><button class="btn small" type="button" data-copy="fix-prompt" hidden>${views.ICON.copy}Copy</button></div></section>`;
}

/** A weekly report from the person's own AI (HEALTH-CHECK.md 9; H4, D106). It only reports, so viewers can have one too. */
function weeklyBox(v: HealthTab): Html {
  return html`<section class="panel health-box" id="weekly" aria-labelledby="weekly-h"><h2 id="weekly-h">Check it every week</h2><p>Your AI app can run this check on a schedule and tell you when something is broken. It only reports: fixing still needs you. In Claude, open Scheduled, choose New task and Weekly, and paste this as the prompt. Each week's report shows there.</p>
<div class="copy-row"><label class="sr-only" for="weekly-prompt">Prompt for a weekly task</label><textarea id="weekly-prompt" rows="4" readonly>${weeklyCheckPrompt(v.bundle.name)}</textarea><button class="btn small" type="button" data-copy="weekly-prompt" hidden>${views.ICON.copy}Copy</button></div>
<p class="note">For extra safety, set save and undo to "Always ask" in your AI app's settings for this connector: a scheduled run then waits for you, or finishes without them.</p></section>`;
}

function staleBox(v: HealthTab): Html {
  const days = v.report.staleDays;
  const said = html`<p>Pages count as out of date after <strong>${plural(days, "day")}</strong> without a change${days === DEFAULT_STALE_DAYS ? " (the default)" : ""}.</p>`;
  if (!v.can.settings) return html`<section class="panel health-box" aria-labelledby="stale-h"><h2 id="stale-h">Out of date</h2>${said}<p class="note">Admins of this ${W.one} can change it.</p></section>`;
  const action = `${bundleHref(v.bundle.id)}/health`;
  return html`<section class="panel health-box" id="stale" aria-labelledby="stale-h"><h2 id="stale-h">Out of date</h2>${said}
<form class="form tight" method="post" action="${action}#stale"><input type="hidden" name="csrf" value="${v.csrf}">
<label class="field"><span class="label">Days without a change</span><input type="number" name="days" value="${v.typed ?? String(days)}" min="1" max="${MAX_STALE_DAYS}" step="1" required inputmode="numeric"><span class="hint">From 1 to ${MAX_STALE_DAYS}. Changing it is recorded in the audit log.</span></label>
<div class="form-actions"><button class="btn" type="submit" name="do" value="stale">Save</button>${days === DEFAULT_STALE_DAYS ? "" : html`<button class="btn ghost" type="submit" name="do" value="default" formnovalidate>Go back to ${DEFAULT_STALE_DAYS} days</button>`}</div>
</form></section>`;
}

export function healthTab(v: HealthTab): Html {
  const b = v.bundle;
  const empty = v.report.findings.length === 0 && v.report.more === 0;
  return html`<main class="main">
${views.crumbs([W.Many, "/"], [b.name, bundleHref(b.id)], "Health")}
<div class="title-row"><h1>${b.name}</h1>${learnMore("bankHealth")}</div>
${views.bundleTabs(b.id, "health", v.can)}
${views.banner(v.done)}
${summary(v.report)}
${empty ? html`<p class="note">Nothing to report: no broken links, missing sources, duplicate titles or pages out of date.</p>` : groups(b, v.report, v.titles)}
${fixBox(v)}
${weeklyBox(v)}
${staleBox(v)}
<p class="note">The checks run each time this page opens, and nothing is kept. Links to other ${W.many} are never followed.</p>
</main>`;
}

/** GET shows the tab; POST (bundle admins) sets when pages count as out of date. */
export async function route(ctx: Ctx, bundle: BundleId, known: (b: BundleSummary) => void): Promise<Response> {
  const { app } = ctx;
  const b = await readableSummary(ctx, bundle);
  known(b);
  const can = actionsFor(ctx, b);
  let done: views.Banner | null = ctx.url.searchParams.get("done") === "stale" ? { kind: "ok", title: "Saved.", lines: ["The report below uses the new number."] } : null;
  let typed: string | undefined;
  let status = 200;
  if (ctx.post) {
    const what = field(ctx, "do", 20);
    const text = field(ctx, "days", 12).trim();
    try {
      if (what === "default") await app.core.setStaleDays(app.principal, bundle, null);
      else if (what === "stale") {
        if (!/^\d{1,4}$/.test(text)) throw new Refused("bad_format", `Choose a whole number of days from 1 to ${MAX_STALE_DAYS}.`);
        await app.core.setStaleDays(app.principal, bundle, Number(text));
      } else throw new Refused("bad_format", "That form wasn't understood. Reload the page and try again.");
      return redirect(`${bundleHref(bundle)}/health?done=stale#stale`);
    } catch (error) {
      if (!(error instanceof Refused) || error.code !== "bad_format") throw error;
      done = { kind: "warn", title: "Not saved.", lines: [error.message] };
      typed = text;
      status = 400;
    }
  }
  const [report, titles] = await Promise.all([app.core.healthCheck(app.principal, bundle), titlesOf(ctx, bundle)]);
  const view = healthTab({ bundle: b, report, titles, can, csrf: app.csrf, done, ...(typed !== undefined ? { typed } : {}) });
  return page(status, `${b.name}: health`, view, { ...ctx.frame, scripts: ["copy"] });
}
