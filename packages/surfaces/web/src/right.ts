/**
 * The right panel of the app shell (UI-SPEC 2.5): "Page and bundle".
 * Closed by default; the header's toggle, Mod-Shift-\ or ⋯ opens it. On a
 * phone it is a full-screen sheet, on a tablet an overlay.
 *
 * Built from the same core calls and the same role table (bundleActions)
 * as the pages it stands in for: a page's history and Undo (the history
 * view), Delete (the delete step), About and recent changes (the bundle
 * view), the log (memory/log.md), Members, New page and Remove source.
 * Every link goes to the existing route, with its existing confirm step.
 * Showing a link is never the check: the routes ask core again.
 *
 * Without the script, the toggle is a link to #right and CSS opens the
 * panel (:target), as the phone drawer does on the left.
 */
import type { BundleActions, BundleSummary, ChangeRecord } from "@10x-wiki/core";
import { when } from "./forms";
import { bundleHref, html, trusted, type Html, W } from "./html";
import { SHELL_ICON } from "./shell";
import { about, ICON, ROLE } from "./views";

/** Changes the panel lists for the page, then "Full history". */
export const PAGE_HISTORY = 10;
/** The bundle's recent changes: the bundle view's own query, so a bundle page reads them once. */
export const RECENT = { days: 30, limit: 5 } as const;
/** Log entries shown, newest first, then "Full log". */
export const LOG_LINES = 8;

export interface LogLine {
  readonly day: string;
  readonly text: string;
}

/**
 * The newest entries of memory/log.md as plain text: "- **edit** Pricing:
 * 1 page (bo)" under "## 2026-12-06" becomes "edit Pricing: 1 page (bo)".
 * The log is written by core (generated.ts); nothing in it becomes markup.
 */
export function logLines(content: string, max = LOG_LINES): LogLine[] {
  const out: LogLine[] = [];
  let day = "";
  for (const line of content.split("\n")) {
    if (line.startsWith("## ")) day = line.slice(3).trim();
    else if (line.startsWith("- ")) {
      const text = line
        .slice(2)
        .replace(/\*\*([^*]*)\*\*/g, "$1")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .trim();
      out.push({ day, text });
      if (out.length >= max) break;
    }
  }
  return out;
}

export interface RightPanel {
  /** The bundle the person is in, or null outside a bundle (home, search, admin). */
  readonly bundle: BundleSummary | null;
  readonly me: string;
  readonly can: BundleActions | null;
  /** A wiki page (memory/…): its latest changes. */
  readonly page: { readonly path: string; readonly changes: readonly ChangeRecord[]; readonly more: boolean } | null;
  /** A filed source (raw/…). */
  readonly source: string | null;
  readonly recent: readonly ChangeRecord[];
  /** Null when the bundle has no log yet, or it couldn't be read. */
  readonly log: readonly LogLine[] | null;
  /** This install's origin, for Copy link. */
  readonly origin: string;
  readonly now: Date;
}

const TRIGGER: Record<string, readonly [string, string]> = { ai: ["AI", "ai"], web: ["Web", "web"], scheduled: ["Scheduled", "scheduled"] };
const isMembers = (c: ChangeRecord) => c.meta.summary.startsWith("members: ");

function change(b: BundleSummary, c: ChangeRecord, can: BundleActions | null, now: Date, undo: boolean): Html {
  const [chip, cls] = isMembers(c) ? (["Members", "members"] as const) : (TRIGGER[c.meta.trigger] ?? ["AI", "ai"]);
  const undone = c.revertedBy !== null;
  const undoLink =
    undo && can?.write && !undone && !isMembers(c)
      ? html`<a class="btn ghost small undo" href="${bundleHref(b.id)}/undo/${encodeURIComponent(c.id)}" aria-label="Undo: ${c.meta.summary}" title="Undo">${ICON.undo}</a>`
      : "";
  return html`<li${undone ? trusted(' class="undone"') : ""}><span class="what">${c.meta.summary}</span><span class="meta"><span class="chip ${cls}">${chip}</span>${c.meta.actor.split("@")[0]} · <time datetime="${c.meta.time}">${when(c.meta.time, now)}</time>${undone ? " · Undone" : ""}</span>${undoLink}</li>`;
}

