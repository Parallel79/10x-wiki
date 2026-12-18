/**
 * The web app's edit and admin screens (spec 7, S6), from the approved mocks.
 *
 * Every form posts to this origin with the session's form token (checked by
 * the host before the surface sees the form) and changes nothing by itself:
 * the handlers call core, which decides. Buttons follow core's one table of
 * what each role may do (bundleActions), so a person sees only what core
 * would let them do.
 */
import { changeKind, DEFAULT_TERMS, isFolderMarker, isRaw, markerFolder, shownPath, TERM_LIMIT, termWord, type AuditEntry, type BundleActions, type BundleInfo, type BundleSummary, type ChangeRecord, type FrontmatterValue, type Member, type ReachChangeItem, type TermKey, type Terms } from "@10x-wiki/core";
import { bundleHref, html, longDate, shortDate, trusted, type Html, W } from "./html";
import { learnMore, type HelpTopic } from "./help";
import { banner, bundleTabs, crumbs, ICON, ROLE, type Banner, type InPlace } from "./views";

const csrfField = (token: string) => html`<input type="hidden" name="csrf" value="${token}">`;
const pathHref = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const selected = (on: boolean) => (on ? trusted(" selected") : "");

/** "5 Dec, 11:03 UTC": history and audit times, in UTC like the rest of the app. */
export function when(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${shortDate(iso, now)}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
}

// ── The editor (S6 decision 1) ────────────────────────────────────────────

/**
 * The rich editor's markup. The text goes in JSON-encoded (data-body) and
 * comes back JSON-encoded (body_json), so no line ending changes on the
 * way. Without its script the editor can't be used, and says so.
 */
function editor(body: string, label: string, placeholder: string, hideLabel = false): Html {
  const button = (cmd: string, title: string, content: Html | string, cls = "") =>
    html`<button type="button" data-cmd="${cmd}"${cls ? trusted(` class="${cls}"`) : ""} aria-label="${title}" title="${title}" aria-pressed="false" disabled>${content}</button>`;
  return html`<div class="field"><span class="${hideLabel ? "sr-only" : "label"}" id="editor-label">${label}</span>
<div class="editor" data-editor data-labelledby="editor-label" data-body="${JSON.stringify(body)}" data-placeholder="${placeholder}">
<div class="toolbar" role="toolbar" aria-label="Formatting"><select data-cmd="style" aria-label="Text style" disabled><option value="paragraph">Paragraph</option><option value="heading">Heading</option><option value="subheading">Subheading</option><option value="" hidden>Mixed</option></select><span class="sep"></span>${button("bold", "Bold", "B", "b")}${button("italic", "Italic", "I", "i")}${button("link", "Link", ICON.link)}<span class="sep"></span>${button("bullet", "Bulleted list", ICON.list)}${button("ordered", "Numbered list", ICON.olist)}${button("quote", "Quote", ICON.quote)}<span class="sep end"></span>${button("undo", "Undo typing", ICON.undo)}${button("redo", "Redo typing", ICON.redo)}</div>
<div class="link-panel" hidden><label>Link to<input type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://… or a page, such as pricing.md"></label><button type="button" class="btn small" data-link="apply">Apply</button><button type="button" class="btn small ghost" data-link="remove">Remove link</button><button type="button" class="btn small ghost" data-link="cancel">Cancel</button></div>
<div class="editor-mount"></div>
<p class="editor-needs-js">Loading the editor. It needs JavaScript: if this message stays, turn JavaScript on for this site and reload the page.</p>
</div></div>
<input type="hidden" name="body_json" value="">`;
}

const text = (v: FrontmatterValue | undefined): v is string => typeof v === "string" && v.trim() !== "";
const list = (v: FrontmatterValue | undefined): string[] => (Array.isArray(v) ? v.filter(text) : text(v) ? [v] : []);

/** What the editor keeps as it is: sources, kind, filing. */
function keptDetails(data: Readonly<Record<string, FrontmatterValue>> | null): Html | string {
  if (!data) return "";
  const parts: string[] = [];
  const sources = list(data.sources).map((s) => {
    const day = /^session:(\d{4}-\d{2}-\d{2})$/.exec(s);
    return day ? `conversation on ${longDate(day[1]!)}` : s;
  });
  if (sources.length) parts.push(`Sources: ${sources.join(", ")}`);
  if (text(data.type)) parts.push(`Kind: ${data.type.charAt(0).toUpperCase()}${data.type.slice(1)}`);
  const g = data.generated;
  if (g && typeof g === "object" && !Array.isArray(g) && text(g.at)) parts.push(`Filed ${longDate(g.at)}${text(g.by) ? ` by ${g.by}` : ""}`);
  return parts.length ? html`<div class="kept"><strong>Kept as they are</strong><span>${parts.join(" · ")}</span></div>` : "";
}

export interface EditForm {
  readonly bundle: BundleSummary;
  readonly path: string;
  /** The page title as it reads now, for the breadcrumb. */
  readonly pageTitle: string;
  readonly title: string;
  readonly description: string;
  readonly summary: string;
  /** The text below the frontmatter: as stored, or the person's own after a refused save. */
  readonly body: string;
  readonly baseRevision: string;
  readonly data: Readonly<Record<string, FrontmatterValue>> | null;
  readonly csrf: string;
  readonly problem?: Banner | null;
  /** After a stale save (gate A9): the version saved meanwhile, rendered. */
  readonly theirs?: { readonly html: Html; readonly by: string; readonly at: string; readonly trigger: string } | null;
}

