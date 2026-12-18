/**
 * The Download and Restore screens (S7). Install admins only: core refuses
 * everyone else. Every form posts to this origin with the session's form
 * token, which the host checks before the surface sees it.
 */
import { CLONE_SECONDS, type BundleInfo, type CloneLink, type DownloadReminder, type LastDownload, type RestoreChoice, type Restored } from "@10x-wiki/core";
import { adminTabs, when } from "./forms";
import { bundleHref, html, trusted, type Html, W } from "./html";
import { learnMore } from "./help";
import { banner, crumbs, ICON, type Banner } from "./views";

const csrfField = (token: string) => html`<input type="hidden" name="csrf" value="${token}">`;
const DAY = 24 * 3600 * 1000;

function ago(iso: string, now: Date): string {
  const days = Math.floor((now.getTime() - Date.parse(iso)) / DAY);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

/** The home page's reminder for install admins. */
export function reminderBanner(r: DownloadReminder, now: Date): Html {
  const title = r.last ? `Nobody has downloaded a copy of everything for ${r.days} days` : "Nobody has downloaded a copy of everything yet";
  return html`<div class="banner warn" role="status">${ICON.alert}<div><strong>${title}</strong><p>Nothing backs up the storage for you, so keep your own copy outside Cloudflare.${r.last ? html` The last one was ${when(r.last.time, now)}.` : ""}</p><p><a href="/admin/download">Download everything</a></p></div></div>`;
}

export interface DownloadView {
  readonly last: LastDownload | null;
  readonly bundles: readonly BundleInfo[];
  readonly csrf: string;
  readonly done?: Banner | null;
  readonly clonable: boolean;
}

export function downloadView(v: DownloadView, now: Date): Html {
  const last = v.last
    ? html`<p class="last-download">${ICON.clock}<span>Last download: <strong>${when(v.last.time, now)}</strong> (${ago(v.last.time, now)}), by ${v.last.by}.</span></p>`
    : html`<p class="last-download warn">${ICON.alert}<span><strong>Nobody has downloaded a copy yet.</strong></span></p>`;
  const options = v.bundles.map((b) => html`<option value="${b.id}">${b.name}${b.personal ? " (personal)" : ""}</option>`);
  return html`<main class="main">
<div class="page-head"><div><h1>Admin</h1></div>${learnMore("download")}</div>
${adminTabs("download")}
${banner(v.done)}
<section class="panel-section">
<h2>Download everything</h2>
<p>A zip of every ${W.one}, with its pages, sources, index and log; who belongs to each one, with their roles; and the install's audit log.</p>
<div class="notice">${ICON.shield}<div><p><strong>It includes personal ${W.many}.</strong> Like an export of every mailbox, it holds everyone's personal notes. Each personal ${W.one} tells its owner that an install admin can download it.</p><p><strong>Each download is recorded in the audit log</strong>, with your name and the time.</p></div></div>
<p>Nothing backs up the storage for you, so this download is your copy outside Cloudflare. Keep it somewhere safe; it may hold confidential notes.</p>
${last}
<form method="post" action="/admin/download">${csrfField(v.csrf)}<input type="hidden" name="do" value="download"><button class="btn" type="submit">${ICON.download}Download everything (zip)</button></form>
</section>
${
  v.clonable
    ? html`<section class="panel-section">
<h2>Clone ${W.aOne} with its history</h2>
<p>For someone comfortable with git: a command that copies one ${W.one} with every change ever made to it. It is read-only, works for 10 minutes, and is shown once. Each one is recorded in the audit log.</p>
${
  options.length
    ? html`<form class="inline-form clone" method="post" action="/admin/download">${csrfField(v.csrf)}<input type="hidden" name="do" value="clone"><label>${W.One}<select name="bundle">${options}</select></label><button class="btn ghost" type="submit">${ICON.link}Get a clone link</button></form>`
    : html`<p class="note">There are no ${W.many} yet.</p>`
}
</section>`
    : ""
}
<section class="panel-section">
<h2>Restore ${W.aOne} from a zip</h2>
<p>Put one ${W.one} from a download back, as a new ${W.one}. Nothing that's already here is changed.</p>
<p><a class="btn ghost" href="/admin/restore">${ICON.upload}Restore ${W.aOne} from a zip</a></p>
</section>
</main>`;
}

/** The clone command, shown once. The token is in a header, never in an address. */
export function cloneCommand(c: CloneLink, folder: string): string {
  return `git -c http.extraHeader="Authorization: Bearer ${c.token}" clone ${c.remote} ${folder}`;
}

export function cloneView(c: CloneLink, folder: string, now: Date): Html {
  return html`<main class="main">
${crumbs(["Admin", "/admin/people"], ["Download", "/admin/download"], "Clone link")}
<div class="title-row"><h1>Clone link for ${c.bundle.name}</h1>${learnMore("clone")}</div>
<div class="banner ok" role="status">${ICON.check}<div><strong>Here is the command. It's shown only this once.</strong><p>It is recorded in the audit log. If you lose it, get another.</p></div></div>
<p>Run it in a terminal on a computer with git. It makes a folder called <code>${folder}</code> with the ${W.one}'s files and every change ever made to it.</p>
<div class="copy-row"><label class="sr-only" for="clone-command">Clone command</label><input id="clone-command" type="text" readonly value="${cloneCommand(c, folder)}" spellcheck="false" autocomplete="off"><button class="btn small" type="button" data-copy="clone-command" hidden>${ICON.copy}Copy</button></div>
<ul class="facts">
<li>Works until <strong>${when(c.expiresAt, now)}</strong> (${CLONE_SECONDS / 60} minutes). Run it now.</li>
<li>Read-only: it can't change the ${W.one}.</li>
<li>Anyone with the command can copy the ${W.one} until then. Don't paste it into a chat or a shared document.</li>
</ul>
<p><a class="btn ghost" href="/admin/download">Back to Download</a></p>
</main>`;
}

export interface RestoreForm {
  readonly csrf: string;
  readonly problem?: Banner | null;
  /** After a zip with several bundles: which one? */
  readonly choices?: readonly RestoreChoice[] | null;
  readonly maxMb: number;
}

export function restoreView(f: RestoreForm): Html {
  const choose = f.choices?.length
    ? html`<fieldset class="choices"><legend>This zip holds ${f.choices.length} ${W.many}. Which one?</legend>${f.choices.map(
        (c, i) =>
          html`<label class="choice"><input type="radio" name="bundle" value="${c.folder}"${i === 0 ? trusted(" checked") : ""}><span><strong>${c.name}</strong>${c.personal ? html` <span class="chip personal">Personal</span>` : ""}<small>${c.files} file${c.files === 1 ? "" : "s"}</small></span></label>`,
      )}</fieldset><p class="note">Browsers forget a chosen file once the page changes, so choose the zip again below.</p>`
    : "";
  return html`<main class="main">
${crumbs(["Admin", "/admin/people"], ["Download", "/admin/download"], "Restore")}
<div class="title-row"><h1>Restore ${W.aOne} from a zip</h1>${learnMore("restore")}</div>
${banner(f.problem)}
<p class="lede">Choose a zip that Download everything gave you. One of its ${W.many} comes back as a new ${W.one}, with its pages and sources as one change. Nothing that's already here is changed.</p>
<ul class="facts">
<li>Roles come back for people who are members of this 10x Wiki. Anyone else is listed, so you can invite them.</li>
<li>If ${W.aOne} with that name is already here, the restored one gets "(restored <i>date</i>)" after its name.</li>
<li>As for any ${W.one}, you can't read it unless you have a role on it. Restoring is recorded in the audit log.</li>
<li>The zip can be up to ${f.maxMb} MB.</li>
</ul>
<form class="form" method="post" action="/admin/restore" enctype="multipart/form-data">${csrfField(f.csrf)}
${choose}
<label class="field"><span class="label">Zip file</span><input type="file" name="zip" accept=".zip,application/zip" required></label>
<div class="form-actions"><button class="btn" type="submit">${ICON.upload}Restore</button><a class="btn ghost" href="/admin/download">Cancel</a></div>
</form>
</main>`;
}

export function restoredView(r: Restored): Html {
  const ROLE: Record<string, string> = { viewer: "Viewer", contributor: "Contributor", admin: "Admin" };
  const roles = r.roles.length ? html`<p>Roles given back:</p><ul>${r.roles.map((x) => html`<li>${x.email} (${ROLE[x.role] ?? x.role})</li>`)}</ul>` : "";
  const skipped = r.skipped.length
    ? html`<div class="banner warn" role="status">${ICON.alert}<div><strong>${r.skipped.length === 1 ? "One role wasn't" : `${r.skipped.length} roles weren't`} given back</strong><p>${r.contentWritten ? `These people aren't members of this 10x Wiki. Invite them from People, then give them a role from the ${W.one}'s Members tab.` : `The ${W.one}'s content couldn't be written, so no roles were given.`}</p><ul>${r.skipped.map((x) => html`<li>${x.email} (${ROLE[x.role] ?? x.role})</li>`)}</ul></div></div>`
    : "";
  // A skills bank has skills, not pages or sources, and they all come back as drafts (D137).
  const skills = r.skillDrafts;
  const noun = skills === undefined ? W.one : "skills bank";
  const what = skills === undefined ? `${r.pages} page${r.pages === 1 ? "" : "s"} and ${r.sources} source${r.sources === 1 ? "" : "s"}` : `${skills} skill${skills === 1 ? "" : "s"}, all as drafts`;
  const drafts =
    skills === undefined || skills === 0
      ? ""
      : html`<p>None is published, so no one's AI uses ${skills === 1 ? "it" : "them"} yet. An admin of the skills bank reviews and publishes each one from Skills, Drafts.</p>`;
  return html`<main class="main">
${crumbs(["Admin", "/admin/people"], ["Download", "/admin/download"], "Restore")}
<h1>Restored ${r.bundle.name}</h1>
${
  r.contentWritten
    ? html`<div class="banner ok" role="status">${ICON.check}<div><strong>${r.bundle.name} is a new ${noun} with ${what}.</strong>${drafts}${r.renamedFrom ? html`<p>${W.AOne} called ${r.renamedFrom} is already here, so the restored one has a new name.</p>` : ""}${roles}</div></div>`
    : html`<div class="banner warn" role="alert">${ICON.alert}<div><strong>The ${noun} was created, but its content couldn't be written.</strong><p>Storage didn't answer. Nothing else changed. Try the restore again; the empty ${noun} can stay or be ignored.</p></div></div>`
}
${skipped}
${r.roles.length ? "" : html`<p>Nobody here has a role on it yet. Give someone a role from its Members tab.</p>`}
<div class="form-actions"><a class="btn" href="${bundleHref(r.bundle.id)}/members">${ICON.users}Members of ${r.bundle.name}</a><a class="btn ghost" href="/admin/download">Back to Download</a></div>
</main>`;
}
