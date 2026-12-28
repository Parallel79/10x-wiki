/**
 * The left panel of the app shell (UI-SPEC 2.2): the panel search and the
 * tree of bundles, folders and pages. Stage 1 of the new layout.
 *
 * Everything here is built from what core already gives the web app:
 * listBundles for the top level, and each bundle's memory/index.md (read
 * through core.read, so core authorises it) for the folders and pages. A
 * folder is the part of a page's path between memory/ and its file name;
 * nothing is stored for it.
 *
 * The server renders the bundles, plus the levels on the way to the current
 * page. Every other level arrives one at a time from GET
 * /b/<bundle>/tree?folder=<path> (UI-SPEC answer 3), as <li> items for that
 * level only. /assets/shell.js does the rest: expanding, the filter, the
 * keys, resizing, the phone drawer and the remembered state.
 */
import { type BundleSummary, type IndexEntry } from "@10x-wiki/core";
import { bundleHref, html, trusted, type Html, W } from "./html";

const svg = (cls: string, body: string) => trusted(`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`);
export const SHELL_ICON = {
  menu: svg("icon", '<path d="M4 6h16M4 12h16M4 18h16"></path>'),
  chev: svg("icon", '<path d="m9 6 6 6-6 6"></path>'),
  folder: svg("icon kind-icon", '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>'),
  page: svg("icon", '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path><path d="M14 3v5h5"></path>'),
  panelLeft: svg("icon", '<rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M9 4v16"></path>'),
  panelRight: svg("icon", '<rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M15 4v16"></path>'),
  more: svg("icon", '<circle cx="5" cy="12" r="1.3"></circle><circle cx="12" cy="12" r="1.3"></circle><circle cx="19" cy="12" r="1.3"></circle>'),
  help: svg("icon", '<circle cx="12" cy="12" r="9"></circle><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"></path><path d="M12 17h.01"></path>'),
  filePlus: svg("icon", '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path><path d="M14 3v5h5"></path><path d="M12 11v6M9 14h6"></path>'),
  bundlePlus: svg("icon", '<path d="m12 3 9 4.5-9 4.5-9-4.5z"></path><path d="m3 12 9 4.5 3-1.5"></path><path d="M19 15v6M16 18h6"></path>'),
  folderPlus: svg("icon", '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><path d="M12 10v6M9 13h6"></path>'),
  x: svg("icon", '<path d="M6 6l12 12M18 6 6 18"></path>'),
  warn: svg("icon fix", '<path d="M12 4 2.5 20h19z"></path><path d="M12 10v4"></path><path d="M12 17h.01"></path>'),
  search: svg("icon", '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>'),
  moon: svg("icon ic-moon", '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"></path>'),
  sun: svg("icon ic-sun", '<circle cx="12" cy="12" r="4"></circle><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"></path>'),
};

/** Items one tree request returns at most; the rest come with "Show more" (UI-SPEC answer 3). */
export const LEVEL_SIZE = 300;

export const VIEWER_TIP = `You can read and search here. Ask ${W.aOne} admin to change pages.`;

/** Where the person is, so the tree can open the way to it. */
export interface TreeAt {
  readonly bundle: string;
  /** The current page (memory/…) or source, or "" for the bundle itself. */
  readonly path: string;
  /** The page is the one shown: highlight it. */
  readonly current: boolean;
}

/** The current bundle's index, read by the caller through core. Null: no index of ours yet. */
export type Index = ReadonlyMap<string, IndexEntry> | null;

/** "people/ana.md" from "memory/people/ana.md". */
const rel = (path: string) => path.slice("memory/".length);

/** The folder a page is in, "" at the top: "people" for memory/people/ana.md. */
export const folderOf = (path: string) => rel(path).split("/").slice(0, -1).join("/");

/** A folder path as the tree route takes it: lower-level parts joined by "/", none empty, no dots. */
export function validFolder(folder: string): boolean {
  if (folder === "") return true;
  if (folder.length > 500) return false;
  return folder.split("/").every((p) => p !== "" && p !== "." && p !== ".." && !/[\u0000-\u001f\\]/.test(p));
}

interface Level {
  readonly folders: readonly string[];
  readonly pages: readonly { path: string; title: string; description: string | null }[];
}

/**
 * One level of a bundle: the folders directly in it (A to Z), then its pages
 * (A to Z by title). Folders come from page paths, and from `kept`, the
 * folders kept by a `.keep` (D174), so an empty folder shows too.
 */