export function editView(f: EditForm, now: Date): Html {
  const b = f.bundle;
  const page = bundleHref(b.id, f.path);
  const clash = f.theirs
    ? banner({
        kind: "warn",
        title: "Not saved. Someone changed this page while you were editing.",
        help: "savingAndEditing",
        lines: [
          `${f.theirs.by.split("@")[0]}${f.theirs.trigger === "ai" ? "'s AI" : f.theirs.trigger === "obsidian" ? "'s Obsidian" : ""} saved it at ${when(f.theirs.at, now)}. Your text is below, exactly as you left it. Their version is under it.`,
          "Copy anything you want to keep from theirs into yours, then save. Saving replaces their version; it stays in the page's history, and Undo brings it back.",
        ],
      })
    : banner(f.problem);
  return html`<main class="main">
${crumbs([W.Many, "/"], [b.name, bundleHref(b.id)], [f.pageTitle, page], "Edit")}
<h1>Edit page</h1>
${clash}
<form class="form" method="post" action="${bundleHref(b.id)}/edit/${pathHref(f.path)}">
${csrfField(f.csrf)}<input type="hidden" name="base" value="${f.baseRevision}">
<label class="field"><span class="label">Title</span><input type="text" name="title" value="${f.title}" required maxlength="200"></label>
<label class="field"><span class="label">Description</span><input type="text" name="description" value="${f.description}" required maxlength="200"><span class="hint">One line. Shown in the index and in search.</span></label>
${editor(f.body, f.theirs ? "Page (your text)" : "Page", "Write the page.")}
${keptDetails(f.data)}
<label class="field"><span class="label">What did you change?</span><input type="text" name="summary" value="${f.summary}" maxlength="200" placeholder="Edited ${f.title}"><span class="hint">Shown in the ${W.one}'s history.</span></label>
<div class="form-actions"><button class="btn" type="submit" data-needs-editor disabled>${f.theirs ? "Save over their version" : "Save"}</button><a class="btn ghost" href="${page}">${f.theirs ? "Discard my changes" : "Cancel"}</a><span class="small">Saving makes a change anyone with a role can see and undo.</span></div>
</form>
${f.theirs ? html`<details class="theirs" open><summary>Their version <small>saved ${when(f.theirs.at, now)} by ${f.theirs.by}${f.theirs.trigger === "ai" ? ", through AI" : f.theirs.trigger === "obsidian" ? ", from Obsidian" : ""}</small></summary><div class="prose">${f.theirs.html}</div></details>` : ""}
</main>`;
}

export interface InPlaceForm {
  readonly bundle: string;
  readonly path: string;
  readonly title: string;
  readonly description: string;
  /** The text below the frontmatter, as stored. */
  readonly body: string;
  readonly baseRevision: string;
  readonly csrf: string;
  readonly editing: boolean;
}

/**
 * Edit in place (UI-SPEC 2.3, 2.4): the same fields the edit page posts,
 * to the same route. shell.js sends them with fetch and shows the answer in
 * the save bar; without it the editor can't load and Save stays disabled,
 * as on the edit page.
 */
export function inPlace(f: InPlaceForm): InPlace {
  const page = bundleHref(f.bundle, f.path);
  return {
    action: `${bundleHref(f.bundle)}/edit/${pathHref(f.path)}`,
    editing: f.editing,
    hidden: html`${csrfField(f.csrf)}<input type="hidden" name="base" value="${f.baseRevision}">`,
    head: html`<div class="title-wrap"><span class="edit-flag">${ICON.edit}Editing</span></div>
<label class="sr-only" for="ed-title">Title</label><input id="ed-title" class="title-input" type="text" name="title" value="${f.title}" required maxlength="200" autocomplete="off" aria-describedby="err-title">
<p class="field-err" id="err-title" hidden></p>
<label class="sr-only" for="ed-desc">Description</label><input id="ed-desc" class="desc-input" type="text" name="description" value="${f.description}" required maxlength="200" autocomplete="off" placeholder="One line. Shown in the index and in search.">`,
    editor: editor(f.body, "Page", "Write the page.", true),
    bar: html`<div class="savebar edit-part" id="savebar"><div class="savebar-in">
<div class="state" id="save-state" tabindex="-1"><span class="msg"><span>Editing</span><small>Saving makes a change anyone with a role can see and undo.</small></span></div>
<label class="summary"><span class="sr-only">What did you change?</span><input type="text" name="summary" value="" maxlength="200" placeholder="What did you change? (optional)"></label>
<div class="btns" id="save-btns"><a class="btn ghost" href="${page}" data-action="done">Done</a><button class="btn" type="submit" data-needs-editor disabled>Save</button></div>
</div></div>`,
  };
}

export const KINDS = ["reference", "decision", "person", "project", "meeting", "process", "note"] as const;

export interface NewPageForm {
  readonly bundle: BundleSummary;
  readonly title: string;
  readonly description: string;
  readonly kind: string;
  readonly file: string;
  /** The folder New page was opened in, from the panel: the file name follows the title inside it. */
  readonly folder?: string;
  readonly body: string;
  readonly csrf: string;
  readonly problem?: Banner | null;
}

