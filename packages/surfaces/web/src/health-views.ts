/**
 * Admin → Health, the doctor (S8), and the "newer version" line. Install
 * admins only: core refuses everyone else before any check runs. Every
 * result is in plain words with its fix. The deeper sign-in check takes a
 * Cloudflare token for that one check; the page never shows it again.
 */
import type { HealthItem, HealthReport, HealthStatus, UpdateNotice } from "@10x-wiki/core";
import { adminTabs, when } from "./forms";
import { html, trusted, type Html, W } from "./html";
import { learnMore } from "./help";
import { banner, ICON, type Banner } from "./views";

const csrfField = (token: string) => html`<input type="hidden" name="csrf" value="${token}">`;

const LABEL: Record<HealthStatus, string> = { ok: "Working", warn: "Needs attention", fail: "Broken", skipped: "Not checked" };
const MARK: Record<HealthStatus, Html> = { ok: ICON.check, warn: ICON.alert, fail: ICON.alert, skipped: ICON.clock };

export interface HealthView {
  readonly report: HealthReport;
  readonly csrf: string;
  /** Problems with the form itself, such as no token pasted. */
  readonly problem?: Banner | null;
  /** The deeper sign-in check was just made. */
  readonly deepDone: boolean;
  /** Null when this host can't make the deeper check. */
  readonly deep: { readonly tokenLink: string; readonly tokensPage: string } | null;
}

function summary(r: HealthReport, now: Date): Html {
  const count = (s: HealthStatus) => r.items.filter((i) => i.status === s).length;
  const broken = count("fail");
  const attention = count("warn");
  const title =
    broken > 0
      ? `${broken} ${broken === 1 ? "thing is" : "things are"} broken`
      : attention > 0
        ? `${attention} ${attention === 1 ? "thing needs" : "things need"} attention`
        : "Everything is working";
  const icon = broken > 0 || attention > 0 ? ICON.alert : ICON.check;
  return html`<div class="health-summary ${r.overall}" role="status">${icon}<div><strong>${title}</strong><p>Checked ${when(r.checkedAt, now)}. This 10x Wiki runs version ${r.version}.</p></div><a class="btn ghost" href="/admin/health">Check again</a></div>`;
}

function fixLink(l: HealthItem["fixLink"]): Html | string {
  if (!l) return "";
  const outside = /^https?:/i.test(l.href);
  return html` <a href="${l.href}"${outside ? trusted(' rel="noopener noreferrer"') : ""}>${l.label}</a>`;
}

function item(i: HealthItem): Html {
  return html`<li class="check ${i.status}" id="check-${i.id}">
<span class="state">${MARK[i.status]}${LABEL[i.status]}</span>
<div><h3>${i.title}</h3><p>${i.detail}</p>${i.fix ? html`<p class="fix"><strong>What to do:</strong> ${i.fix}${fixLink(i.fixLink)}</p>` : i.fixLink ? html`<p class="fix">${fixLink(i.fixLink)}</p>` : ""}</div>
</li>`;
}

export function healthView(v: HealthView, now: Date): Html {
  const deep = v.deep
    ? html`<section class="panel-section" id="deep">
<h2>Check the sign-in settings in Cloudflare</h2>
<p>The checks above can't see how the sign-in app is set up inside Cloudflare. This one can: it compares it with how 10x Wiki needs it. It needs a read-only Cloudflare token, used for this one check and never kept.</p>
<ol class="steps">
<li><a href="${v.deep.tokenLink}" rel="noopener noreferrer">Make a read-only token</a> in Cloudflare. The permissions are already ticked: choose <strong>7 days</strong> under Token expiration, then press <strong>Review token</strong> and <strong>Create token</strong>.</li>
<li>Copy the token, paste it here and press <strong>Check sign-in settings</strong>.</li>
<li>Afterwards, <a href="${v.deep.tokensPage}" rel="noopener noreferrer">delete the token</a> in Cloudflare.</li>
</ol>
<form class="inline-form token" method="post" action="/admin/health#deep">${csrfField(v.csrf)}<input type="hidden" name="do" value="deep"><label>Cloudflare token<input type="password" name="token" required autocomplete="off" spellcheck="false" autocapitalize="off"></label><button class="btn" type="submit">${ICON.shield}Check sign-in settings</button></form>
${v.deepDone ? html`<p class="note">Checked with the token you pasted. It wasn't kept: you can delete it in Cloudflare now.</p>` : ""}
</section>`
    : "";
  return html`<main class="main">
<div class="page-head"><div><h1>Admin</h1></div>${learnMore("installHealth")}</div>
${adminTabs("health")}
${banner(v.problem)}
${summary(v.report, now)}
<ul class="checks">${v.report.items.map(item)}</ul>
${deep}
</main>`;
}

/** The line above admin pages when a newer version is out. */
export function updateBanner(n: UpdateNotice): Html {
  const action = n.link
    ? html`<p><a href="${n.link}" rel="noopener noreferrer">Update to ${n.latest}</a>. It keeps every ${W.one}, member and setting.</p>`
    : html`<p>Ask whoever installed this 10x Wiki to update it.</p>`;
  return html`<div class="banner ok update" role="status">${ICON.upload}<div><strong>Version ${n.latest} of 10x Wiki is out</strong><p>This one runs ${n.current}.</p>${action}</div></div>`;
}