const copyButton = (url: string) =>
  html`<button class="btn ghost small js-only" type="button" data-action="copy-link" data-text="${url}">${ICON.link}Copy link</button>`;

export function rightPanel(r: RightPanel): Html {
  const head = html`<div class="right-head"><h2 id="right-h">Page and ${W.one}</h2><a class="icon-btn" href="#" data-action="close-right" aria-label="Close the panel">${SHELL_ICON.x}</a></div>`;
  const b = r.bundle;
  if (!b) return html`<aside class="right" id="right" aria-labelledby="right-h">${head}<p class="rp-empty">Open ${W.aOne} or a page to see its history, and the ${W.one}'s log and members.</p></aside>`;

  let page: Html | string = "";
  if (r.page) {
    const p = r.page;
    const rest = p.path.split("/").map(encodeURIComponent).join("/");
    const items = p.changes.length ? p.changes.map((c) => change(b, c, r.can, r.now, true)) : html`<li><span class="what">No changes yet.</span></li>`;
    page = html`<details class="rp" open><summary>Page ${SHELL_ICON.chev}</summary><div class="rp-body">
<section class="theirs-panel" id="theirs" aria-labelledby="theirs-h" hidden><h3 id="theirs-h">Their version</h3><div class="prose" id="theirs-body"></div><p class="small">Your text is unchanged in the editor. Save over theirs, or discard yours and keep this.</p></section>
<section><h3>History</h3><ul class="rp-changes">${items}</ul><p><a href="${bundleHref(b.id)}/history?page=${encodeURIComponent(p.path)}">Full history</a></p></section>
<section><h3>This page</h3><p class="path">${p.path}</p><div class="rp-row">${copyButton(r.origin + bundleHref(b.id, p.path))}${r.can?.write ? html`<a class="btn ghost small danger-text" href="${bundleHref(b.id)}/delete/${rest}">${ICON.trash}Delete page</a>` : ""}</div></section>
</div></details>`;
  } else if (r.source) {
    const rest = r.source.split("/").map(encodeURIComponent).join("/");
    page = html`<details class="rp" open><summary>Source ${SHELL_ICON.chev}</summary><div class="rp-body">
<section><h3>This source</h3><p class="path">${r.source}</p><div class="rp-row">${copyButton(r.origin + bundleHref(b.id, r.source))}${r.can?.removeSource ? html`<a class="btn ghost small danger-text" href="${bundleHref(b.id)}/remove/${rest}">${ICON.trash}Remove source</a>` : ""}</div></section>
</div></details>`;
  }

  const a = about(b, r.me);
  const recent = r.recent.length
    ? html`<ul class="rp-changes">${r.recent.map((c) => change(b, c, r.can, r.now, false))}</ul>`
    : html`<p class="small">No changes in the last ${RECENT.days} days.</p>`;
  const log = r.log?.length ? html`<ul>${r.log.map((l) => html`<li>${l.day ? html`<time datetime="${l.day}">${l.day}</time> · ` : ""}${l.text}</li>`)}</ul>` : html`<p class="small">Nothing yet.</p>`;
  const actions = [
    r.can?.members ? html`<a class="btn ghost small" href="${bundleHref(b.id)}/members">${ICON.users}Members</a>` : "",
    r.can?.write ? html`<a class="btn ghost small" href="${bundleHref(b.id)}/new">${ICON.plus}New page</a>` : "",
  ];
  const bundle = html`<details class="rp" open><summary>${W.One} ${SHELL_ICON.chev}</summary><div class="rp-body">
<section><h3>About</h3><dl><dt>${W.One}</dt><dd><a href="${bundleHref(b.id)}">${b.name}</a></dd><dt>For</dt><dd>${a.audience}</dd><dt>Your role</dt><dd>${ROLE[b.role]}</dd></dl></section>
<section><h3>Recent changes</h3>${recent}<p><a href="${bundleHref(b.id)}/history">Full history</a></p></section>
<details class="log"><summary>Log</summary><div class="log-body"><p class="note small">Written by 10x Wiki after every change. Read-only.</p>${log}<a href="${bundleHref(b.id, "memory/log.md")}">Full log</a></div></details>
${actions.some(Boolean) ? html`<div class="rp-row">${actions}</div>` : ""}
</div></details>`;
  return html`<aside class="right" id="right" aria-labelledby="right-h">${head}${page}${bundle}</aside>`;
}