export function newPageView(f: NewPageForm): Html {
  const b = f.bundle;
  return html`<main class="main">
${crumbs([W.Many, "/"], [b.name, bundleHref(b.id)], "New page")}
<h1>New page</h1>
${banner(f.problem)}
<form class="form" method="post" action="${bundleHref(b.id)}/new">
${csrfField(f.csrf)}
<label class="field"><span class="label">Title</span><input type="text" name="title" value="${f.title}" required maxlength="200" data-title></label>
<label class="field"><span class="label">Description</span><input type="text" name="description" value="${f.description}" required maxlength="200" placeholder="One line: what this page is about"></label>
<div class="inline-form two"><label>Kind<select name="kind">${KINDS.map((k) => html`<option value="${k}"${selected(k === f.kind)}>${k.charAt(0).toUpperCase()}${k.slice(1)}</option>`)}</select></label><label>File name<span class="with-prefix"><span>memory/</span><input type="text" name="file" value="${f.file}" placeholder="from the title" spellcheck="false" data-file${f.folder ? html` data-folder="${f.folder}"` : ""}></span></label></div>
${editor(f.body, "Page", "Write the page. Say where it came from and when, for example “Agreed in the leadership meeting on 5 December 2026.”")}
<div class="form-actions"><button class="btn" type="submit" data-needs-editor disabled>Create page</button><a class="btn ghost" href="${bundleHref(b.id)}">Cancel</a></div>
</form>
</main>`;
}

// ── Confirm steps ─────────────────────────────────────────────────────────

const confirmBox = (icon: Html, warn: boolean, title: string, lines: (string | Html)[], form: Html, help?: HelpTopic) =>
  html`<main class="center"><div class="message"><div class="badge-icon${warn ? " warn" : ""}">${icon}</div><h1>${title}</h1>${lines.map((l) => html`<p>${l}</p>`)}${form}${help ? html`<p class="small">${learnMore(help)}</p>` : ""}</div></main>`;

export function deleteConfirm(b: BundleSummary, path: string, title: string, revision: string, csrf: string): Html {
  return confirmBox(
    ICON.trash,
    true,
    `Delete “${title}”?`,
    [`It leaves the ${W.one}'s index and search. It stays in the ${W.one}'s history, and Undo brings it back.`],
    html`<form class="actions" method="post" action="${bundleHref(b.id)}/delete/${pathHref(path)}">${csrfField(csrf)}<input type="hidden" name="base" value="${revision}"><button class="btn danger" type="submit">Delete page</button><a class="btn ghost" href="${bundleHref(b.id, path)}">Cancel</a></form>`,
  );
}

/** Deleting a file whose name has hidden characters (FIX-PLAN D-L). It can't be opened, so the name is all there is to show. */
export function stuckConfirm(b: BundleSummary, path: string, csrf: string): Html {
  return confirmBox(
    ICON.trash,
    true,
    `Delete this ${isRaw(path) ? "source" : "page"}?`,
    [
      html`Its name is <code>${shownPath(path)}</code>. It was saved before names were checked, and nobody can open it.`,
      `It stays in the ${W.one}'s history and in any download. Only ${W.aOne} admin can undo this, and undoing it brings the name back.`,
    ],
    html`<form class="actions" method="post" action="${bundleHref(b.id)}/delete/${pathHref(path)}">${csrfField(csrf)}<button class="btn danger" type="submit">Delete</button><a class="btn ghost" href="${bundleHref(b.id)}">Cancel</a></form>`,
  );
}

export function undoConfirm(b: BundleSummary, change: string, found: ChangeRecord | null, titles: ReadonlyMap<string, string>, now: Date, csrf: string): Html {
  const all = (found?.paths ?? []).filter((p) => p.startsWith("memory/") && p !== "memory/index.md" && p !== "memory/log.md");
  const pages = all.filter((p) => !isFolderMarker(p));
  // A New folder change (D174): its .keep isn't a page.
  const kept = all.filter(isFolderMarker).map(markerFolder);
  const names = pages.map((p) => titles.get(p) ?? p.slice("memory/".length));
  const sources = (found?.paths ?? []).filter((p) => p.startsWith("raw/")).length;
  const lines: string[] = [];
  if (found) {
    const what = names.length === 1 ? `1 page` : `${names.length} pages`;
    if (names.length) lines.push(`This puts back ${what} as they were before ${when(found.meta.time, now)}: ${names.join(", ")}.${sources ? " Sources it filed stay." : ""}`);
    else if (kept.length) lines.push(`This takes away the folder ${kept.join(", ")}, added ${when(found.meta.time, now)}. Pages saved in it since then stay, and so does the folder while it holds them.`);
    else lines.push(`This reverses the change made ${when(found.meta.time, now)}.`);
  } else lines.push("This reverses that change, as long as no later change touched the same pages.");
  lines.push("The undo is a new change in the history. It can be undone too.");
  return confirmBox(
    ICON.undo,
    false,
    found ? `Undo “${found.meta.summary}”?` : "Undo this change?",
    lines,
    html`<form class="actions" method="post" action="${bundleHref(b.id)}/undo/${encodeURIComponent(change)}">${csrfField(csrf)}<button class="btn" type="submit">Undo this change</button><a class="btn ghost" href="${bundleHref(b.id)}/history">Cancel</a></form>`,
    "undo",
  );
}

export function removeSourceConfirm(b: BundleSummary, path: string, citedBy: readonly string[], titles: ReadonlyMap<string, string>, csrf: string): Html {
  const cites = citedBy.length
    ? html`<p>${citedBy.length === 1 ? "1 page still cites it" : `${citedBy.length} pages still cite it`}: ${citedBy.map((p, i) => html`${i ? (i === citedBy.length - 1 ? " and " : ", ") : ""}<a href="${bundleHref(b.id, p)}">${titles.get(p) ?? p}</a>`)}. Their link to it will stop working.</p>`
    : html`<p>No page cites it.</p>`;
  return html`<div class="message wide"><h2>Remove this source?</h2>${cites}<p>It stays in this ${W.one}'s history and in any clone or export of the history. Undo puts it back.</p>
<form class="actions" method="post" action="${bundleHref(b.id)}/remove/${pathHref(path)}">${csrfField(csrf)}<button class="btn danger" type="submit">Remove source</button><a class="btn ghost" href="${bundleHref(b.id, path)}">Cancel</a></form></div>`;
}