export function levelOf(index: Index, folder: string, kept: readonly string[] = []): Level {
  const prefix = `memory/${folder ? `${folder}/` : ""}`;
  const folders = new Set<string>();
  const pages: { path: string; title: string; description: string | null }[] = [];
  for (const [path, e] of index ?? []) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash >= 0) folders.add(rest.slice(0, slash));
    else pages.push({ path, title: e.title, description: e.description });
  }
  const under = folder ? `${folder}/` : "";
  for (const k of kept) if (k.startsWith(under) && k.length > under.length) folders.add(k.slice(under.length).split("/")[0]!);
  return {
    folders: [...folders].sort((a, b) => a.localeCompare(b)),
    pages: pages.sort((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path)),
  };
}

/** Indent classes, so markup never carries a style attribute (UI-SPEC 4). Deeper levels share the last one. */
const indent = (level: number) => `l${Math.min(Math.max(level - 1, 1), 6)}`;

/**
 * The <li> items of one level, from `after` on. `level` is the items'
 * aria-level: 2 for a bundle's top level, one more per folder.
 */
export function levelItems(bundle: string, index: Index, folder: string, at: TreeAt | null, after = 0, kept: readonly string[] = []): Html {
  const level = 2 + (folder ? folder.split("/").length : 0);
  const { folders, pages } = levelOf(index, folder, kept);
  const total = folders.length + pages.length;
  if (!total) return html`<li class="empty-level ${indent(level)}" role="none">${folder ? "No pages here" : "No pages yet"}</li>`;
  const here = at && at.bundle === bundle ? at : null;
  const openPath = here?.path.startsWith("memory/") ? folderOf(here.path) : null;
  const items: Html[] = [];
  const all = [...folders.map((f) => ({ folder: f })), ...pages.map((p) => ({ page: p }))];
  const shown = all.slice(after, after + LEVEL_SIZE);
  shown.forEach((item, i) => {
    const pos = after + i + 1;
    if ("folder" in item) {
      const path = folder ? `${folder}/${item.folder}` : item.folder;
      const open = openPath !== null && (openPath === path || openPath.startsWith(`${path}/`));
      items.push(html`<li role="treeitem" aria-level="${level}" aria-setsize="${total}" aria-posinset="${pos}" aria-expanded="${open ? "true" : "false"}" data-kind="folder" data-bundle="${bundle}" data-folder="${path}">
<div class="row ${indent(level)}"><span class="twisty">${SHELL_ICON.chev}</span>${SHELL_ICON.folder}<span class="name">${item.folder}</span></div>${open ? html`<ul role="group">${levelItems(bundle, index, path, at, 0, kept)}</ul>` : ""}</li>`);
    } else {
      const p = item.page;
      const current = here?.current && here.path === p.path;
      items.push(html`<li role="treeitem" aria-level="${level}" aria-setsize="${total}" aria-posinset="${pos}" data-kind="page" data-bundle="${bundle}" data-path="${p.path}"${p.description ? html` title="${p.description}"` : ""}>
<a class="row ${indent(level)}" href="${bundleHref(bundle, p.path)}"${current ? trusted(' aria-current="page"') : ""}><span class="leaf-dot">${SHELL_ICON.page}</span><span class="name">${p.title}</span></a></li>`);
    }
  });
  if (after + LEVEL_SIZE < total) {
    const more = Math.min(LEVEL_SIZE, total - after - LEVEL_SIZE);
    items.push(html`<li class="more-row ${indent(level)}" role="none"><button class="btn ghost small" type="button" data-action="more" data-bundle="${bundle}" data-folder="${folder}" data-after="${after + LEVEL_SIZE}">Show ${more} more</button></li>`);
  }
  return html`${items}`;
}

/** Personal bundle (the person's own) first, then the others A to Z: the same order as the home page. */
export function sortBundles(bundles: readonly BundleSummary[], me: string): BundleSummary[] {
  return [...bundles].sort((a, b) => Number(b.personal && b.owner === me) - Number(a.personal && a.owner === me) || a.name.localeCompare(b.name));
}

export interface PanelInput {
  readonly bundles: readonly BundleSummary[];
  readonly me: string;
  readonly at: TreeAt | null;
  /** The current bundle's index, when `at` is set and core let us read it. Undefined: not read (it loads in the browser). */
  readonly index?: Index;
  /** The current bundle's folders kept by a `.keep` (D174), read with its index. */
  readonly folders?: readonly string[];
  /** The session's form token, for New folder's POST (D52). */
  readonly csrf?: string;
  /** Whether core's role table lets the person write in a bundle: New page and New folder act only there. */
  readonly canWrite?: (b: BundleSummary) => boolean;
  /** Install admins get New bundle, a plain link to the existing form (works without the script). */
  readonly canCreateBundle?: boolean;
  /** On a Skills screen: "page" on the library itself, "true" on the others. */
  readonly skills?: "page" | "true" | null;
  /** The product wordmark. Defaults keep the tests that build a panel without a brand. */
  readonly markLead?: string;
  readonly markRest?: string;
}