// ── History ───────────────────────────────────────────────────────────────

const TRIGGER = { ai: ["AI", "ai"], web: ["Web", "web"], scheduled: ["Scheduled", "scheduled"], obsidian: ["Obsidian", "obsidian"] } as const;
/** From the kind core recorded, never the summary the caller wrote (D85). */
export const isMembers = (c: ChangeRecord) => changeKind(c) === "members";
/** Undo shows where core would allow it: nothing to undo in a membership change; a source removal is a bundle admin's (AZ2). */
export const undoable = (c: ChangeRecord, can: BundleActions | null): boolean =>
  !!can?.write && !isMembers(c) && (changeKind(c) !== "remove" || can.removeSource);
/** How a change came in, always; and "Members" beside it for a membership change (D85). */
export function changeChips(c: ChangeRecord): Html {
  const [chip, cls] = TRIGGER[c.meta.trigger] ?? TRIGGER.ai;
  // An Obsidian change names its device (plugin spec S-5): what the device called itself.
  const device = c.meta.trigger === "obsidian" && c.meta.device ? html`<span class="chip device">${c.meta.device}</span>` : "";
  return html`<span class="chip ${cls}">${chip}</span>${device}${isMembers(c) ? html`<span class="chip members">Members</span>` : ""}`;
}
const generated = (p: string) => p === "memory/index.md" || p === "memory/log.md";

export interface HistoryView {
  readonly bundle: BundleSummary;
  readonly can: BundleActions;
  readonly changes: readonly ChangeRecord[];
  readonly more: boolean;
  readonly titles: ReadonlyMap<string, string>;
  /** One page's history, or the whole bundle's. */
  readonly page: { readonly path: string; readonly title: string } | null;
  readonly done?: Banner | null;
}

export function historyView(h: HistoryView, now: Date): Html {
  const b = h.bundle;
  const rows = h.changes.map((c) => {
    const pages = c.paths.filter((p) => p.startsWith("memory/") && !generated(p));
    const sources = c.paths.filter((p) => p.startsWith("raw/")).length;
    const undone = c.revertedBy !== null;
    const undo = undoable(c, h.can) && !undone ? html`<a class="btn small ghost" href="${bundleHref(b.id)}/undo/${encodeURIComponent(c.id)}">${ICON.undo}Undo</a>` : "";
    return html`<li${undone ? trusted(' class="undone"') : ""}><div><div class="what">${c.meta.summary}</div>${
      pages.length || sources
        ? html`<div class="pages">${pages.map((p) => (h.titles.has(p) ? html`<a href="${bundleHref(b.id, p)}">${h.titles.get(p)}</a>` : html`<span>${isFolderMarker(p) ? `Folder ${markerFolder(p)}` : p.slice("memory/".length)}</span>`))}${sources ? html`<span class="small">+${sources} source${sources === 1 ? "" : "s"}</span>` : ""}</div>`
        : ""
    }<div class="meta">${changeChips(c)}${c.meta.actor.split("@")[0]} · <time datetime="${c.meta.time}">${when(c.meta.time, now)}</time></div></div><div>${undone ? html`<div class="state">Undone</div>` : undo}</div></li>`;
  });
  const list = rows.length ? html`<ul class="history">${rows}</ul>` : html`<div class="empty"><h2>No changes yet</h2><p>Changes appear here when pages are saved, from your AI or here.</p></div>`;
  return html`<main class="main">
${crumbs([W.Many, "/"], [b.name, bundleHref(b.id)], ...(h.page ? [[h.page.title, bundleHref(b.id, h.page.path)] as const, "History"] : ["History"]))}
<div class="title-row"><h1>${h.page ? `History of ${h.page.title}` : b.name}</h1>${learnMore("history")}</div>
${h.page ? "" : bundleTabs(b.id, "history", h.can)}
${banner(h.done)}
${list}
${h.more ? html`<p class="note">Showing the latest ${h.changes.length} changes. Older ones are in the ${W.one}'s <a href="${bundleHref(b.id, "memory/log.md")}">log</a>.</p>` : ""}
</main>`;
}

// ── Members of a bundle ───────────────────────────────────────────────────

const avatar = (email: string) => html`<span class="avatar" aria-hidden="true">${(email[0] ?? "?").toUpperCase()}</span>`;

export interface Invited {
  readonly email: string;
  readonly role: string;
  readonly where: string | null;
  readonly link: string;
}

function inviteBox(i: Invited): Html {
  const said = i.where ? `${i.email} is now ${/^[AEIOU]/.test(i.role) ? "an" : "a"} ${i.role} on ${i.where}.` : `${i.email} is now a member of this 10x Wiki.`;
  return html`<div class="invite" role="status"><p><strong>${said}</strong> Send them this link. They sign in with that email and a one-time code.</p>
<div class="copy-row"><label class="sr-only" for="invite-link">Sign-in link</label><input id="invite-link" type="text" readonly value="${i.link}"><button class="btn small" type="button" data-copy="invite-link" hidden>${ICON.copy}Copy link</button></div>
<p class="small">Suggested message: “I've added you${i.where ? ` to ${i.where}` : ""} on our 10x Wiki. Sign in with ${i.email} here: ${i.link}”</p></div>`;
}

export interface MembersView {
  readonly bundle: BundleInfo;
  readonly summary: BundleSummary | null;
  readonly can: BundleActions;
  readonly members: readonly Member[];
  readonly me: string;
  readonly csrf: string;
  readonly done?: Banner | null;
  readonly invited?: Invited | null;
}

const roleSelect = (name: string, current: string | null, roles: readonly [string, string][], label: string) =>
  html`<select name="${name}" aria-label="${label}">${roles.map(([v, l]) => html`<option value="${v}"${selected(v === current)}>${l}</option>`)}</select>`;
const BUNDLE_ROLES: [string, string][] = [
  ["viewer", "Viewer"],
  ["contributor", "Contributor"],
  ["admin", "Admin"],
];

export function membersView(m: MembersView): Html {
  const b = m.bundle;
  const action = `${bundleHref(b.id)}/members`;
  const owner = b.personal ? b.owner.toLowerCase() : null;
  const rows = [...m.members]
    .sort((x, y) => x.email.localeCompare(y.email))
    .map((p) => {
      const you = p.email === m.me.toLowerCase() ? html` <span class="you">(you)</span>` : "";
      const isOwner = p.email === owner;
      const controls = isOwner
        ? html`<span class="small">Owner · Admin</span><span></span>`
        : html`<form class="role-form" method="post" action="${action}">${csrfField(m.csrf)}<input type="hidden" name="do" value="role"><input type="hidden" name="email" value="${p.email}">${roleSelect("role", p.role, BUNDLE_ROLES, `Role of ${p.email}`)}<button class="btn small ghost" type="submit">Save</button></form><form method="post" action="${action}">${csrfField(m.csrf)}<input type="hidden" name="do" value="remove"><input type="hidden" name="member" value="${p.id}"><button class="btn small ghost danger-text" type="submit" aria-label="Remove ${p.email}">Remove</button></form>`;
      return html`<li><div class="who">${avatar(p.email)}<span>${p.email}${you}</span></div>${controls}</li>`;
    });
  const left = b.personal && owner !== null && !m.members.some((p) => p.email === owner);
  const personalNote = left
    ? html`<p class="note">These are the notes of ${b.owner}, who left. If that email is invited again, its new holder gets a new, empty personal ${W.one}, not this one. Only install admins give roles here, and every grant is recorded in the audit log.</p>`
    : b.personal
    ? html`<p class="note">This is ${b.owner}'s personal ${W.one}. Only install admins give roles here, every grant is recorded in the audit log, and the owner always keeps Admin.</p>`
    : b.kind === "skills"
    ? html`<p class="note">Everyone in this 10x Wiki can read published skills, whatever their role here. Contributors here write and propose drafts; admins here review, publish, roll back and retire skills. They must already be a member of this 10x Wiki.</p>`
    : html`<p class="note">They must already be a member of this 10x Wiki. To invite someone new, ask an install admin.</p>`;
  const trail = b.kind === "skills" ? crumbs(["Skills", "/skills"], "Members") : crumbs([W.Many, "/"], m.can.read ? [b.name, bundleHref(b.id)] : b.name, "Members");
  return html`<main class="main">
${trail}
<div class="title-row"><h1>${b.name}</h1>${learnMore(b.kind === "skills" ? "makeSkillsBank" : "members")}</div>
${bundleTabs(b.id, "members", m.can, undefined, m.members.length)}
${banner(m.done)}
${m.invited ? inviteBox(m.invited) : ""}
<div class="section-head"><h2>Add someone</h2></div>
<form class="inline-form" method="post" action="${action}">${csrfField(m.csrf)}<input type="hidden" name="do" value="add"><label>Email<input type="email" name="email" required autocomplete="off" placeholder="name@company.com"></label><label>Role${roleSelect("role", "viewer", BUNDLE_ROLES, "Role")}</label><button class="btn" type="submit">Add</button></form>
${personalNote}
<div class="section-head"><h2>Members</h2></div>
<ul class="people">${rows}</ul>
</main>`;
}

// ── Admin (install admins) ────────────────────────────────────────────────

type AdminTab = "people" | "bundles" | "audit" | "download" | "health" | "settings";
export const adminTabs = (current: AdminTab, people?: number, bundles?: number) => {
  const tab = (id: AdminTab, label: string, count?: number) =>
    html`<a href="/admin/${id}"${current === id ? trusted(' aria-current="page"') : ""}>${label}${count !== undefined ? html` <span class="count">${count}</span>` : ""}</a>`;
  return html`<nav class="tabs" aria-label="Admin">${tab("people", "People", people)}${tab("bundles", W.Many, bundles)}${tab("audit", "Audit log")}${tab("download", "Download")}${tab("health", "Health")}${tab("settings", "Settings")}</nav>`;
};

export interface PeopleView {
  readonly people: readonly (Member & { bundles: number })[];
  readonly bundles: readonly { id: string; name: string; personal: boolean }[];
  readonly me: string;
  readonly csrf: string;
  readonly done?: Banner | null;
  readonly invited?: Invited | null;
}

const INSTALL_ROLES: [string, string][] = [
  ["member", "Member"],
  ["admin", "Admin"],
];