/** The whole left panel: drawer head, search, the tree, and the resize edge. */
export function leftPanel(p: PanelInput): Html {
  const markLead = p.markLead ?? "10x";
  const markRest = p.markRest ?? "Wiki";
  const sorted = sortBundles(p.bundles, p.me);
  const scope = p.at && sorted.some((b) => b.id === p.at!.bundle) ? p.at.bundle : null;
  const bundles = sorted.map((b, i) => {
    const here = p.at?.bundle === b.id;
    const loaded = here && p.index !== undefined;
    const current = here && p.at!.path === "" && p.at!.current;
    const chips = html`${b.personal ? html`<span class="chip personal">personal</span>` : ""}${b.role === "viewer" ? html`<span class="chip role" title="${VIEWER_TIP}">Viewer</span><span class="sr-only">: ${VIEWER_TIP}</span>` : ""}`;
    return html`<li role="treeitem" aria-level="1" aria-setsize="${sorted.length}" aria-posinset="${i + 1}" aria-expanded="${loaded ? "true" : "false"}" data-kind="bundle" data-bundle="${b.id}" data-folder=""${p.canWrite?.(b) ? trusted(" data-write") : ""}>
<a class="row bundle-row" href="${bundleHref(b.id)}"${current ? trusted(' aria-current="page"') : ""}><span class="twisty">${SHELL_ICON.chev}</span><span class="name">${b.name}</span>${chips}</a>${loaded ? html`<ul role="group">${levelItems(b.id, p.index ?? null, "", p.at, 0, p.folders ?? [])}</ul>` : ""}</li>`;
  });
  const tree = sorted.length
    ? html`<ul class="tree" role="tree" aria-label="${W.Many} and pages" id="tree">${bundles}</ul>`
    : html`<p class="empty-level">You're not in any ${W.one} yet.</p>`;
  return html`<nav class="left" id="left" aria-label="${W.Many}">
<div class="left-head">
<div class="drawer-top"><b><span>${markLead}</span> ${markRest}</b><a class="icon-btn" href="#" data-action="close-drawer" aria-label="Close the panel">${SHELL_ICON.x}</a></div>
<form class="panel-search" role="search" method="get" action="/search" id="tree-search">${SHELL_ICON.search}<input type="search" name="q" id="tree-filter" placeholder="Search…" aria-label="Filter pages by title. Enter searches ${scope ? `this ${W.one}` : "everything"}." autocomplete="off" maxlength="200">${scope ? html`<input type="hidden" name="b" value="${scope}">` : ""}<span class="kbd" aria-hidden="true">/</span></form>
<div class="panel-actions" id="panel-actions"${p.canCreateBundle ? "" : trusted(" hidden")}><a class="btn ghost small js-only" id="new-page" href="#" hidden>${SHELL_ICON.filePlus}<span class="sr-only">New </span>Page</a><button class="btn ghost small js-only" type="button" id="new-folder" aria-expanded="false" aria-controls="new-folder-form" hidden>${SHELL_ICON.folderPlus}<span class="sr-only">New </span>Folder</button>${p.canCreateBundle ? html`<a class="btn ghost small" id="new-bundle" href="/admin/bundles/new" title="Create ${W.aOne}">${SHELL_ICON.bundlePlus}<span class="sr-only">New </span>${W.One}</a>` : ""}</div>
<form class="new-folder js-only" id="new-folder-form" hidden novalidate>${p.csrf ? html`<input type="hidden" name="csrf" value="${p.csrf}">` : ""}<label for="new-folder-name">New folder in <span id="new-folder-where"></span></label><div class="new-folder-row"><input type="text" id="new-folder-name" name="name" maxlength="80" autocomplete="off" spellcheck="false" placeholder="for example: customers" aria-describedby="new-folder-hint"><button class="btn small" type="submit">Add</button><button class="btn ghost small" type="button" data-action="cancel-folder">Cancel</button></div><p class="hint" id="new-folder-hint">Lower-case letters, digits and hyphens. The folder stays, empty, until you add pages.</p></form>
</div>
<p class="filter-note" id="filter-note" hidden></p>
<div class="tree-wrap">${tree}</div>
<div class="left-skills"><a class="row skills-row" href="/skills"${p.skills ? html` aria-current="${p.skills}"` : ""}>${SHELL_ICON.bundlePlus}<span class="name">Skills</span></a></div>
<div class="left-foot"><span>${sorted.length} ${sorted.length === 1 ? W.one : W.many}</span><button class="icon-btn hide-phone js-only" type="button" data-action="toggle-left" aria-label="Hide the panel">${SHELL_ICON.panelLeft}</button></div>
<button class="resize js-only" type="button" id="resize" role="separator" aria-orientation="vertical" aria-label="Resize the panel. Arrow keys, Shift for bigger steps; double-click resets." aria-valuemin="200" aria-valuemax="480" aria-controls="left"></button>
</nav>`;
}