export function peopleView(v: PeopleView): Html {
  const rows = [...v.people]
    .sort((x, y) => x.email.localeCompare(y.email))
    .map((p) => {
      const you = p.email === v.me.toLowerCase();
      const count = `${p.bundles} ${p.bundles === 1 ? W.one : W.many}`;
      return html`<li><div class="who">${avatar(p.email)}<span>${p.email}${you ? html` <span class="you">(you)</span>` : ""}<small>${count}</small></span></div><form class="role-form" method="post" action="/admin/people">${csrfField(v.csrf)}<input type="hidden" name="do" value="role"><input type="hidden" name="member" value="${p.id}">${roleSelect("role", p.role, INSTALL_ROLES, `Install role of ${p.email}`)}<button class="btn small ghost" type="submit">Save</button></form>${
        you
          ? html`<a class="btn small ghost" href="/account/connections">Apps</a>`
          : html`<a class="btn small ghost" href="/admin/connections?member=${encodeURIComponent(p.id)}" aria-label="Connected apps of ${p.email}">Apps</a><form method="post" action="/admin/people">${csrfField(v.csrf)}<input type="hidden" name="do" value="remove"><input type="hidden" name="member" value="${p.id}"><button class="btn small ghost danger-text" type="submit" aria-label="Remove ${p.email}">Remove</button></form>`
      }</li>`;
    });
  const shared = v.bundles.filter((b) => !b.personal);
  return html`<main class="main">
<div class="page-head"><div><h1>Admin</h1><p class="lede">Who belongs to this 10x Wiki, its ${W.many}, and the audit log. Being an admin gives you no role in any ${W.one}; if you give yourself one, that is recorded.</p></div>${learnMore("people")}</div>
${adminTabs("people", v.people.length, v.bundles.length)}
${banner(v.done)}
${v.invited ? inviteBox(v.invited) : ""}
<div class="section-head"><h2>Invite someone</h2></div>
<form class="form tight" method="post" action="/admin/people">${csrfField(v.csrf)}<input type="hidden" name="do" value="invite">
<div class="inline-form"><label>Email<input type="email" name="email" required autocomplete="off" placeholder="name@company.com"></label><label>Install role${roleSelect("install_role", "member", INSTALL_ROLES, "Install role")}</label><span></span></div>
<div class="inline-form"><label>Also add to ${W.one} (optional)<select name="bundle"><option value="">None</option>${shared.map((b) => html`<option value="${b.id}">${b.name}</option>`)}</select></label><label>Role there${roleSelect("bundle_role", "viewer", BUNDLE_ROLES, `Role in the ${W.one}`)}</label><button class="btn" type="submit">Invite</button></div>
</form>
<p class="note">Inviting adds them to the member list; no email is sent. Send them the sign-in link yourself.</p>
<div class="section-head"><h2>People</h2></div>
<ul class="people">${rows}</ul>
</main>`;
}

export interface BundlesView {
  readonly bundles: readonly { bundle: BundleInfo; members: number; admins: readonly string[]; former?: boolean }[];
  readonly people: number;
  readonly done?: Banner | null;
}

export function bundlesView(v: BundlesView, now: Date): Html {
  const rows = v.bundles.map(({ bundle: b, members, admins, former }) => {
    const who = admins.map((a) => a.split("@")[0]).join(", ");
    const meta = former
      ? `${b.owner} left · their notes stay here · ${members ? `${members} with access` : "nobody has access"} · giving anyone a role here is recorded in the audit log`
      : b.personal
      ? `Owner: ${b.owner.split("@")[0]} · giving anyone a role here is recorded in the audit log`
      : `${admins.length === 1 ? "Admin" : "Admins"}: ${who || "none"} · ${members} member${members === 1 ? "" : "s"} · created ${shortDate(b.createdAt, now)}`;
    return html`<li><div><div class="name">${b.name}${b.personal ? html` <span class="chip personal">${former ? "Personal · left" : "Personal"}</span>` : ""}${b.kind === "skills" ? html` <span class="chip role">Skills</span>` : ""}</div><div class="meta">${meta}</div></div><a class="btn small ghost" href="${bundleHref(b.id)}/members">${ICON.users}Members</a></li>`;
  });
  return html`<main class="main">
<div class="page-head"><div><h1>Admin</h1></div><div class="page-actions">${learnMore("banks")}<a class="btn small" href="/admin/bundles/new">${ICON.plus}Create ${W.one}</a></div></div>
${adminTabs("bundles", v.people, v.bundles.length)}
${banner(v.done)}
<ul class="admin-list spaced">${rows}</ul>
</main>`;
}

export interface NewBundleForm {
  readonly name: string;
  readonly description: string;
  readonly audience: string;
  readonly firstAdmin: string;
  readonly csrf: string;
  readonly problem?: Banner | null;
  /** The creator's AI app connections, for "Let your AI apps change it" (D141). Shown only while they are the first admin. */
  readonly apps?: readonly { readonly id: string; readonly host: string; readonly app: string; readonly created: string }[];
  /** Which of them are ticked: all of them, unless the form came back with the person's own choice. */
  readonly ticked?: ReadonlySet<string> | null;
  /** The creator's email, to show the box only when they are the first admin. */
  readonly creator?: string;
}

/** "Let your AI apps change it" (D141): the creator's AI apps, ticked, when they are the first admin. */
function appsBox(f: NewBundleForm, now: Date): Html | "" {
  if (!f.apps?.length || !f.creator || f.firstAdmin.trim().toLowerCase() !== f.creator.toLowerCase()) return "";
  const box = (a: NonNullable<NewBundleForm["apps"]>[number]) =>
    html`<label class="choice"><input type="checkbox" name="connection" value="${a.id}"${f.ticked && !f.ticked.has(a.id) ? "" : trusted(" checked")}> <span><strong>${a.host}</strong> <small>calls itself ${a.app}; connected ${shortDate(a.created, now)}</small></span></label>`;
  return html`<fieldset class="choices"><legend>Let your AI apps change it</legend><input type="hidden" name="apps_offered" value="1">
${f.apps.map(box)}
<p class="hint">They save as you. You can change this later under Connected apps.</p>
</fieldset>`;
}

export function newBundleView(f: NewBundleForm, now: Date = new Date()): Html {
  return html`<main class="main">
${crumbs(["Admin", "/admin/people"], [W.Many, "/admin/bundles"], "Create")}
<div class="title-row"><h1>Create ${W.one}</h1>${learnMore("banks")}</div>
${banner(f.problem)}
<form class="form" method="post" action="/admin/bundles/new">${csrfField(f.csrf)}
<label class="field"><span class="label">Name</span><input type="text" name="name" value="${f.name}" required maxlength="80"><span class="hint">Must differ from every other ${W.one}'s name. People and AIs pick ${W.many} by name.</span></label>
<label class="field"><span class="label">What goes in it</span><input type="text" name="description" value="${f.description}" required maxlength="200" placeholder="Roadmap, specs and product decisions."></label>
<label class="field"><span class="label">Who it's for</span><input type="text" name="audience" value="${f.audience}" required maxlength="120" placeholder="Product and engineering"></label>
<label class="field"><span class="label">First admin</span><input type="email" name="first_admin" value="${f.firstAdmin}" required><span class="hint">Admins manage its members. As an install admin you can't read ${W.aOne} unless you give yourself a role, and that is recorded in the audit log.</span></label>
${appsBox(f, now)}
<div class="form-actions"><button class="btn" type="submit">Create ${W.one}</button><a class="btn ghost" href="/admin/bundles">Cancel</a></div>
</form>
</main>`;
}

export interface SettingsForm {
  /** What the fields show: the saved words, or what was just typed when it was refused. */
  readonly one: string;
  /** Where AI apps may send access (F4), and what was typed when adding one was refused. */
  readonly hosts: readonly string[];
  readonly host: string;
  readonly many: string;
  /** The words in use now. */
  readonly current: Terms;
  readonly csrf: string;
  readonly done?: Banner | null;
}

/** Admin → Settings: what this install calls a bundle (D75). */
export function settingsView(f: SettingsForm): Html {
  const isDefault = f.current.one === DEFAULT_TERMS.one && f.current.many === DEFAULT_TERMS.many;
  const say = (k: TermKey) => termWord(k, f.current);
  return html`<main class="main">
<div class="page-head"><div><h1>Admin</h1></div>${learnMore("settings")}</div>
${adminTabs("settings")}
${banner(f.done)}
<section class="panel spaced settings">
<h2>What people call ${W.many}</h2>
<p>Each ${W.one} holds what your company knows about one subject. Choose the word your people will recognise. It is used everywhere in the web app, and connected AI apps are told to use it too.</p>
<p class="note">The technical name stays "bundle", from the Open Knowledge Format: in the AI tools' names, in addresses (/b/…) and in downloads.</p>
<form class="form" method="post" action="/admin/settings">${csrfField(f.csrf)}
<label class="field"><span class="label">For one</span><input type="text" name="one" value="${f.one}" required minlength="2" maxlength="${TERM_LIMIT}" autocomplete="off" spellcheck="false"><span class="hint">As it reads in the middle of a sentence, for example: ${DEFAULT_TERMS.one}, team space, notebook.</span></label>
<label class="field"><span class="label">For more than one</span><input type="text" name="many" value="${f.many}" required minlength="2" maxlength="${TERM_LIMIT}" autocomplete="off" spellcheck="false"></label>
<p class="hint">People see it like this now: “Your ${say("many")}”, “Create ${say("one")}”, “Ask ${say("aOne")} admin”.</p>
<div class="form-actions"><button class="btn" type="submit" name="do" value="terms">Save</button>${isDefault ? "" : html`<button class="btn ghost" type="submit" name="do" value="reset">Go back to “${DEFAULT_TERMS.one}”</button>`}</div>
</form>
</section>
<section class="panel spaced settings" id="apps">
<h2>AI apps that may connect</h2>
<p>An AI app connects by sending people's access to its own address. Only apps at these addresses may connect. Anyone can name an app anything, so the address is what counts. ${learnMore("allowedApps")}</p>
<ul class="hosts">${f.hosts.map((h) => html`<li><code>${h}</code><form method="post" action="/admin/settings#apps">${csrfField(f.csrf)}<input type="hidden" name="host" value="${h}"><button class="btn small ghost danger-text" type="submit" name="do" value="remove_host" aria-label="Stop allowing ${h}">Remove</button></form></li>`)}</ul>
${f.hosts.length ? "" : html`<p class="note">No AI app can connect.</p>`}
<form class="form tight" method="post" action="/admin/settings#apps">${csrfField(f.csrf)}
<label class="field"><span class="label">Add an address</span><input type="text" name="host" value="${f.host}" maxlength="253" autocomplete="off" spellcheck="false" placeholder="claude.ai"><span class="hint">The host name only, exactly as the app uses it. For an AI app on someone's own computer, such as Claude Code, add <code>localhost</code>.</span></label>
<div class="form-actions"><button class="btn" type="submit" name="do" value="add_host">Allow</button></div>
</form>
</section>
</main>`;
}

export type AuditFilter = "" | "personal" | "members" | "bundles" | "downloads";
const MEMBER_ACTIONS = new Set(["invited", "install_role", "removed_from_install", "bundle_role", "removed_from_bundle"]);

/** One audit entry as a sentence. */
export function auditLine(e: AuditEntry): Html {
  const actor = e.actor.split("@")[0]!;
  const role = e.role ? (ROLE as Record<string, string>)[e.role] ?? (e.role === "member" ? "Member" : e.role) : "";
  const where = e.bundleName ?? "";
  const failed = e.failedOf ? html` <span class="chip warn">Failed</span>` : "";
  const personal = e.personal ? html`<span class="chip personal">Personal</span>` : "";
  const who = html`<strong>${e.subject ?? ""}</strong>`;
  switch (e.action) {
    case "invited":
      return html`${actor} invited ${who} as ${role || "Member"}${failed}`;
    case "install_role":
      return html`${actor} made ${who} install ${role}${failed}`;
    case "removed_from_install":
      return html`${actor} removed ${who} from the install${failed}`;
    case "bundle_role":
      return html`${actor} gave ${who} ${role} on ${where}${personal}${failed}`;
    case "removed_from_bundle":
      return html`${actor} removed ${who} from ${where}${personal}${failed}`;
    case "bundle_created":
      return html`${actor} created ${W.one} <strong>${where}</strong>${failed}`;
    case "downloaded":
      return html`${actor} downloaded everything, personal ${W.many} included${e.failedOf ? html` <span class="chip warn">Didn't finish</span>` : ""}`;
    case "clone_link":
      return html`${actor} got a clone link for <strong>${where}</strong>${personal}${failed}`;
    case "restored":
      return html`${actor} restored ${W.one} <strong>${where}</strong> from a download${personal}${failed}`;
    case "setting_changed":
      // A bundle's own setting: when its pages count as out of date (health-check, H-Q2).
      if (e.scope !== "install") return html`${actor} changed when pages in <strong>${where}</strong> count as out of date${personal}${failed}`;
      return html`${actor} changed what ${W.many} are called${failed}`;
    case "app_host_added":
      return html`${actor} let AI apps at <strong>${e.subject ?? ""}</strong> connect${failed}`;
    case "app_host_removed":
      return html`${actor} stopped AI apps at <strong>${e.subject ?? ""}</strong> connecting${failed}`;
    case "skill_published":
      return html`${actor} published the skill <strong>${e.detail ?? ""}</strong>${failed}`;
    case "skill_rolled_back":
      return html`${actor} rolled back the skill <strong>${e.detail ?? ""}</strong>${failed}`;
    case "skill_retired":
      return html`${actor} retired the skill <strong>${e.detail ?? ""}</strong>${failed}`;
    case "connection_reach":
      return html`${actor} changed what <strong>${e.subject ?? ""}</strong> may reach${reachChangeText(e)}${failed}`;
    default:
      return html`${actor}: ${e.action}`;
  }
}

/** A reach change, by bundle name (D143): ": may now change Team; no longer reads Board". */
function reachChangeText(e: AuditEntry): string {
  if (!e.reach) return "";
  const names = (items: readonly ReachChangeItem[]) =>
    items.map((i) => (i === "all" ? `every ${W.one}` : i.name ?? `a ${W.one} since removed`)).join(", ");
  const parts = [
    e.reach.write.added.length ? `may now change ${names(e.reach.write.added)}` : "",
    e.reach.write.removed.length ? `no longer changes ${names(e.reach.write.removed)}` : "",
    e.reach.read.added.length ? `may now read ${names(e.reach.read.added)}` : "",
    e.reach.read.removed.length ? `no longer reads ${names(e.reach.read.removed)}` : "",
  ].filter(Boolean);
  return parts.length ? `: ${parts.join("; ")}` : "";
}

const AUDIT_FILTERS: Record<Exclude<AuditFilter, "">, (e: AuditEntry) => boolean> = {
  personal: (e) => e.personal,
  members: (e) => MEMBER_ACTIONS.has(e.action),
  bundles: (e) => e.action === "bundle_created" || e.action === "restored",
  downloads: (e) => e.action === "downloaded" || e.action === "clone_link" || e.action === "restored",
};

export function auditView(entries: readonly AuditEntry[], filter: AuditFilter, older: string | null, now: Date): Html {
  const shown = filter ? entries.filter(AUDIT_FILTERS[filter]) : entries;
  const option = (v: AuditFilter, label: string) => html`<option value="${v}"${selected(v === filter)}>${label}</option>`;
  const rows = shown.map((e) => html`<li><time datetime="${e.time}">${when(e.time, now)}</time><span>${auditLine(e)}</span></li>`);
  return html`<main class="main">
<div class="page-head"><div><h1>Admin</h1></div>${learnMore("auditLog")}</div>
${adminTabs("audit")}
<form class="filters" method="get" action="/admin/audit"><label class="sr-only" for="audit-show">Show</label><select id="audit-show" name="show">${option("", "Everything")}${option("personal", `Personal ${W.one} access`)}${option("members", "Members and roles")}${option("bundles", `${W.Many} created`)}${option("downloads", "Downloads, clone links and restores")}</select><button class="btn small ghost" type="submit">Show</button></form>
${rows.length ? html`<ul class="audit">${rows}</ul>` : html`<div class="empty"><h2>Nothing here yet</h2><p>Membership changes, role grants, new ${W.many}, downloads, clone links and restores are recorded here.</p></div>`}
${older ? html`<p class="more"><a href="/admin/audit?${new URLSearchParams({ ...(filter ? { show: filter } : {}), before: older }).toString()}">Older entries</a></p>` : ""}
</main>`;
}
