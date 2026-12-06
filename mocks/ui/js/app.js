/* UI mock of docs/UI-SPEC.md: the shell, tree, edit in place and save states.
   Plain JS, fake data (data.js), no backend. Hash routes mirror the real
   addresses (#/b/<bundle>/<path>). Mock-only switches live in the query string
   (?demo=…, ?drawer=open, ?mock=off) so the hash stays the "real" address. */
(function () {
  "use strict";
  const D = window.MOCK;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const params = new URLSearchParams(location.search);

  // ── Icons (our own, same stroke style as the app's ICON set) ───────────────
  const svg = (p) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const I = {
    menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    more: svg('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>'),
    chev: svg('<path d="m9 6 6 6-6 6"/>'),
    folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    folderPlus: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10.5v5M9.5 13h5"/>'),
    page: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
    filePlus: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11.5v5M9.5 14h5"/>'),
    panelRight: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>'),
    panelLeft: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>'),
    x: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
    warn: svg('<path d="M12 4 2.5 20h19z"/><path d="M12 10v4"/><path d="M12 17h.01"/>'),
    help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><path d="M12 17h.01"/>'),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    alert: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/>'),
    edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>'),
    check: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
    link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
    list: svg('<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>'),
    olist: svg('<path d="M10 6h10"/><path d="M10 12h10"/><path d="M10 18h10"/><path d="M4 5h1v4"/><path d="M4 15h2l-2 3h2"/>'),
    quote: svg('<path d="M7 7h4v4c0 3-2 5-4 6"/><path d="M15 7h4v4c0 3-2 5-4 6"/>'),
    undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
    redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
    trash: svg('<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>'),
    copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>'),
    users: svg('<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14c2 .7 3 2.8 3 6"/>'),
    shield: svg('<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z"/>'),
    out: svg('<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>'),
    file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
    clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    plus: svg('<path d="M12 5v14"/><path d="M5 12h14"/>'),
    download: svg('<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>'),
    moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>').replace('class="icon"', 'class="icon ic-moon"'),
    sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>').replace('class="icon"', 'class="icon ic-sun"'),
  };

  // ── Lookups ────────────────────────────────────────────────────────────────
  const bundle = (id) => D.BUNDLES.find((b) => b.id === id);
  const pagesOf = (id) => D.PAGES[id] || [];
  const pageOf = (id, path) => pagesOf(id).find((p) => p.path === path);
  const rawOf = (id, path) => (D.RAW[id] || []).find((r) => r.path === path);
  const canWrite = (b) => !!b && b.role !== "viewer";
  const isBundleAdmin = (b) => !!b && b.role === "admin";
  const ROLE = { admin: "Admin", contributor: "Contributor", viewer: "Viewer" };
  const href = (b, path) => "#/b/" + b + (path ? "/" + path : "");
  const relOf = (path) => path.replace(/^memory\//, "");
  const folderOf = (path) => relOf(path).split("/").slice(0, -1).join("/");
  const sortedBundles = () => D.BUNDLES.slice().sort((a, b) => (b.personal - a.personal) || a.name.localeCompare(b.name));
  const titleFor = (b, path) => { const p = pageOf(b, path); if (p) return p.title; const r = rawOf(b, path); return r ? r.title : path.split("/").pop(); };
  const isPhone = () => matchMedia("(max-width: 767px)").matches;
  const isTablet = () => matchMedia("(min-width: 768px) and (max-width: 1023px)").matches;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmtDate = (iso) => { const [d, t] = iso.split("T"); const [y, m, dd] = d.split("-"); return `${+dd} ${MONTHS[+m - 1]} ${y}` + (t ? `, ${t}` : ""); };
  const fmtShort = (iso) => { const [d, t] = iso.split("T"); const [, m, dd] = d.split("-"); return `${+dd} ${MONTHS[+m - 1]}` + (t ? `, ${t}` : ""); };
  const TRIGGER = { ai: ["ai", "AI"], web: ["web", "Web"], scheduled: ["scheduled", "Scheduled"], members: ["members", "Members"] };
  const triggerChip = (t) => { const [c, l] = TRIGGER[t] || ["", t]; return `<span class="chip ${c}">${l}</span>`; };

  // A deterministic clock so the story reads right: today is 6 Dec 2026, Sam's AI saved at 10:40.
  let clockMin = 10 * 60 + 42;
  const nextClock = () => { const t = `${String(Math.floor(clockMin / 60)).padStart(2, "0")}:${String(clockMin % 60).padStart(2, "0")}`; clockMin += 1; return t; };

  // ── State ──────────────────────────────────────────────────────────────────
  const S = {
    route: null, leftW: 280, leftCollapsed: false, rightOpen: false, drawerOpen: false,
    open: new Set(), loaded: new Set(), loading: new Set(), selected: null, focusNode: null, filter: "",
    placeholders: [], newFolder: null, edit: null, nextResult: "ok", flash: null,
  };

  // Remembered state (spec 5). The real build keys on a short SHA-256 of the principal
  // and stores SHA-256 hashes of bundle+folder; the mock stores plain ids for readability.
  const LS = "10xwiki:u7c1e:";
  function restore() {
    if (params.get("fresh") === "1") return;
    try {
      const j = JSON.parse(localStorage.getItem(LS + "shell") || "null");
      if (!j) return;
      (j.open || []).forEach((n) => S.open.add(n));
      if (j.leftW >= 200 && j.leftW <= 480) S.leftW = j.leftW;
      S.leftCollapsed = !!j.leftCollapsed;
      S.rightOpen = !!j.rightOpen;
    } catch (e) { /* storage blocked: start collapsed, nothing breaks */ }
  }
  function persist() {
    try { localStorage.setItem(LS + "shell", JSON.stringify({ open: [...S.open], leftW: S.leftW, leftCollapsed: S.leftCollapsed, rightOpen: S.rightOpen })); } catch (e) { /* ignore */ }
  }
  function clearRemembered() {
    try { Object.keys(localStorage).filter((k) => k.startsWith("10xwiki:")).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* ignore */ }
  }

  // ── Router ─────────────────────────────────────────────────────────────────
  function parseRoute() {
    const h = location.hash.slice(1) || "/";
    const [pathPart, qs] = h.split("?");
    const q = new URLSearchParams(qs || "");
    const seg = pathPart.split("/").filter(Boolean).map(decodeURIComponent);
    if (!seg.length) return { name: "home", q };
    if (seg[0] === "search") return { name: "search", q };
    if (seg[0] === "leave") return { name: "leave", q };
    if (seg[0] === "admin") return { name: "admin", tab: seg[1] || "people", q };
    if (seg[0] === "signed-out") return { name: "signedout", q };
    if (seg[0] === "b" && seg[1]) {
      const b = seg[1], rest = seg.slice(2);
      if (!bundle(b)) return { name: "noaccess", bundle: b, q };
      if (!rest.length) return { name: "bundle", bundle: b, q };
      const w = rest[0], tail = rest.slice(1).join("/");
      if (w === "history") return { name: "history", bundle: b, q };
      if (w === "members") return { name: "members", bundle: b, q };
      if (w === "new") return { name: "new", bundle: b, q };
      if (w === "edit") return { name: "page", bundle: b, path: tail, edit: true, q };
      if (w === "delete") return { name: "delete", bundle: b, path: tail, q };
      if (w === "undo") return { name: "undo", bundle: b, change: rest[1], q };
      if (w === "remove-source") return { name: "removesource", bundle: b, path: tail, q };
      const path = rest.join("/");
      if (path === "memory/index.md") return { name: "bundle", bundle: b, q };
      if (path === "memory/log.md") return { name: "log", bundle: b, q };
      if (path.startsWith("raw/")) return rawOf(b, path) ? { name: "source", bundle: b, path, q } : { name: "nopage", bundle: b, path, q };
      return pageOf(b, path) ? { name: "page", bundle: b, path, q } : { name: "nopage", bundle: b, path, q };
    }
    return { name: "nopage", q };
  }

  let lastHash = location.hash, allowNav = false;
  window.addEventListener("hashchange", () => {
    if (S.edit && S.edit.dirty && !allowNav) {
      const target = location.hash;
      history.replaceState(null, "", lastHash || "#/");
      askLeave(() => go(target));
      return;
    }
    allowNav = false;
    lastHash = location.hash;
    S.edit = null;
    render();
    if (isPhone() && S.drawerOpen) setDrawer(false);
    $("#main").scrollTop = 0;
  });
  function go(hash) { allowNav = true; if (location.hash === hash) { allowNav = false; lastHash = hash; S.edit = null; render(); } else location.hash = hash; }

  // ── Render: everything ─────────────────────────────────────────────────────
  function render() {
    const r = (S.route = parseRoute());
    if (r.bundle && bundle(r.bundle)) {
      S.loaded.add(r.bundle);
      S.open.add(r.bundle + ":");
      if (r.path && r.path.startsWith("memory/")) {
        const parts = folderOf(r.path).split("/").filter(Boolean);
        parts.forEach((_, i) => S.open.add(r.bundle + ":" + parts.slice(0, i + 1).join("/")));
      }
    }
    if (r.edit && pageOf(r.bundle, r.path) && canWrite(bundle(r.bundle)) && !S.edit) startEdit(false);
    renderTop();
    renderLeft();
    renderMain();
    renderRight();
    applyShell();
    updateDocTitle();
  }

  function currentTitle() {
    const r = S.route;
    if (r.name === "page" || r.name === "source") return titleFor(r.bundle, r.path);
    if (r.bundle && bundle(r.bundle)) return bundle(r.bundle).name;
    return { home: "Your bundles", search: "Search", admin: "Admin", leave: "Leaving", signedout: "Signed out" }[r.name] || "10x Wiki";
  }
  function updateDocTitle() {
    document.title = (S.edit && S.edit.dirty ? "• " : "") + currentTitle() + " · 10x Wiki";
    const t = $(".top-title"); if (t) t.textContent = currentTitle();
  }

  // ── Header ─────────────────────────────────────────────────────────────────
  function renderTop() {
    $("#top").innerHTML = `
      <button class="icon-btn" type="button" data-action="toggle-left" id="btn-left" aria-controls="left" aria-label="Bundles panel (${modKey()}\\)">${I.menu}</button>
      <a class="brand" href="#/"><b><span>10x</span> Wiki</b></a>
      <span class="top-title"></span>
      <span class="top-spacer hide-phone"></span>
      <button class="icon-btn with-label hide-phone" type="button" data-action="toggle-right" id="btn-right" aria-controls="right" aria-label="Page and bundle panel (${modKey()}⇧\\)">${I.panelRight}</button>
      <button class="icon-btn hide-phone theme-toggle" type="button" data-theme-toggle>${I.moon}${I.sun}</button>
      <button class="icon-btn hide-phone" type="button" data-action="shortcuts" aria-label="Keyboard shortcuts (?)">${I.help}</button>
      <button class="icon-btn show-phone" type="button" data-action="toggle-right" id="btn-right-phone" aria-controls="right" aria-label="Page and bundle">${I.more}</button>
      <details class="account">
        <summary aria-label="Account"><span class="avatar">${D.ME.initials}</span><span class="who">${esc(D.ME.email)}</span></summary>
        <div class="account-menu">
          <p>Signed in as <b>${esc(D.ME.email)}</b></p>
          <div class="theme-choice"><span id="theme-l">Theme</span><div class="theme-seg" role="radiogroup" aria-labelledby="theme-l"><button type="button" role="radio" data-theme-set="system">System</button><button type="button" role="radio" data-theme-set="light">Light</button><button type="button" role="radio" data-theme-set="dark">Dark</button></div></div>
          ${D.ME.installAdmin ? `<a href="#/admin/people">${I.shield} Admin</a>` : ""}
          <a href="#/signed-out" data-action="sign-out">${I.out} Sign out</a>
        </div>
      </details>`;
    if (window.Theme) window.Theme.sync();
  }
  const modKey = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl-");

  // ── Left panel and tree ────────────────────────────────────────────────────
  function renderLeft() {
    const left = $("#left");
    if (!left.dataset.built) {
      left.innerHTML = `
        <div class="left-head">
          <div class="drawer-top"><b><span>10x</span> Wiki</b><button class="icon-btn" type="button" data-action="close-drawer" aria-label="Close the panel">${I.x}</button></div>
          <form class="panel-search" role="search" id="tree-search">
            ${I.search}
            <input type="search" id="tree-filter" placeholder="Search…" aria-label="Filter pages by title. Enter searches everything." autocomplete="off">
            <span class="kbd" aria-hidden="true">/</span>
          </form>
          <div id="left-actions"></div>
        </div>
        <p class="filter-note" id="filter-note" hidden></p>
        <div class="tree-wrap" id="tree-wrap"></div>
        <div class="left-foot"><span>${D.BUNDLES.length} bundles</span><button class="icon-btn hide-phone" type="button" data-action="toggle-left" aria-label="Hide the panel (${modKey()}\\)">${I.panelLeft}</button></div>
        <button class="resize" type="button" id="resize" role="separator" aria-orientation="vertical" aria-label="Resize the panel. Shift and arrow keys; double-click resets." aria-valuemin="200" aria-valuemax="480"></button>`;
      left.dataset.built = "1";
      wireLeft();
    }
    renderActions();
    renderTree();
  }

  function ctxFolder() {
    if (S.selected) return S.selected;
    const r = S.route;
    if (r.bundle && bundle(r.bundle)) return { bundle: r.bundle, folder: r.path && r.path.startsWith("memory/") ? folderOf(r.path) : "" };
    return null;
  }
  function renderActions() {
    const ctx = ctxFolder();
    const b = ctx && bundle(ctx.bundle);
    const el = $("#left-actions");
    if (!b || !canWrite(b)) { el.innerHTML = ""; return; }
    const where = esc(b.name) + (ctx.folder ? " › " + esc(ctx.folder.split("/").join(" › ")) : "");
    el.innerHTML = `
      <div class="left-actions">
        <a class="btn ghost small" href="${href(b.id, "new")}${ctx.folder ? "?folder=" + encodeURIComponent(ctx.folder) : ""}">${I.filePlus} New page</a>
        <button class="btn ghost small" type="button" data-action="new-folder">${I.folderPlus} New folder</button>
      </div>
      <p class="filter-note" id="ctx-note">In ${where}</p>
      ${S.newFolder ? `<form class="newfolder" id="newfolder-form">
        <label for="nf-name">New folder in ${where}</label>
        <div class="row"><input id="nf-name" value="${esc(S.newFolder.value || "")}" autocomplete="off" spellcheck="false" aria-describedby="nf-hint"><button class="btn small" type="submit">Add</button><button class="btn ghost small" type="button" data-action="cancel-folder">Cancel</button></div>
        ${S.newFolder.err ? `<p class="err" role="alert">${esc(S.newFolder.err)}</p>` : `<p class="hint" id="nf-hint">Lower-case letters, digits and hyphens. Nothing is saved until you save a page in it.</p>`}
      </form>` : ""}`;
  }

  function levelOf(bid, folder) {
    const prefix = folder ? folder + "/" : "";
    const folders = new Set(), leaves = [];
    for (const p of pagesOf(bid)) {
      const rel = relOf(p.path);
      if (!rel.startsWith(prefix)) continue;
      const rest = rel.slice(prefix.length), i = rest.indexOf("/");
      if (i >= 0) folders.add(rest.slice(0, i)); else leaves.push(p);
    }
    for (const ph of S.placeholders) {
      if (ph.bundle !== bid) continue;
      const parts = ph.folder.split("/"), parent = parts.slice(0, -1).join("/");
      if (parent === folder) folders.add(parts[parts.length - 1]);
    }
    return { folders: [...folders].sort(), leaves: leaves.sort((a, b) => a.title.localeCompare(b.title)) };
  }
  const folderHasPages = (bid, folder) => pagesOf(bid).some((p) => relOf(p.path).startsWith(folder + "/"));

  function matchSet() {
    const f = S.filter.trim().toLowerCase();
    if (!f) return null;
    const m = new Set();
    for (const bid of S.loaded) for (const p of pagesOf(bid)) if (p.title.toLowerCase().includes(f)) m.add(bid + "|" + p.path);
    return m;
  }
  const hl = (text) => {
    const f = S.filter.trim();
    if (!f) return esc(text);
    const i = text.toLowerCase().indexOf(f.toLowerCase());
    return i < 0 ? esc(text) : esc(text.slice(0, i)) + "<mark>" + esc(text.slice(i, i + f.length)) + "</mark>" + esc(text.slice(i + f.length));
  };

  function renderTree() {
    const matches = matchSet();
    const r = S.route;
    let html = `<ul class="tree" role="tree" aria-label="Bundles and pages" id="tree">`;
    const shown = sortedBundles().filter((b) => !(matches && S.loaded.has(b.id) && ![...matches].some((k) => k.startsWith(b.id + "|"))));
    shown.forEach((b, i) => { html += bundleNode(b, r, matches, i + 1, shown.length); });
    html += "</ul>";
    $("#tree-wrap").innerHTML = html;
    const note = $("#filter-note");
    if (matches) {
      note.hidden = false;
      note.textContent = `${matches.size} ${matches.size === 1 ? "page" : "pages"} in opened bundles. Press Enter to search everything.`;
      // Announce the count once typing pauses, not on every key.
      clearTimeout(S.filterTimer);
      S.filterTimer = setTimeout(() => announce(note.textContent, "polite"), 500);
    } else note.hidden = true;
    // Roving tabindex: the focused node, else the current page, else the first bundle.
    const items = $$('[role=treeitem]', $("#tree"));
    const target = items.find((n) => n.dataset.node === S.focusNode) || items.find((n) => n.querySelector(":scope > .row[aria-current]")) || items[0];
    if (target) target.tabIndex = 0;
  }

  // One item in the tree is selected: the chosen folder or bundle, else the current page.
  function selectedNode() {
    if (S.selected) return S.selected.bundle + ":" + S.selected.folder;
    const r = S.route;
    if (r.name === "page") return r.bundle + "|" + r.path;
    if (r.bundle) return r.bundle + ":";
    return null;
  }
  const VIEWER_TIP = "You can read and search here. Ask a bundle admin to change pages.";
  function bundleNode(b, r, matches, pos, size) {
    const id = b.id + ":";
    const filtering = !!matches;
    const hasMatch = filtering && S.loaded.has(b.id) && [...matches].some((k) => k.startsWith(b.id + "|"));
    const expanded = filtering ? hasMatch : S.open.has(id);
    const current = r.bundle === b.id && (r.name === "bundle");
    const chips = (b.personal ? `<span class="chip personal">personal</span>` : "") +
      (b.role === "viewer" ? `<span class="chip role" title="${VIEWER_TIP}">Viewer</span><span class="sr-only">: ${VIEWER_TIP}</span>` : "");
    const busy = expanded && !S.loaded.has(b.id);
    let html = `<li role="treeitem" aria-level="1" aria-setsize="${size}" aria-posinset="${pos}" aria-expanded="${expanded}"${busy ? ' aria-busy="true"' : ""} data-node="${id}" data-bundle="${b.id}" data-folder="" data-kind="bundle" tabindex="-1" aria-selected="${selectedNode() === id}">
      <a class="row bundle-row" href="${href(b.id)}" tabindex="-1"${current ? ' aria-current="page"' : ""}><span class="twisty" data-action="twisty">${I.chev}</span><span class="name">${esc(b.name)}</span>${chips}</a>`;
    if (expanded) {
      if (!S.loaded.has(b.id)) { html += `<ul role="group"><li class="loading l1" role="none">Loading…</li></ul>`; loadBundle(b.id); }
      else html += `<ul role="group">${levelHTML(b.id, "", 2, r, matches)}</ul>`;
    }
    return html + "</li>";
  }

  function levelHTML(bid, folder, lvl, r, matches) {
    const { folders, leaves } = levelOf(bid, folder);
    let html = "";
    if (!folders.length && !leaves.length) {
      if (!folder) return `<li class="empty-level l${lvl - 1}" role="none">No pages yet</li>`;
      return `<li class="empty-level l${lvl - 1}" role="none">empty: add a page to keep it</li>`;
    }
    const shownFolders = folders.filter((f) => !matches || [...matches].some((k) => k.startsWith(bid + "|memory/" + (folder ? folder + "/" + f : f) + "/")));
    const shownLeaves = leaves.filter((p) => !matches || matches.has(bid + "|" + p.path));
    const size = shownFolders.length + shownLeaves.length, sel = selectedNode();
    let pos = 0;
    for (const f of shownFolders) {
      const fp = folder ? folder + "/" + f : f;
      const id = bid + ":" + fp;
      const placeholder = !folderHasPages(bid, fp);
      const expanded = matches ? true : S.open.has(id) || placeholder;
      pos++;
      html += `<li role="treeitem" aria-level="${lvl}" aria-setsize="${size}" aria-posinset="${pos}" aria-expanded="${expanded}" data-node="${id}" data-bundle="${bid}" data-folder="${esc(fp)}" data-kind="folder" tabindex="-1" aria-selected="${sel === id}"${placeholder ? ' class="placeholder"' : ""}>
        <div class="row l${lvl - 1}"><span class="twisty" data-action="twisty">${I.chev}</span>${I.folder.replace('class="icon"', 'class="icon kind-icon"')}<span class="name">${hl(f)}</span></div>`;
      if (expanded) html += `<ul role="group">${levelHTML(bid, fp, lvl + 1, r, matches)}</ul>`;
      html += "</li>";
    }
    for (const p of shownLeaves) {
      pos++;
      const cur = r.bundle === bid && r.path === p.path && (r.name === "page");
      const dirty = S.edit && S.edit.dirty && S.edit.bundle === bid && S.edit.path === p.path;
      html += `<li role="treeitem" aria-level="${lvl}" aria-setsize="${size}" aria-posinset="${pos}" aria-selected="${sel === bid + "|" + p.path}" data-node="${bid}|${esc(p.path)}" data-bundle="${bid}" data-path="${esc(p.path)}" data-kind="page" tabindex="-1" title="${esc(p.description)}">
        <a class="row l${lvl - 1}" href="${href(bid, p.path)}" tabindex="-1"${cur ? ' aria-current="page"' : ""}><span class="leaf-dot">${I.page}</span><span class="name">${hl(p.title)}</span>${dirty ? `<span class="unsaved-dot" title="Unsaved changes"></span><span class="sr-only">(unsaved changes)</span>` : ""}${p.needsFix ? `<span title="Needs fixing: a link on this page points to a page that doesn't exist.">${I.warn.replace('class="icon"', 'class="icon fix"')}</span><span class="sr-only">(needs fixing)</span>` : ""}</a></li>`;
    }
    return html;
  }

  function loadBundle(bid) {
    if (S.loading.has(bid)) return;
    S.loading.add(bid);
    // Stands in for GET /b/<bundle>/tree?folder= (one level per request, spec answer 3).
    setTimeout(() => {
      S.loading.delete(bid); S.loaded.add(bid); renderTree();
      if (S.focusNode === bid + ":") focusNode(S.focusNode);
      announce(bundle(bid).name + " loaded.", "polite");
    }, 450);
  }

  function toggleNode(li, force) {
    const id = li.dataset.node;
    const open = force !== undefined ? force : li.getAttribute("aria-expanded") !== "true";
    if (open) S.open.add(id); else S.open.delete(id);
    S.focusNode = id;
    persist();
    renderTree();
    focusNode(id);
  }
  function focusNode(id) {
    const items = $$('[role=treeitem]', $("#tree"));
    items.forEach((n) => (n.tabIndex = -1));
    const n = items.find((x) => x.dataset.node === id);
    if (n) { n.tabIndex = 0; n.focus(); S.focusNode = id; }
  }
  function selectFolder(li) {
    S.selected = { bundle: li.dataset.bundle, folder: li.dataset.folder || "" };
    S.newFolder = null;
    renderActions();
  }

  function wireLeft() {
    const left = $("#left");
    left.addEventListener("click", (e) => {
      const li = e.target.closest('[role=treeitem]');
      if (li && e.target.closest('[data-action=twisty]')) { e.preventDefault(); selectFolder(li); toggleNode(li); return; }
      if (li && li.dataset.kind === "folder") { selectFolder(li); toggleNode(li); return; }
      if (li && li.dataset.kind === "bundle") { S.selected = { bundle: li.dataset.bundle, folder: "" }; S.open.add(li.dataset.node); persist(); }
      if (li && li.dataset.kind === "page") { S.selected = null; S.focusNode = li.dataset.node; }
      if (li && li.dataset.kind === "bundle") renderTree();
    });
    left.addEventListener("keydown", treeKeys);
    left.addEventListener("focusin", (e) => { const li = e.target.closest && e.target.closest('[role=treeitem]'); if (li) S.focusNode = li.dataset.node; });
    $("#tree-filter").addEventListener("input", (e) => { S.filter = e.target.value; renderTree(); });
    $("#tree-filter").addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); e.stopPropagation();
      const f = e.target;
      if (f.value) { f.value = ""; S.filter = ""; renderTree(); announce("Search cleared.", "polite"); }
      else if (isPhone() && S.drawerOpen) setDrawer(false);
      else { const t = $('#tree [role=treeitem][tabindex="0"]'); if (t) t.focus(); else f.blur(); }
    });
    $("#tree-search").addEventListener("submit", (e) => {
      e.preventDefault();
      const q = $("#tree-filter").value.trim();
      if (!q) return;
      const r = S.route;
      go("#/search?q=" + encodeURIComponent(q) + (r.bundle && bundle(r.bundle) ? "&b=" + r.bundle : ""));
    });
    left.addEventListener("submit", (e) => {
      if (e.target.id !== "newfolder-form") return;
      e.preventDefault();
      addFolder($("#nf-name").value.trim());
    });
    // Resizing: drag, double-click to reset, Shift/arrow keys on the focused edge.
    const rz = $("#resize");
    rz.addEventListener("pointerdown", (e) => {
      e.preventDefault(); rz.setPointerCapture(e.pointerId); rz.classList.add("dragging");
      const x0 = left.getBoundingClientRect().left;
      const move = (ev) => setWidth(ev.clientX - x0);
      const up = () => { rz.classList.remove("dragging"); rz.removeEventListener("pointermove", move); rz.removeEventListener("pointerup", up); persist(); };
      rz.addEventListener("pointermove", move); rz.addEventListener("pointerup", up);
    });
    rz.addEventListener("dblclick", () => { setWidth(280); persist(); });
    rz.addEventListener("keydown", (e) => {
      const k = e.key;
      if (k === "Home") { e.preventDefault(); setWidth(200); persist(); return; }
      if (k === "End") { e.preventDefault(); setWidth(maxLeft()); persist(); return; }
      if (k !== "ArrowLeft" && k !== "ArrowRight") return;
      e.preventDefault(); setWidth(leftWidth() + (k === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 32 : 8)); persist();
    });
    // Drawer: it follows a leftward swipe, then closes past 60 px or springs back.
    let sx = null, sy = null, dx = 0, horiz = null;
    left.addEventListener("touchstart", (e) => { if (!S.drawerOpen) return; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; horiz = null; }, { passive: true });
    left.addEventListener("touchmove", (e) => {
      if (sx === null) return;
      const t = e.touches[0];
      if (horiz === null && (Math.abs(t.clientX - sx) > 6 || Math.abs(t.clientY - sy) > 6)) horiz = Math.abs(t.clientX - sx) > Math.abs(t.clientY - sy);
      if (!horiz) return;
      dx = Math.min(0, t.clientX - sx);
      left.classList.add("swiping");
      left.style.setProperty("transform", `translateX(${dx}px)`);
    }, { passive: true });
    const endSwipe = () => {
      if (sx === null) return;
      left.classList.remove("swiping");
      left.style.removeProperty("transform");
      if (!left.getAttribute("style")) left.removeAttribute("style");
      if (horiz && dx < -60) setDrawer(false);
      sx = null;
    };
    left.addEventListener("touchend", endSwipe);
    left.addEventListener("touchcancel", endSwipe);
  }
  // The panel never leaves the page less than 360 px; the remembered width comes back when there's room.
  function maxLeft() {
    const right = S.rightOpen && innerWidth >= 1024 ? 340 : 0;
    return Math.max(200, Math.min(480, innerWidth - 360 - right));
  }
  const leftWidth = () => Math.min(S.leftW, maxLeft());
  function setWidth(w) {
    S.leftW = Math.max(200, Math.min(maxLeft(), Math.round(w)));
    applyWidth();
  }
  function applyWidth() {
    const w = leftWidth(), rz = $("#resize");
    // CSSOM, not a style attribute: allowed by style-src 'self' (spec 4).
    $("#shell").style.setProperty("--left-w", w + "px");
    rz.setAttribute("aria-valuenow", w);
    rz.setAttribute("aria-valuemax", maxLeft());
    rz.setAttribute("aria-valuetext", `${w} pixels wide`);
  }

  function treeKeys(e) {
    const li = e.target.closest && e.target.closest('[role=treeitem]');
    if (!li || e.target.closest("input")) return;
    const items = $$('[role=treeitem]', $("#tree")).filter((n) => n.offsetParent !== null);
    const i = items.indexOf(li);
    const expanded = li.getAttribute("aria-expanded");
    const k = e.key;
    const to = (n) => { if (n) { e.preventDefault(); focusNode(n.dataset.node); } };
    if (k === "ArrowDown") return to(items[i + 1]);
    if (k === "ArrowUp") return to(items[i - 1]);
    if (k === "Home") return to(items[0]);
    if (k === "End") return to(items[items.length - 1]);
    if (k === "ArrowRight") {
      e.preventDefault();
      if (expanded === "false") return toggleNode(li, true);
      if (expanded === "true") return to(li.querySelector('[role=group] > [role=treeitem]'));
      return;
    }
    if (k === "ArrowLeft") {
      e.preventDefault();
      if (expanded === "true") return toggleNode(li, false);
      return to(li.parentElement.closest('[role=treeitem]'));
    }
    if (k === "Enter" || k === " ") {
      e.preventDefault();
      if (li.dataset.kind === "folder") { selectFolder(li); return toggleNode(li); }
      const a = li.querySelector(":scope > a");
      if (a) a.click();
      return;
    }
    if (k === "*") {
      e.preventDefault(); e.stopPropagation();
      $$(':scope > [role=treeitem][aria-expanded="false"]', li.parentElement).forEach((n) => S.open.add(n.dataset.node));
      persist(); renderTree(); focusNode(li.dataset.node);
      return;
    }
    if (k.length === 1 && /\S/.test(k) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Type-ahead: the next visible item whose name starts with the key.
      const ch = k.toLowerCase();
      const order = items.slice(i + 1).concat(items.slice(0, i + 1));
      const hit = order.find((n) => (n.querySelector(".name") || {}).textContent.trim().toLowerCase().startsWith(ch));
      if (hit) { e.preventDefault(); e.stopPropagation(); to(hit); }
    }
  }

  function addFolder(name) {
    const ctx = ctxFolder();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
      S.newFolder = { value: name, err: "Use lower-case letters, digits and hyphens only, for example “board-2027”." };
      renderActions(); $("#nf-name").focus(); return;
    }
    const fp = ctx.folder ? ctx.folder + "/" + name : name;
    if (levelOf(ctx.bundle, ctx.folder).folders.includes(name)) {
      S.newFolder = { value: name, err: "There's already a folder with that name here." };
      renderActions(); $("#nf-name").focus(); return;
    }
    // Nothing is written: a placeholder lives in this tab only until a page is saved in it.
    S.placeholders.push({ bundle: ctx.bundle, folder: fp });
    S.open.add(ctx.bundle + ":" + fp);
    S.selected = { bundle: ctx.bundle, folder: fp };
    S.newFolder = null;
    renderActions(); renderTree();
    go(href(ctx.bundle, "new") + "?folder=" + encodeURIComponent(fp));
  }

  // ── Content pane ───────────────────────────────────────────────────────────
  const foot = () => `<footer class="foot"><span>Connect your AI app to <code>${esc(D.MCP_URL)}</code></span><span class="version">10x Wiki ${D.VERSION}</span></footer>`;
  function flashHTML() {
    if (!S.flash) return "";
    const f = S.flash; S.flash = null;
    return `<div class="banner ${f.kind || "ok"} flash" role="status">${f.kind === "warn" ? I.alert : I.check}<div><p>${f.text}</p></div></div>`;
  }

  function renderMain() {
    const r = S.route, main = $("#main");
    let inner = "", wide = false, bar = false;
    switch (r.name) {
      case "home": inner = homeView(); wide = true; break;
      case "bundle": inner = bundleView(r.bundle); wide = true; break;
      case "history": inner = historyView(r.bundle, r.q.get("page")); wide = true; break;
      case "members": inner = membersView(r.bundle); wide = true; break;
      case "page": inner = pageView(r.bundle, r.path); bar = canWrite(bundle(r.bundle)); break;
      case "source": inner = sourceView(r.bundle, r.path); break;
      case "log": inner = logView(r.bundle); break;
      case "new": inner = newPageView(r.bundle, r.q.get("folder") || ""); break;
      case "delete": inner = deleteView(r.bundle, r.path); break;
      case "undo": inner = undoView(r.bundle, r.change); break;
      case "removesource": inner = removeSourceView(r.bundle, r.path); break;
      case "search": inner = searchView(r.q.get("q") || "", r.q.get("b") || ""); wide = true; break;
      case "admin": inner = adminView(r.tab); wide = true; break;
      case "leave": inner = leaveView(r.q.get("to") || ""); break;
      case "signedout": inner = signedOutView(); break;
      case "noaccess": inner = refusal("You don't have access to this bundle", "It may not exist, or nobody has given you a role on it. Ask a bundle admin if you think you should have access."); break;
      default: inner = refusal("No such page", "It may have been deleted or renamed. Check the bundle's history to see what happened.");
    }
    main.innerHTML = `<div class="content-in${wide ? " wide" : ""}${S.edit ? " editing" : ""}">${flashHTML()}${inner}</div>${foot()}${bar ? `<div class="savebar" id="savebar"></div>` : ""}`;
    if (bar) updateSaveBar();
    if (S.edit) wireEditor();
    if (r.name === "new") wireNewPage();
  }

  function crumbs(parts) {
    return `<nav class="crumbs" aria-label="Breadcrumbs">${parts.map((p, i) => (i ? `<span aria-hidden="true">/</span>` : "") + (p.href ? `<a href="${p.href}">${esc(p.text)}</a>` : `<span>${esc(p.text)}</span>`)).join("")}</nav>`;
  }
  const roleChips = (b) => `<span class="chips">${b.personal ? `<span class="chip personal">personal</span>` : ""}${b.role === "viewer" ? tipBtn("chip role tip-chip", VIEWER_TIP, "", ROLE[b.role]) : `<span class="chip role">${ROLE[b.role]}</span>`}</span>`;

  function homeView() {
    const cards = sortedBundles().map((b) => {
      const n = pagesOf(b.id).length;
      return `<li class="card"><div class="chips">${b.personal ? `<span class="chip personal">personal</span>` : ""}<span class="chip role">${ROLE[b.role]}</span></div>
        <h2><a href="${href(b.id)}">${esc(b.name)}</a></h2><p>${esc(b.description)}</p><span class="meta">${n} ${n === 1 ? "page" : "pages"}</span></li>`;
    }).join("");
    return `<div class="page-head"><div><h1>Your bundles</h1><p class="lede">Everything you can read. Pick a page in the panel, or open a bundle.</p></div></div>
      ${D.ME.installAdmin ? `<div class="notice" role="note">${I.download}<div><p><b>Last download was 9 days ago.</b> The storage is in beta, so keep your own copy. <a href="#/admin/download">Download everything</a></p></div></div>` : ""}
      <ul class="cards">${cards}</ul>`;
  }

  function bundleTabs(b, current) {
    const n = pagesOf(b.id).length;
    return `<nav class="tabs" aria-label="${esc(b.name)}">
      <a href="${href(b.id)}"${current === "pages" ? ' aria-current="page"' : ""}>Pages <span class="count">${n}</span></a>
      <a href="${href(b.id, "history")}"${current === "history" ? ' aria-current="page"' : ""}>History</a>
      ${isBundleAdmin(b) && !b.personal ? `<a href="${href(b.id, "members")}"${current === "members" ? ' aria-current="page"' : ""}>Members</a>` : ""}
    </nav>`;
  }
  function changesFor(bid, path) {
    return D.CHANGES.filter((c) => c.bundle === bid && (!path || c.pages.includes(path)));
  }

  function bundleView(bid) {
    const b = bundle(bid), ps = pagesOf(bid).slice().sort((a, c) => a.path.localeCompare(c.path));
    const head = `${crumbs([{ text: "All bundles", href: "#/" }, { text: b.name }])}
      <div class="title-row"><div class="title-wrap"><h1>${esc(b.name)}</h1>${roleChips(b)}</div>
      ${canWrite(b) ? `<div class="page-actions"><a class="btn" href="${href(bid, "new")}">${I.plus} New page</a></div>` : ""}</div>
      <p class="lede">${esc(b.description)}</p>${bundleTabs(b, "pages")}`;
    if (!ps.length) {
      return head + `<div class="empty spaced"><div class="badge-icon">${I.file}</div><h2>No pages yet</h2>
        <p>Ask your AI to save something here. For example: “Save what we decided in this conversation to ${esc(b.name)}.”</p>
        <p>Or ask it: “What's in my notes about the Atlas launch?” once you've saved a few things.</p>
        ${canWrite(b) ? `<a class="btn" href="${href(bid, "new")}">${I.plus} New page</a>` : ""}</div>`;
    }
    const recent = changesFor(bid).slice(0, 5).map((c) => `<li><a href="${c.pages[0] ? href(bid, c.pages[0]) : href(bid, "history")}">${esc(c.summary)}</a><small>${esc(c.who)} · ${fmtShort(c.at)}</small></li>`).join("");
    return head + `<div class="split"><div><ul class="index-list">${ps.map((p) => {
      const f = folderOf(p.path);
      return `<li><a href="${href(bid, p.path)}"><strong>${f ? `<span class="small">${esc(f)}/</span> ` : ""}${esc(p.title)}</strong><span>${esc(p.description)}</span></a></li>`;
    }).join("")}</ul></div>
      <aside class="aside"><section class="panel"><h2>About this bundle</h2><p>${esc(b.audience)}</p><p>Your role: ${ROLE[b.role]}</p></section>
      <section class="panel"><h2>Recent changes</h2><ul class="changes">${recent}</ul><p class="more"><a href="${href(bid, "history")}">Full history</a></p></section></aside></div>`;
  }

  function historyView(bid, onlyPath) {
    const b = bundle(bid);
    const list = changesFor(bid, onlyPath);
    const items = list.map((c) => historyItem(b, c)).join("") || `<li><span class="what">No changes yet.</span></li>`;
    return `${crumbs([{ text: "All bundles", href: "#/" }, { text: b.name, href: href(bid) }, { text: "History" }])}
      <div class="title-row"><div class="title-wrap"><h1>${esc(b.name)}</h1>${roleChips(b)}</div></div>${bundleTabs(b, "history")}
      ${onlyPath ? `<div class="banner ok">${I.clock}<div><p>Showing changes to <b>${esc(titleFor(bid, onlyPath))}</b>. <a href="${href(bid, "history")}">Show all changes</a></p></div></div>` : ""}
      <ul class="history">${items}</ul>`;
  }
  function historyItem(b, c) {
    return `<li class="${c.undone ? "undone" : ""}"><div><div class="what">${esc(c.summary)}</div>
      <div class="pages">${c.pages.map((p) => `<a href="${href(b.id, p)}">${esc(titleFor(b.id, p))}</a>`).join("")}</div>
      <div class="meta">${triggerChip(c.trigger)} ${esc(c.who)} via ${esc(c.via)} · ${fmtDate(c.at)}</div></div>
      <div class="state">${c.undone ? "Undone" : canWrite(b) && c.trigger !== "members" ? `<a class="btn ghost small" href="${href(b.id, "undo/" + c.id)}">${I.undo} Undo</a>` : ""}</div></li>`;
  }

  function membersView(bid) {
    const b = bundle(bid);
    if (!isBundleAdmin(b)) return refusal("Not allowed", "Only bundle admins manage members.");
    const rows = (D.MEMBERS[bid] || []).map((m) => `<li><div class="who"><span class="avatar">${m.name.split(" ").map((x) => x[0]).join("")}</span><span>${esc(m.name)}${m.you ? ' <span class="you">(you)</span>' : ""}<small>${esc(m.email)}</small></span></div>
      <div class="role-form"><label class="sr-only" for="r-${esc(m.email)}">Role</label><select id="r-${esc(m.email)}" ${m.you ? "disabled" : ""}>${["viewer", "contributor", "admin"].map((r) => `<option value="${r}"${r === m.role ? " selected" : ""}>${ROLE[r]}</option>`).join("")}</select></div>
      ${m.you ? "<span></span>" : `<button class="btn ghost small danger-text" type="button" data-action="toast" data-msg="Mock: removing a member asks to confirm first.">Remove</button>`}</li>`).join("");
    return `${crumbs([{ text: "All bundles", href: "#/" }, { text: b.name, href: href(bid) }, { text: "Members" }])}
      <div class="title-row"><div class="title-wrap"><h1>${esc(b.name)}</h1>${roleChips(b)}</div></div>${bundleTabs(b, "members")}
      <div class="section-head"><h2>Members</h2></div><ul class="people">${rows}</ul>
      <div class="invite"><p><b>Add someone.</b> They must already be a member of this install. Then send them the sign-in link.</p>
      <div class="copy-row"><input type="text" readonly value="https://wiki.northwind.example/sign-in?next=/b/${bid}" aria-label="Sign-in link"><button class="btn ghost" type="button" data-action="copy" data-text="https://wiki.northwind.example/sign-in?next=/b/${bid}">${I.copy} Copy</button></div></div>`;
  }

  // Page view: read, or edit in place.
  function pageView(bid, path) {
    const b = bundle(bid), p = pageOf(bid, path), e = S.edit;
    const folders = folderOf(path).split("/").filter(Boolean);
    const crumbList = [{ text: b.name, href: href(bid) }].concat(folders.map((f) => ({ text: f }))).concat([{ text: e ? e.title || "Untitled" : p.title }]);
    let head;
    if (e) {
      head = `${crumbs(crumbList)}
        <div class="title-wrap"><span class="edit-flag">${I.edit} Editing</span></div>
        <label class="sr-only" for="ed-title">Title</label>
        <input id="ed-title" class="title-input" type="text" value="${esc(e.title)}" autocomplete="off" aria-describedby="err-title"${e.readonly ? " readonly" : ""}>
        <p class="field-err" id="err-title"${e.state === "badformat" ? "" : " hidden"}>${I.alert} Give the page a title.</p>
        <label class="sr-only" for="ed-desc">Description</label>
        <textarea id="ed-desc" class="desc-input" rows="2"${e.readonly ? " readonly" : ""}>${esc(e.desc)}</textarea>`;
    } else {
      head = `${crumbs(crumbList)}
        <div class="title-row"><div class="title-wrap"><h1>${esc(p.title)}</h1>${b.role === "viewer" ? roleChips(b) : ""}${p.needsFix ? tipBtn("chip warn tip-chip", "A link on this page points to a page that doesn't exist.", "", `${I.warn.replace('class="icon"', 'class="icon" width="14" height="14"')} Needs fixing`) : ""}</div>
        <div class="page-actions hide-phone">${canWrite(b) ? `<button class="btn ghost" type="button" data-action="edit">${I.edit} Edit <span class="kbd" aria-hidden="true">e</span></button>` : ""}
        <button class="btn ghost" type="button" data-action="toggle-right" aria-label="Page and bundle panel">${I.more}</button></div></div>
        <p class="lede">${esc(p.description)}</p>`;
    }
    const body = e ? editorHTML(e) : `<div class="prose">${renderBody(bid, p.body)}</div>`;
    return `${head}${propsBlock(b, p)}${body}<p class="page-path">${esc(path)}</p>`;
  }

  function renderBody(bid, html) {
    const t = document.createElement("template");
    t.innerHTML = html;
    t.content.querySelectorAll("a[href]").forEach((a) => {
      const h = a.getAttribute("href");
      if (/^https?:/.test(h)) { a.setAttribute("href", "#/leave?to=" + encodeURIComponent(h)); a.classList.add("ext"); }
      else if (!h.startsWith("#")) a.setAttribute("href", href(bid, h));
    });
    return t.innerHTML;
  }

  // Properties block (spec 3): every field shown, title and description editable, the rest locked.
  const LABELS = { type: "Kind", aliases: "Also called", sources: "Sources", generated: "Filed", title: "Title", description: "Description" };
  const SHOWN = ["type", "aliases", "sources", "generated"];
  const LOCK_TIP = "Kept exactly as filed. Ask your AI to change it.";
  // A small button that explains itself in the shared #tip popover: works with a mouse, a finger and the keyboard.
  const tipBtn = (cls, tip, label, inner) => `<button type="button" class="${cls}" data-tip="${esc(tip)}" popovertarget="tip" aria-controls="tip" aria-expanded="false"${label ? ` aria-label="${esc(label)}"` : ""}>${inner}</button>`;
  function propsBlock(b, p) {
    const fm = p.fm, n = fm.length;
    const get = (k) => (fm.find((x) => x[0] === k) || [])[1];
    const lock = tipBtn("why", LOCK_TIP, "Why is this locked?", I.lock);
    const pencil = canWrite(b) ? `<button class="why edit" type="button" data-action="focus-field" title="Edit" aria-label="Edit">${I.edit}</button>` : `<span></span>`;
    const friendly = (k, v) => {
      if (k === "type") return esc(String(v).charAt(0).toUpperCase() + String(v).slice(1));
      if (k === "aliases") return `<span class="chips">${v.map((a) => `<span class="chip">${esc(a)}</span>`).join("")}</span>`;
      if (k === "sources") return `<ul>${v.map((s) => sourceLink(b.id, s.resource)).join("")}</ul>`;
      if (k === "generated") {
        const o = get("origin");
        const by = { claude: "Claude", scheduled: "the scheduled task" }[v.by] || v.by;
        return `${esc(fmtDate(v.at))}${o && o.kind ? `, /${esc(o.kind)}` : ""} <span class="small">by ${esc(by)}</span>`;
      }
      return raw(v);
    };
    const raw = (v) => {
      if (Array.isArray(v)) {
        if (v.every((x) => typeof x !== "object")) return `<span class="chips">${v.map((x) => `<span class="chip">${esc(x)}</span>`).join("")}</span>`;
        return v.map((x) => Object.entries(x).map(([kk, vv]) => `<span class="kv">${esc(kk)}: ${esc(vv)}</span>`).join("")).join("");
      }
      if (v && typeof v === "object") return Object.entries(v).map(([kk, vv]) => `<span class="kv">${esc(kk)}: ${esc(vv)}</span>`).join("");
      return esc(v);
    };
    const shown = SHOWN.filter((k) => get(k) !== undefined).map((k) => `<dt>${LABELS[k]}</dt><dd>${friendly(k, get(k))}</dd>${lock}`).join("");
    const all = fm.map(([k, v]) => {
      const editable = k === "title" || k === "description";
      return `<dt>${LABELS[k] ? esc(LABELS[k]) : `<span class="key">${esc(k)}</span>`}</dt><dd>${editable ? esc(v) : raw(v)}</dd>${editable ? pencil.replace('data-action="focus-field"', `data-action="focus-field" data-field="${k}"`) : lock}`;
    }).join("");
    return `<details class="props" id="props"${isPhone() ? "" : " open"}>
      <summary>${I.chev} Properties <span class="count">${n} fields</span></summary>
      <div class="props-body"><dl class="prop-rows">${shown}</dl>
        <details class="all-props"><summary>All properties (${n})</summary><dl class="prop-rows">${all}</dl></details>
      </div></details>`;
  }
  function sourceLink(bid, res) {
    if (res.startsWith("raw/")) return `<li><a href="${href(bid, res)}">${esc(res)}</a><span class="src-kind">source, read-only</span></li>`;
    if (res.startsWith("memory/")) return `<li><a href="${href(bid, res)}">${esc(titleFor(bid, res))}</a><span class="src-kind">page</span></li>`;
    if (res.startsWith("session:")) return `<li>Conversation on ${esc(fmtDate(res.slice(8)))}</li>`;
    return `<li>${esc(res)}</li>`;
  }

  // ── Editor (stands in for the ProseMirror build; same toolbar and locked blocks) ──
  function editorHTML(e) {
    const t = document.createElement("template");
    t.innerHTML = e.html;
    // Blocks that wouldn't round-trip are locked, as in the real editor (D46).
    t.content.querySelectorAll(".table-wrap, .blocked-img").forEach((el) => {
      const wrap = document.createElement("div");
      wrap.className = "locked"; wrap.setAttribute("contenteditable", "false");
      const what = el.classList.contains("table-wrap") ? "Table" : "Image";
      wrap.innerHTML = `<div class="locked-label">${I.lock} ${what}: kept exactly as it is. Ask your AI to change it.</div>`;
      el.replaceWith(wrap); wrap.appendChild(el);
    });
    t.content.querySelectorAll("a").forEach((a) => a.classList.add("ed-link"));
    const tb = (cmd, label, inner, cls) => `<button type="button" data-cmd="${cmd}" aria-label="${label}" title="${label}"${cls ? ` class="${cls}"` : ""}${e.readonly ? " disabled" : ""}>${inner}</button>`;
    return `<div class="editor ready" id="editor" data-readonly="${!!e.readonly}">
      <div class="toolbar" role="toolbar" aria-label="Formatting">
        <select data-cmd="block" aria-label="Text style"${e.readonly ? " disabled" : ""}><option value="p">Text</option><option value="h2">Heading</option><option value="h3">Subheading</option></select>
        <span class="sep"></span>
        ${tb("bold", "Bold (" + modKey() + "B)", "B", "b")}${tb("italic", "Italic (" + modKey() + "I)", "I", "i")}${tb("link", "Link (" + modKey() + "K)", I.link)}
        <span class="sep"></span>
        ${tb("insertUnorderedList", "Bulleted list", I.list)}${tb("insertOrderedList", "Numbered list", I.olist)}${tb("blockquote", "Quote", I.quote)}
        <span class="sep"></span>
        ${tb("undo", "Undo (" + modKey() + "Z)", I.undo)}${tb("redo", "Redo (" + modKey() + "⇧Z)", I.redo)}
      </div>
      <div class="link-panel" id="link-panel" hidden><label>Link address<input type="text" id="link-url" placeholder="https:// or a page path"></label><button class="btn small" type="button" data-action="apply-link">Apply</button><button class="btn ghost small" type="button" data-action="close-link">Cancel</button></div>
      <div class="ProseMirror prose" id="ed-body" contenteditable="${e.readonly ? "false" : "true"}" role="textbox" aria-multiline="true" aria-label="Page text" spellcheck="true">${t.innerHTML}</div>
    </div>`;
  }

  function startEdit(rerender = true) {
    const r = S.route, p = pageOf(r.bundle, r.path);
    if (!p || !canWrite(bundle(r.bundle))) return;
    S.edit = { bundle: r.bundle, path: r.path, title: p.title, desc: p.description, html: p.body, summary: "", dirty: false, state: "clean", at: null, readonly: false, base: 1 };
    if (rerender) { renderMain(); renderRight(); }
    const body = $("#ed-body");
    if (body) placeCaretAtEnd(body.querySelector("p") || body);
  }
  function placeCaretAtEnd(el) {
    try { el.focus(); const s = getSelection(), rg = document.createRange(); rg.selectNodeContents(el); rg.collapse(false); s.removeAllRanges(); s.addRange(rg); } catch (e) { /* ignore */ }
  }
  function collectDraft() {
    const e = S.edit; if (!e) return;
    const t = $("#ed-title"), d = $("#ed-desc"), b = $("#ed-body");
    if (t) e.title = t.value;
    if (d) e.desc = d.value;
    if (b) {
      // Unwrap the locked blocks again so the stored body stays as it was.
      const c = b.cloneNode(true);
      c.querySelectorAll(".locked").forEach((l) => { l.querySelector(".locked-label").remove(); l.replaceWith(...l.childNodes); });
      c.querySelectorAll("a.ed-link").forEach((a) => { a.classList.remove("ed-link"); if (!a.className) a.removeAttribute("class"); });
      e.html = c.innerHTML;
    }
    const s = $("#ed-summary"); if (s) e.summary = s.value;
  }
  function markDirty() {
    const e = S.edit; if (!e || e.readonly) return;
    const wasDirty = e.dirty;
    e.dirty = true;
    if (!["stale", "readonly", "busy", "signedout"].includes(e.state) || e.state === "saved") setState("unsaved");
    if (!wasDirty) { renderTree(); updateDocTitle(); }
  }
  function wireEditor() {
    const t = $("#ed-title"), d = $("#ed-desc"), b = $("#ed-body");
    [t, d, b].forEach((el) => el && el.addEventListener("input", () => {
      if (el === t && S.edit.state === "badformat" && t.value.trim()) { $("#err-title").hidden = true; }
      markDirty();
    }));
    const tbar = $(".toolbar");
    tbar.addEventListener("mousedown", (ev) => { if (ev.target.closest("button")) ev.preventDefault(); });
    tbar.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-cmd]"); if (!btn) return;
      const cmd = btn.dataset.cmd;
      if (cmd === "link") { const lp = $("#link-panel"); lp.hidden = !lp.hidden; if (!lp.hidden) $("#link-url").focus(); return; }
      if (cmd === "blockquote") document.execCommand("formatBlock", false, "blockquote");
      else document.execCommand(cmd, false, null);
      markDirty();
    });
    tbar.querySelector("select").addEventListener("change", (ev) => { b.focus(); document.execCommand("formatBlock", false, ev.target.value); markDirty(); });
    b.addEventListener("click", (ev) => { if (ev.target.closest("a")) ev.preventDefault(); });
    b.addEventListener("keydown", (ev) => {
      const mod = ev.metaKey || ev.ctrlKey;
      if (mod && ev.key.toLowerCase() === "k") { ev.preventDefault(); $("#link-panel").hidden = false; $("#link-url").focus(); }
    });
  }

  // ── Save bar and save states (spec 2.4) ─────────────────────────────────────
  function setState(st) {
    if (!S.edit) return;
    S.edit.state = st;
    updateSaveBar();
    const live = { saved: ["polite", "Saved"], nochange: ["polite", "No changes to save"], saving: ["polite", "Saving"], stale: ["assertive", "Not saved. Sam's AI changed this page at 10:40. Your text is kept."], readonly: ["assertive", "Not saved. You can't change pages in this bundle any more. Your text is kept."], busy: ["assertive", "Not saved. Someone else is saving to this bundle right now. Your text is kept."], signedout: ["assertive", "Not saved. You've been signed out. Your text is kept."], badformat: ["assertive", "Not saved. Give the page a title."] }[st];
    if (live) announce(live[1], live[0]);
  }
  function announce(text, how) {
    const el = how === "assertive" ? $("#live-assert") : $("#live-polite");
    el.textContent = ""; setTimeout(() => (el.textContent = text), 30);
  }
  function lastChangeAt(bid, path) {
    const c = changesFor(bid, path).find((x) => !x.undone);
    return c ? fmtShort(c.at) : "";
  }
  // The bar's height feeds the editor's scroll padding, so the caret never hides under a tall refusal.
  const barObserver = window.ResizeObserver ? new ResizeObserver(([en]) => $("#shell").style.setProperty("--bar-h", Math.ceil(en.target.getBoundingClientRect().height) + "px")) : null;
  function updateSaveBar() {
    const bar = $("#savebar"); if (!bar) return;
    if (barObserver) { barObserver.disconnect(); barObserver.observe(bar); }
    const hadFocus = bar.contains(document.activeElement);
    const e = S.edit, r = S.route;
    const b = bundle(r.bundle);
    bar.classList.remove("refused");
    if (!e) {
      bar.innerHTML = `<div class="savebar-in"><span class="state">${I.check} Saved · ${esc(lastChangeAt(r.bundle, r.path))}</span><span class="grow"></span>
        <button class="btn show-phone" type="button" data-action="edit">${I.edit} Edit</button></div>`;
      return;
    }
    const summary = `<label class="summary"><span class="sr-only">What did you change? (optional)</span><input type="text" id="ed-summary" placeholder="What did you change? (optional)" value="${esc(e.summary)}"${e.readonly ? " readonly" : ""}></label>`;
    const done = `<button class="btn ghost" type="button" data-action="done">Done</button>`;
    const saveBtn = (dis) => `<button class="btn" type="button" data-action="save"${dis ? " disabled" : ""}>Save <span class="kbd hide-phone" aria-hidden="true">${modKey()}S</span></button>`;
    let state = "", btns = "";
    switch (e.state) {
      case "clean": state = `<span class="state">${I.check} Saved · ${esc(e.at || lastChangeAt(e.bundle, e.path))}</span>`; btns = done + saveBtn(); break;
      case "unsaved": state = `<span class="state unsaved">Unsaved changes</span>`; btns = done + saveBtn(); break;
      case "saving": state = `<span class="state"><span class="spin" aria-hidden="true"></span> Saving…</span>`; btns = done + saveBtn(true); break;
      case "saved": state = `<span class="state ok">${I.check} Saved · ${esc(e.at)}</span>`; btns = done + saveBtn(); break;
      case "nochange": state = `<span class="state">${I.check} No changes to save</span>`; btns = done + saveBtn(); break;
      case "badformat": state = `<span class="state">${I.alert}<span class="msg"><span>Not saved.</span><small>Give the page a title.</small></span></span>`; btns = done + saveBtn(); bar.classList.add("refused"); break;
      case "stale":
        bar.classList.add("refused");
        state = `<span class="state">${I.alert}<span class="msg"><span>Not saved. <i>Sam</i>'s AI changed this page at 10:40.</span><small><span class="hide-phone">Your text is still here. Their version is in the side panel.</span><span class="show-phone">Your text is still here. Compare it with Their version.</span></small></span></span>`;
        btns = `<button class="btn ghost show-phone" type="button" data-action="toggle-right">Their version</button><button class="btn ghost" type="button" data-action="discard-mine">Discard mine</button><button class="btn" type="button" data-action="save-over">Save over theirs</button>`;
        break;
      case "readonly":
        bar.classList.add("refused");
        state = `<span class="state danger">${I.lock}<span class="msg"><span>Not saved. You can't change pages in <i>${esc(b.name)}</i> any more.</span><small>Your text is kept. Copy it to keep it somewhere else.</small></span></span>`;
        btns = done + `<button class="btn" type="button" data-action="copy-mine">${I.copy} Copy my text</button>`;
        break;
      case "busy":
        bar.classList.add("refused");
        state = `<span class="state">${I.clock}<span class="msg"><span>Not saved. Someone else is saving to this bundle right now.</span><small>Your text is kept. Try again in a moment.</small></span></span>`;
        btns = done + `<button class="btn" type="button" data-action="retry">Try again</button>`;
        break;
      case "signedout":
        bar.classList.add("refused");
        state = `<span class="state">${I.out}<span class="msg"><span>Not saved. You've been signed out.</span><small>Your text is kept. Sign in in a new tab, then come back and try again.</small></span></span>`;
        btns = `<a class="btn ghost" href="#/" target="_blank" rel="noopener noreferrer" data-action="sign-in-tab">${I.out} Sign in</a><button class="btn" type="button" data-action="retry">Try again</button>`;
        break;
    }
    bar.innerHTML = `<div class="savebar-in">${state}${e.state === "stale" || e.state === "readonly" ? '<span class="grow"></span>' : summary}<span class="btns">${btns}</span></div>`;
    // Re-rendering the bar would drop focus on the floor. If it was here, keep it here:
    // a refusal takes focus to its message (read out with it), otherwise back to Save.
    const st = $(".state", bar);
    st.tabIndex = -1;
    if (bar.classList.contains("refused")) st.classList.add("msg-focus");
    if (!hadFocus) return;
    const saveB = $('[data-action="save"]:not([disabled])', bar);
    (bar.classList.contains("refused") ? st : saveB || st).focus();
  }

  function save(opts = {}) {
    const e = S.edit;
    if (!e || e.state === "saving" || e.readonly) return;
    collectDraft();
    const errEl = $("#err-title");
    if (!e.title.trim()) { if (errEl) errEl.hidden = false; setState("badformat"); $("#ed-title").focus(); return; }
    if (errEl) errEl.hidden = true;
    if (!e.dirty && !opts.force) { setState("nochange"); return; }
    setState("saving");
    const result = opts.force ? "ok" : S.nextResult;
    const finish = () => {
      if (!S.edit) return;
      if (result === "ok") commit();
      else {
        setState(result);
        if (result === "stale") { S.edit.theirs = true; if (!isPhone()) S.rightOpen = true; applyShell(); renderRight(); } // on a phone the sheet would cover your text; a button opens it
        if (result === "readonly") makeReadonly();
        setNext("ok");
      }
    };
    if (opts.instant) finish(); else setTimeout(finish, 900);
  }
  function setNext(v) { S.nextResult = v; const sel = $("#mock-next"); if (sel) sel.value = v; }
  function commit() {
    const e = S.edit, p = pageOf(e.bundle, e.path);
    p.title = e.title.trim(); p.description = e.desc.trim(); p.body = e.html;
    p.fm = p.fm.map(([k, v]) => [k, k === "title" ? p.title : k === "description" ? p.description : v]);
    e.at = nextClock();
    D.CHANGES.unshift({ id: "w" + Date.now(), bundle: e.bundle, at: "2026-12-06T" + e.at, who: D.ME.name, via: "web app", trigger: "web", summary: e.summary.trim() || "Edited " + p.title, pages: [e.path] });
    e.dirty = false; e.base += 1; e.theirs = false; e.summary = "";
    setState("saved");
    const s = $("#ed-summary"); if (s) s.value = "";
    renderTree(); renderRight(); updateDocTitle();
  }
  function makeReadonly() {
    const e = S.edit; e.readonly = true;
    $("#ed-body").setAttribute("contenteditable", "false");
    $("#editor").dataset.readonly = "true";
    ["#ed-title", "#ed-desc"].forEach((s) => $(s).setAttribute("readonly", ""));
  }
  function exitEdit() {
    const r = S.route;
    S.edit = null;
    if (r.edit) { r.edit = false; history.replaceState(null, "", href(r.bundle, r.path)); lastHash = location.hash; }
    renderMain(); renderTree(); renderRight(); updateDocTitle();
    $("#main").focus();
  }
  function done() {
    const e = S.edit; if (!e) return;
    collectDraft();
    if (e.dirty && !e.readonly) askLeave(exitEdit, "Stop editing?");
    else exitEdit();
  }

  function askLeave(proceed, heading) {
    const e = S.edit;
    openDialog({
      title: heading || "Leave without saving?",
      body: `<p>You have unsaved changes to “${esc(e.title || "this page")}”. They're only in this tab.</p>`,
      actions: [
        { label: "Keep editing", cls: "ghost", fn: () => {} },
        { label: "Discard", cls: "ghost danger-text", fn: () => { S.edit.dirty = false; proceed(); } },
        { label: "Save", cls: "", fn: () => {
          save();
          const wait = setInterval(() => {
            if (!S.edit) return clearInterval(wait);
            if (S.edit.state === "saved") { clearInterval(wait); proceed(); }
            else if (S.edit.state !== "saving") clearInterval(wait);
          }, 100);
        } },
      ],
    });
  }

  // ── Other content views ────────────────────────────────────────────────────
  function sourceView(bid, path) {
    const b = bundle(bid), s = rawOf(bid, path);
    return `${crumbs([{ text: b.name, href: href(bid) }, { text: "Sources" }, { text: path.split("/").pop() }])}
      <div class="title-row"><div class="title-wrap"><h1>${esc(s.title)}</h1><span class="chip">Source</span></div>
      <div class="page-actions hide-phone"><button class="btn ghost" type="button" data-action="toggle-right" aria-label="Page and bundle panel">${I.more}</button></div></div>
      <div class="source-banner">${I.lock}<div><b>A filed source.</b> It's read-only and stays exactly as it was filed, so pages can point to it as evidence.</div></div>
      <dl class="details"><dt>Filed</dt><dd>${esc(s.filed)}</dd><dt>Cited by</dt><dd><ul>${s.citedBy.map((p) => `<li><a href="${href(bid, p)}">${esc(titleFor(bid, p))}</a></li>`).join("")}</ul></dd></dl>
      <div class="source-text">${esc(s.text)}</div>
      <p class="page-path">${esc(path)}</p>`;
  }
  function logLines(bid) {
    return changesFor(bid).map((c) => `<li><b>${fmtDate(c.at)}</b> · ${esc(c.who)} via ${esc(c.via)}: ${esc(c.summary)}${c.undone ? " (undone)" : ""}</li>`).join("");
  }
  function logView(bid) {
    const b = bundle(bid);
    return `${crumbs([{ text: b.name, href: href(bid) }, { text: "Log" }])}<h1>Log</h1>
      <div class="source-banner">${I.lock}<div>Written by 10x Wiki after every change. Read-only.</div></div>
      <div class="prose"><ul>${logLines(bid)}</ul></div><p class="page-path">memory/log.md</p>`;
  }
  const slug = (t) => t.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-");
  function newPageView(bid, folder) {
    const b = bundle(bid);
    if (!canWrite(b)) return refusal("Not allowed", "You can read and search here. Ask a bundle admin to change pages.");
    const pre = folder ? folder + "/" : "";
    return `${crumbs([{ text: b.name, href: href(bid) }].concat(folder ? folder.split("/").map((f) => ({ text: f })) : []).concat([{ text: "New page" }]))}
      <h1>New page</h1><p class="lede">In ${esc(b.name)}${folder ? " › " + esc(folder.split("/").join(" › ")) : ""}. Saved as one change, like any other.</p>
      <div id="np-err"></div>
      <form class="form" id="np-form" novalidate>
        <label class="field"><span class="label">Title</span><input type="text" id="np-title" autocomplete="off" required></label>
        <label class="field"><span class="label">Description</span><span class="hint">One line. It shows under the title and in search.</span><textarea id="np-desc" rows="2"></textarea></label>
        <label class="field"><span class="label">Kind</span><select id="np-kind">${["reference", "decision", "person", "project", "meeting", "process", "note"].map((k) => `<option>${k}</option>`).join("")}</select></label>
        <label class="field"><span class="label">File name</span><span class="hint">Made from the title. Folders are allowed, such as <code>people/ana.md</code>.</span>
          <span class="with-prefix"><span>memory/</span><input type="text" id="np-file" value="${esc(pre)}" data-pre="${esc(pre)}" spellcheck="false"></span></label>
        <div class="field"><span class="label" id="np-body-l">Text</span>
          <div class="editor ready"><div class="toolbar" role="toolbar" aria-label="Formatting"><button type="button" class="b" data-ncmd="bold" aria-label="Bold">B</button><button type="button" class="i" data-ncmd="italic" aria-label="Italic">I</button><span class="sep"></span><button type="button" data-ncmd="insertUnorderedList" aria-label="Bulleted list">${I.list}</button><button type="button" data-ncmd="insertOrderedList" aria-label="Numbered list">${I.olist}</button></div>
          <div class="ProseMirror prose" id="np-body" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="np-body-l"><p></p></div></div></div>
        <div class="form-actions"><button class="btn" type="submit">Create page</button><a class="btn ghost" href="${href(bid)}">Cancel</a></div>
      </form>`;
  }
  function wireNewPage() {
    const f = $("#np-file"), t = $("#np-title");
    let touched = false;
    f.addEventListener("input", () => (touched = true));
    t.addEventListener("input", () => { if (!touched) f.value = f.dataset.pre + (t.value.trim() ? slug(t.value) + ".md" : ""); });
    $(".toolbar", $("#np-form")).addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
    $(".toolbar", $("#np-form")).addEventListener("click", (e) => { const b = e.target.closest("[data-ncmd]"); if (b) document.execCommand(b.dataset.ncmd, false, null); });
    $("#np-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const r = S.route, bid = r.bundle;
      const title = t.value.trim(), file = f.value.trim();
      const err = (m) => { $("#np-err").innerHTML = `<div class="banner warn" role="alert">${I.alert}<div><strong>Not created.</strong><p>${m}</p></div></div>`; };
      if (!title) { err("Give the page a title."); t.focus(); return; }
      if (!/^([a-z0-9]+(-[a-z0-9]+)*\/)*[a-z0-9]+(-[a-z0-9]+)*\.md$/.test(file)) { err("Use lower-case letters, digits and hyphens for the file name, ending in .md. Your text is kept."); f.focus(); return; }
      const path = "memory/" + file;
      if (pageOf(bid, path)) { err("A page with that file name already exists. Pick another; your text is kept."); f.focus(); return; }
      const kind = $("#np-kind").value, desc = $("#np-desc").value.trim();
      D.PAGES[bid].push({ path, title, description: desc, kind, body: $("#np-body").innerHTML, fm: [["type", kind], ["title", title], ["description", desc], ["generated", { by: "web", at: "2026-12-06" }]] });
      D.CHANGES.unshift({ id: "n" + Date.now(), bundle: bid, at: "2026-12-06T" + nextClock(), who: D.ME.name, via: "web app", trigger: "web", summary: "Created " + title, pages: [path] });
      S.placeholders = S.placeholders.filter((ph) => !(ph.bundle === bid && relOf(path).startsWith(ph.folder + "/")));
      S.loaded.add(bid);
      S.flash = { text: `Page created. <b>${esc(title)}</b> is in ${esc(bundle(bid).name)}.` };
      go(href(bid, path));
    });
  }
  function deleteView(bid, path) {
    const b = bundle(bid), p = pageOf(bid, path);
    if (!p || !canWrite(b)) return refusal("Not allowed", "You can read and search here. Ask a bundle admin to change pages.");
    return `<div class="message wide"><div class="badge-icon warn">${I.trash}</div><h2>Delete “${esc(p.title)}”?</h2>
      <p>The page is removed from ${esc(b.name)}, and links to it stop working. It stays in the history, and you can undo this from History.</p>
      <div class="actions"><button class="btn danger" type="button" data-action="confirm-delete">Delete page</button><a class="btn ghost" href="${href(bid, path)}">Cancel</a></div></div>`;
  }
  function undoView(bid, cid) {
    const b = bundle(bid), c = D.CHANGES.find((x) => x.id === cid && x.bundle === bid);
    if (!c) return refusal("No such change", "It may already have been undone.");
    const idx = D.CHANGES.indexOf(c);
    const later = D.CHANGES.slice(0, idx).filter((x) => x.bundle === bid && !x.undone && x.pages.some((p) => c.pages.includes(p)));
    if (later.length) {
      const l = later[later.length - 1];
      return `<div class="message wide"><div class="badge-icon warn">${I.alert}</div><h2>This change can't be undone on its own</h2>
        <p>A later change also changed ${l.pages.filter((p) => c.pages.includes(p)).map((p) => `“${esc(titleFor(bid, p))}”`).join(", ")}: “${esc(l.summary)}” by ${esc(l.who)}, ${fmtDate(l.at)}.</p>
        <p>Undo that one first, or edit the page by hand.</p>
        <div class="actions"><a class="btn ghost" href="${href(bid, "history")}">Back to history</a></div></div>`;
    }
    return `<div class="message wide"><div class="badge-icon">${I.undo}</div><h2>Undo “${esc(c.summary)}”?</h2>
      <p>This makes a new change that puts back ${c.pages.map((p) => `“${esc(titleFor(bid, p))}”`).join(", ") || "what it changed"} as they were before. Both stay in the history.</p>
      <div class="actions"><button class="btn" type="button" data-action="confirm-undo" data-id="${c.id}">Undo change</button><a class="btn ghost" href="${href(bid, "history")}">Cancel</a></div></div>`;
  }
  function removeSourceView(bid, path) {
    const b = bundle(bid), s = rawOf(bid, path);
    if (!s || !isBundleAdmin(b)) return refusal("Not allowed", "Only bundle admins remove sources.");
    return `<div class="message wide"><div class="badge-icon warn">${I.trash}</div><h2>Remove this source?</h2>
      <p><b>${esc(path)}</b> is removed from ${esc(b.name)}. It stays in the history and in any download, and you can undo it.</p>
      <p>These pages cite it. Their Sources will point to a removed file:</p>
      <ul>${s.citedBy.map((p) => `<li><a href="${href(bid, p)}">${esc(titleFor(bid, p))}</a></li>`).join("")}</ul>
      <div class="actions"><button class="btn danger" type="button" data-action="confirm-remove-source">Remove source</button><a class="btn ghost" href="${href(bid, path)}">Cancel</a></div></div>`;
  }
  function searchView(q, only) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const strip = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const results = [];
    for (const b of sortedBundles()) {
      if (only && b.id !== only) continue;
      for (const p of pagesOf(b.id)) {
        const text = strip(p.body);
        const hay = (p.title + " " + p.description + " " + text).toLowerCase();
        if (words.length && words.every((w) => hay.includes(w))) {
          const i = text.toLowerCase().indexOf(words[0]);
          const snip = i >= 0 ? (i > 60 ? "…" : "") + text.slice(Math.max(0, i - 60), i + 120) + "…" : p.description;
          results.push({ b, p, snip });
        }
      }
    }
    const mark = (s) => { let out = esc(s); words.forEach((w) => { out = out.replace(new RegExp("(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"), "<mark>$1</mark>"); }); return out; };
    const scope = only ? bundle(only) : null;
    return `<h1>Search</h1>
      <form class="search-form" id="search-form"><label>Words<input type="search" name="q" value="${esc(q)}"></label>
      <label>Bundle<select name="b"><option value="">All bundles</option>${sortedBundles().map((b) => `<option value="${b.id}"${b.id === only ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>
      <button class="btn" type="submit">${I.search} Search</button></form>
      <p class="count">${results.length} ${results.length === 1 ? "result" : "results"}${scope ? ` in ${esc(scope.name)} · <a href="#/search?q=${encodeURIComponent(q)}">Search all bundles</a>` : ""}</p>
      <ul class="results">${results.slice(0, 50).map(({ b, p, snip }) => `<li><h2><a href="${href(b.id, p.path)}">${mark(p.title)}</a></h2>
        <div class="where"><span class="chip">${esc(b.name)}</span><span>${esc(p.path)}</span></div><p>${mark(snip)}</p></li>`).join("")}</ul>`;
  }
  function adminView(tab) {
    const tabs = [["people", "People"], ["bundles", "Bundles"], ["audit", "Audit"], ["download", "Download everything"], ["health", "Health"]];
    const nav = `<nav class="tabs" aria-label="Admin">${tabs.map(([k, l]) => `<a href="#/admin/${k}"${k === tab ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;
    let body;
    if (tab === "people") {
      const ppl = [["Jordan Blake", "jordan@northwind.example", "Install admin", true], ["Ana Ruiz", "ana@northwind.example", "Member"], ["Sam Lee", "sam@northwind.example", "Member"], ["Priya Shah", "priya@northwind.example", "Install admin"], ["Lena Okafor", "lena@northwind.example", "Member"], ["Tom Becker", "tom@northwind.example", "Member"]];
      body = `<div class="section-head"><h2>People</h2><button class="btn small" type="button" data-action="toast" data-msg="Mock: Invite opens the existing invite form here.">${I.plus} Invite</button></div>
        <ul class="admin-list">${ppl.map(([n, m, r, you]) => `<li><div><div class="name">${esc(n)}${you ? ' <span class="you">(you)</span>' : ""} <span class="chip ${r === "Install admin" ? "role" : ""}">${r}</span></div><div class="meta">${esc(m)}</div></div><span></span></li>`).join("")}</ul>`;
    } else {
      body = `<div class="empty spaced"><h2>${esc(tabs.find((t) => t[0] === tab)[1])}</h2><p>Unchanged from today's app. In the new layout it renders here, in the content pane, with the tree still in view.</p></div>`;
    }
    return `${crumbs([{ text: "All bundles", href: "#/" }, { text: "Admin" }])}<h1>Admin</h1><p class="lede">Manage this install: people, bundles, the audit log, downloads and health.</p>${nav}${body}`;
  }
  function leaveView(to) {
    return `<div class="message wide"><div class="badge-icon warn">${I.out}</div><h2>You're leaving this bundle</h2>
      <p>This link goes to a website outside 10x Wiki. Check the address before you continue.</p>
      <p class="url">${esc(to)}</p>
      <div class="actions"><a class="btn" href="${esc(to)}" target="_blank" rel="noopener noreferrer">Continue</a><button class="btn ghost" type="button" data-action="back">Go back</button></div></div>`;
  }
  function signedOutView() {
    clearRemembered();
    return `<div class="message wide"><a class="brand" href="#/"><b><span>10x</span> Wiki</b></a><h1>You're signed out</h1>
      <p>This browser has forgotten your panel layout and open folders, so the next person starts fresh.</p>
      <div class="actions"><a class="btn" href="#/">Sign in again</a></div></div>`;
  }
  function refusal(h, p) {
    return `<div class="message wide"><div class="badge-icon warn">${I.alert}</div><h2>${esc(h)}</h2><p>${esc(p)}</p><div class="actions"><a class="btn ghost" href="#/">Your bundles</a></div></div>`;
  }

  // ── Right panel (spec 2.5) ─────────────────────────────────────────────────
  function renderRight() {
    const r = S.route, b = r.bundle && bundle(r.bundle);
    let html = `<div class="right-head"><h2>Page and bundle</h2><button class="icon-btn" type="button" data-action="close-right" aria-label="Close the panel">${I.x}</button></div>`;
    if (!b) { $("#right").innerHTML = html + `<p class="rp-empty">Open a page to see its history, and the bundle's members and log.</p>`; return; }
    const p = r.name === "page" ? pageOf(r.bundle, r.path) : null;
    const src = r.name === "source" ? rawOf(r.bundle, r.path) : null;
    if (p) {
      const hist = changesFor(b.id, p.path).slice(0, 10);
      const theirs = S.edit && S.edit.theirs && S.edit.path === p.path;
      html += `<details class="rp" open><summary>Page ${I.chev}</summary><div class="rp-body">
        ${theirs ? `<section class="theirs-panel" aria-label="Their version"><h3>Their version · Sam's AI, 10:40</h3><div class="prose">${D.STALE_THEIRS[p.path] || renderBody(b.id, p.body)}</div><p class="small">Your text is unchanged in the editor. Save over theirs, or discard yours and keep this.</p></section>` : ""}
        <section><h3>History</h3><ul class="rp-changes">${hist.map((c) => `<li class="${c.undone ? "undone" : ""}"><span class="what">${esc(c.summary)}</span>
          <span class="meta">${triggerChip(c.trigger)} ${esc(c.who)} · ${fmtShort(c.at)}</span>
          ${canWrite(b) && !c.undone ? `<a class="btn ghost small undo" href="${href(b.id, "undo/" + c.id)}" aria-label="Undo: ${esc(c.summary)}">${I.undo}</a>` : ""}</li>`).join("") || "<li>No changes yet.</li>"}</ul>
          <p><a href="${href(b.id, "history")}?page=${encodeURIComponent(p.path)}">Full history</a></p></section>
        <section><h3>This page</h3><p class="path">${esc(p.path)}</p>
          <div class="rp-row"><button class="btn ghost small" type="button" data-action="copy" data-text="https://wiki.northwind.example/b/${b.id}/${esc(p.path)}">${I.link} Copy link</button>
          ${canWrite(b) ? `<a class="btn ghost small danger-text" href="${href(b.id, "delete/" + p.path)}">${I.trash} Delete page</a>` : ""}</div></section>
      </div></details>`;
    }
    if (src) {
      html += `<details class="rp" open><summary>Source ${I.chev}</summary><div class="rp-body">
        <section><h3>This source</h3><p class="path">${esc(src.path)}</p><div class="rp-row"><button class="btn ghost small" type="button" data-action="copy" data-text="https://wiki.northwind.example/b/${b.id}/${esc(src.path)}">${I.link} Copy link</button></div></section></div></details>`;
    }
    const recent = changesFor(b.id).slice(0, 5);
    html += `<details class="rp" open><summary>Bundle ${I.chev}</summary><div class="rp-body">
      <section><h3>About</h3><dl><dt>Bundle</dt><dd><a href="${href(b.id)}">${esc(b.name)}</a></dd><dt>Audience</dt><dd>${esc(b.audience)}</dd><dt>Your role</dt><dd>${ROLE[b.role]}</dd></dl></section>
      <section><h3>Recent changes</h3>${recent.length ? `<ul class="rp-changes">${recent.map((c) => `<li><span class="what">${esc(c.summary)}</span><span class="meta">${triggerChip(c.trigger)} ${esc(c.who)} · ${fmtShort(c.at)}</span></li>`).join("")}</ul>` : `<p class="small">No changes yet.</p>`}</section>
      <details class="log"><summary>Log</summary><div class="log-body"><p class="note">Written by 10x Wiki after every change. Read-only.</p><ul>${logLines(b.id) || "<li>Nothing yet.</li>"}</ul><a href="${href(b.id, "memory/log.md")}">Full log</a></div></details>
      <div class="rp-row">
        ${isBundleAdmin(b) && !b.personal ? `<a class="btn ghost small" href="${href(b.id, "members")}">${I.users} Members</a>` : ""}
        ${canWrite(b) ? `<a class="btn ghost small" href="${href(b.id, "new")}">${I.filePlus} New page</a>` : ""}
        ${src && isBundleAdmin(b) ? `<a class="btn ghost small danger-text" href="${href(b.id, "remove-source/" + src.path)}">${I.trash} Remove source</a>` : ""}
      </div></div></details>`;
    $("#right").innerHTML = html;
  }

  // ── Shell state: panels, drawer ────────────────────────────────────────────
  function applyShell() {
    const sh = $("#shell"), phone = isPhone();
    sh.classList.toggle("left-collapsed", !phone && S.leftCollapsed);
    sh.classList.toggle("right-open", S.rightOpen);
    sh.classList.toggle("drawer-open", phone && S.drawerOpen);
    $("#scrim").classList.toggle("show", phone && S.drawerOpen);
    applyWidth();
    const bl = $("#btn-left");
    if (bl) bl.setAttribute("aria-expanded", String(phone ? S.drawerOpen : !S.leftCollapsed));
    ["#btn-right", "#btn-right-phone"].forEach((s) => { const x = $(s); if (x) x.setAttribute("aria-expanded", String(S.rightOpen)); });
    // The drawer stays the "Bundles" navigation landmark. While it (or the phone sheet) is open,
    // everything behind it is inert, header included, so focus and screen readers stay inside.
    const drawer = phone && S.drawerOpen, sheet = phone && S.rightOpen;
    $(".top").inert = drawer || sheet;
    $("#main").inert = drawer || sheet;
    $("#right").inert = drawer;
    $("#left").inert = sheet;
  }
  function setDrawer(open) {
    S.drawerOpen = open;
    applyShell();
    if (open) setTimeout(() => { const cur = $('#tree [role=treeitem][tabindex="0"]'); (cur || $("#tree-filter")).focus(); }, 30);
    else { const b = $("#btn-left"); if (b && isPhone()) b.focus(); }
  }
  function toggleLeft() {
    if (isPhone()) return setDrawer(!S.drawerOpen);
    S.leftCollapsed = !S.leftCollapsed; persist(); applyShell();
  }
  let rightOpener = null;
  function setRight(open, opts = {}) {
    const wasInside = $("#right").contains(document.activeElement);
    if (open && !S.rightOpen) rightOpener = document.activeElement;
    S.rightOpen = open;
    if (!isPhone() && !isTablet()) { persist(); applyWidth(); }
    applyShell();
    if (open) {
      // An overlay always takes focus; the desktop column takes it when opened from the keyboard.
      if (opts.focus || isPhone() || isTablet()) setTimeout(() => { const c = $("#right .right-head button"); if (c) c.focus(); }, 30);
    } else if (wasInside || opts.focus || isPhone()) {
      const back = rightOpener && document.contains(rightOpener) && rightOpener.offsetParent !== null ? rightOpener : $(isPhone() ? "#btn-right-phone" : "#btn-right");
      if (back) back.focus();
      rightOpener = null;
    }
  }

  // ── Dialogs (in the page, never browser dialogs) ───────────────────────────
  let dialogClose = null;
  function openDialog({ title, body, actions, describe = true }) {
    closeDialog();
    const prev = document.activeElement;
    // showModal() makes the rest of the page inert and keeps focus inside: no hand-made trap.
    const dlg = document.createElement("dialog");
    dlg.className = "dialog";
    dlg.setAttribute("aria-labelledby", "dlg-h");
    if (describe) dlg.setAttribute("aria-describedby", "dlg-d");
    dlg.innerHTML = `<div class="dialog-in"><h2 id="dlg-h">${esc(title)}</h2><div class="dialog-d" id="dlg-d">${body}</div><div class="actions">${actions.map((a, i) => `<button class="btn ${a.cls}" type="button" data-i="${i}">${esc(a.label)}</button>`).join("")}</div></div>`;
    document.body.appendChild(dlg);
    const btns = $$("button", dlg);
    const close = () => { dialogClose = null; if (dlg.open) dlg.close(); dlg.remove(); if (prev && prev.focus && document.contains(prev)) prev.focus(); };
    dialogClose = close;
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    dlg.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-i]");
      if (b) { close(); actions[+b.dataset.i].fn(); }
      else if (e.target === dlg) close(); // the backdrop
    });
    dlg.showModal();
    btns[btns.length - 1].focus();
  }
  function closeDialog() { if (dialogClose) { dialogClose(); return true; } return false; }
  function shortcuts() {
    const m = modKey();
    openDialog({
      title: "Keyboard shortcuts",
      body: `<dl class="keys">
        <dt><span class="kbd">${m}S</span></dt><dd>Save (while editing)</dd>
        <dt><span class="kbd">e</span></dt><dd>Edit this page</dd>
        <dt><span class="kbd">Esc</span></dt><dd>Done editing, close a panel or this box</dd>
        <dt><span class="kbd">/</span></dt><dd>Search in the panel</dd>
        <dt><span class="kbd">${m}\\</span></dt><dd>Show or hide the bundles panel</dd>
        <dt><span class="kbd">${m}⇧\\</span></dt><dd>Show or hide the page and bundle panel</dd>
        <dt><span class="kbd">?</span></dt><dd>This list</dd>
        <dt><span class="kbd">↑ ↓ ← →</span></dt><dd>Move in the tree, open and close folders. Type a letter to jump.</dd>
      </dl>`,
      actions: [{ label: "Close", cls: "", fn: () => {} }],
      describe: false,
    });
  }
  const toastEl = (() => {
    const t = document.createElement("div");
    t.className = "toast"; t.id = "toast"; t.setAttribute("role", "status"); t.hidden = true;
    document.body.appendChild(t);
    let timer = null, left = 0, started = 0, held = false;
    const run = (ms) => { clearTimeout(timer); left = ms; started = Date.now(); timer = setTimeout(() => { t.hidden = true; }, ms); };
    const hold = () => { if (t.hidden || held) return; held = true; clearTimeout(timer); left = Math.max(0, left - (Date.now() - started)); };
    const release = () => { if (!held) return; held = false; run(Math.max(left, 2000)); };
    t.addEventListener("mouseenter", hold); t.addEventListener("mouseleave", release);
    t.addEventListener("focusin", hold); t.addEventListener("focusout", release);
    return { show(msg) { held = false; t.textContent = msg; t.hidden = false; run(Math.max(4000, msg.length * 50 + 2500)); } };
  })();
  function toast(msg) { toastEl.show(msg); }
  function copyText(text, msg) {
    const ok = () => toast(msg || "Copied");
    try { navigator.clipboard.writeText(text).then(ok, () => toast("Couldn't reach the clipboard here (it's a mock opened from disk).")); }
    catch (e) { toast("Couldn't reach the clipboard here."); }
  }
  function toMarkdown(html) {
    const t = document.createElement("div"); t.innerHTML = html;
    const walk = (n) => {
      if (n.nodeType === 3) return n.textContent;
      const inner = Array.from(n.childNodes).map(walk).join("");
      switch (n.nodeName) {
        case "H2": return "\n## " + inner + "\n\n"; case "H3": return "\n### " + inner + "\n\n";
        case "P": return inner + "\n\n"; case "STRONG": case "B": return "**" + inner + "**"; case "EM": case "I": return "*" + inner + "*";
        case "A": return "[" + inner + "](" + n.getAttribute("href") + ")"; case "LI": return (n.parentNode.nodeName === "OL" ? "1. " : "- ") + inner.trim() + "\n";
        case "UL": case "OL": return inner + "\n"; case "BLOCKQUOTE": return inner.trim().split("\n").map((l) => "> " + l).join("\n") + "\n\n";
        default: return inner;
      }
    };
    return walk(t).replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  // ── Global events ──────────────────────────────────────────────────────────
  document.addEventListener("click", (e) => {
    const tb = e.target.closest("[data-tip]");
    if (tb) { e.preventDefault(); toggleTip(tb); return; }
    const a = e.target.closest("[data-action]");
    if (!a) {
      const acc = $(".account[open]"); if (acc && !e.target.closest(".account")) acc.open = false;
      return;
    }
    const act = a.dataset.action;
    const r = S.route;
    switch (act) {
      case "toggle-left": e.preventDefault(); toggleLeft(); break;
      case "close-drawer": setDrawer(false); break;
      case "toggle-right": setRight(!S.rightOpen, { focus: e.detail === 0 }); break;
      case "close-right": setRight(false); break;
      case "shortcuts": shortcuts(); break;
      case "edit": startEdit(); break;
      case "focus-field": {
        const f = a.dataset.field || "title";
        if (!S.edit) startEdit();
        const el = $(f === "description" ? "#ed-desc" : "#ed-title"); if (el) { el.focus(); el.select && el.select(); }
        break;
      }
      case "save": save(); break;
      case "save-over": save({ force: true }); break;
      case "retry": save(); break;
      case "done": done(); break;
      case "discard-mine": {
        const p = pageOf(S.edit.bundle, S.edit.path);
        if (D.STALE_THEIRS[p.path]) p.body = D.STALE_THEIRS[p.path].replace(/<\/?mark>/g, "");
        S.edit.dirty = false; S.edit.theirs = false;
        exitEdit(); toast("Your changes were discarded. This is their version.");
        break;
      }
      case "copy-mine": collectDraft(); copyText(toMarkdown(S.edit.html), "Copied your text as Markdown"); break;
      case "sign-in-tab": e.preventDefault(); toast("In the app this opens sign-in in a new tab. Come back and press Try again."); break;
      case "new-folder": S.newFolder = { value: "", err: "" }; renderActions(); $("#nf-name").focus(); break;
      case "cancel-folder": S.newFolder = null; renderActions(); break;
      case "apply-link": { const u = $("#link-url").value.trim(); $("#ed-body").focus(); if (u) { document.execCommand("createLink", false, u); markDirty(); } $("#link-panel").hidden = true; break; }
      case "close-link": $("#link-panel").hidden = true; break;
      case "copy": copyText(a.dataset.text, "Link copied"); break;
      case "toast": toast(a.dataset.msg); break;
      case "back": history.back(); break;
      case "sign-out": if (S.edit && S.edit.dirty) { e.preventDefault(); askLeave(() => go("#/signed-out")); } break;
      case "confirm-delete": {
        const p = pageOf(r.bundle, r.path);
        D.PAGES[r.bundle] = pagesOf(r.bundle).filter((x) => x !== p);
        D.CHANGES.unshift({ id: "d" + Date.now(), bundle: r.bundle, at: "2026-12-06T" + nextClock(), who: D.ME.name, via: "web app", trigger: "web", summary: "Deleted " + p.title, pages: [] });
        S.flash = { text: `Deleted “${esc(p.title)}”. You can undo it from <a href="${href(r.bundle, "history")}">History</a>.` };
        go(href(r.bundle)); break;
      }
      case "confirm-undo": {
        const c = D.CHANGES.find((x) => x.id === a.dataset.id); c.undone = true;
        D.CHANGES.unshift({ id: "u" + Date.now(), bundle: r.bundle, at: "2026-12-06T" + nextClock(), who: D.ME.name, via: "web app", trigger: "web", summary: "Undid “" + c.summary + "”", pages: c.pages.slice() });
        S.flash = { text: "Change undone. The undo is in the history too." };
        go(href(r.bundle, "history")); break;
      }
      case "confirm-remove-source": {
        D.RAW[r.bundle] = (D.RAW[r.bundle] || []).filter((x) => x.path !== r.path);
        D.CHANGES.unshift({ id: "r" + Date.now(), bundle: r.bundle, at: "2026-12-06T" + nextClock(), who: D.ME.name, via: "web app", trigger: "web", summary: "Removed source " + r.path.split("/").pop(), pages: [] });
        S.flash = { text: "Source removed. It's still in the history, and you can undo it." };
        go(href(r.bundle)); break;
      }
      case "mock-reset": clearRemembered(); toast("Remembered panel state cleared. Reloading…"); setTimeout(() => location.reload(), 600); break;
    }
  });
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "search-form") return;
    e.preventDefault();
    const fd = new FormData(e.target);
    go("#/search?q=" + encodeURIComponent(fd.get("q") || "") + (fd.get("b") ? "&b=" + fd.get("b") : ""));
  });
  document.addEventListener("input", (e) => { if (e.target.id === "ed-summary" && S.edit) S.edit.summary = e.target.value; });
  $("#scrim").addEventListener("click", () => setDrawer(false));

  // ── Tip popover (one for the page; native popover, so it's in the top layer and light-dismisses) ──
  const tip = $("#tip");
  let tipFor = null;
  function toggleTip(btn) {
    if (tip.matches(":popover-open")) { const same = tipFor === btn; tip.hidePopover(); if (same) return; }
    tipFor = btn;
    tip.textContent = btn.dataset.tip;
    tip.showPopover();
    btn.setAttribute("aria-expanded", "true");
    const r = btn.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const below = r.bottom + 6 + h <= innerHeight - 8;
    tip.style.setProperty("left", Math.round(x) + "px");
    tip.style.setProperty("top", Math.round(below ? r.bottom + 6 : r.top - 6 - h) + "px");
  }
  tip.addEventListener("toggle", (e) => {
    if (e.newState === "open") return;
    $$('[data-tip][aria-expanded="true"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
    tip.removeAttribute("style");
    tipFor = null;
  });
  // Esc closes the tip and nothing else, and focus stays on the button that opened it.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !tip.matches(":popover-open")) return;
    e.preventDefault(); e.stopPropagation();
    const b = tipFor; tip.hidePopover(); if (b && document.contains(b)) b.focus();
  }, true);
  addEventListener("scroll", () => { if (tip.matches(":popover-open")) tip.hidePopover(); }, true);

  // ── Account menu: Esc closes it and returns to its button; tabbing out closes it ──
  document.addEventListener("keydown", (e) => {
    const acc = e.key === "Escape" && $(".account[open]");
    if (!acc) return;
    e.preventDefault(); e.stopPropagation();
    acc.open = false; $("summary", acc).focus();
  }, true);
  document.addEventListener("focusout", (e) => {
    const acc = e.target.closest && e.target.closest(".account[open]");
    if (acc && e.relatedTarget && !acc.contains(e.relatedTarget)) acc.open = false;
  });

  // ── Members: changing a role does it (here: in the fake data) and says so ──
  document.addEventListener("change", (e) => {
    const sel = e.target.closest('select[id^="r-"]');
    if (!sel) return;
    const bid = S.route.bundle, m = (D.MEMBERS[bid] || []).find((x) => "r-" + x.email === sel.id);
    if (!m) return;
    m.role = sel.value;
    const msg = `${m.name} is now ${sel.value === "admin" ? "an" : "a"} ${ROLE[sel.value]} in ${bundle(bid).name}.`;
    announce(msg, "polite"); toast(msg);
  });

  const inField = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  document.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "s") { if (S.edit) { e.preventDefault(); save(); } return; }
    if (mod && e.code === "Backslash") { e.preventDefault(); if (e.shiftKey) setRight(!S.rightOpen, { focus: true }); else toggleLeft(); return; }
    if (e.key === "Escape") {
      if (closeDialog()) return;
      if (isPhone() && S.drawerOpen) return setDrawer(false);
      if (S.rightOpen && (isPhone() || isTablet())) return setRight(false);
      const lp = $("#link-panel"); if (lp && !lp.hidden) { lp.hidden = true; return; }
      if (S.newFolder) { S.newFolder = null; renderActions(); return; }
      if (S.edit) return done();
      if (S.rightOpen) return setRight(false);
      return;
    }
    // Focus trap in the phone drawer.
    if (e.key === "Tab" && isPhone() && S.drawerOpen) {
      const f = $$("#left button, #left input, #left a.btn, #left [role=treeitem][tabindex='0']").filter((x) => x.offsetParent !== null);
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (mod || e.altKey || inField(document.activeElement) || $("dialog[open]")) return;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest("#tree") && e.key.length === 1 && e.key !== "/" && e.key !== "?") return; // type-ahead
    if (e.key === "e" && S.route.name === "page" && !S.edit && canWrite(bundle(S.route.bundle))) { e.preventDefault(); startEdit(); }
    else if (e.key === "/") { e.preventDefault(); if (isPhone()) setDrawer(true); else if (S.leftCollapsed) { S.leftCollapsed = false; applyShell(); } setTimeout(() => $("#tree-filter").focus(), 40); }
    else if (e.key === "?") { e.preventDefault(); shortcuts(); }
  });
  window.addEventListener("beforeunload", (e) => { if (S.edit && S.edit.dirty) { e.preventDefault(); e.returnValue = ""; } });
  let wasPhone = isPhone();
  window.addEventListener("resize", () => { const p = isPhone(); if (p !== wasPhone) { wasPhone = p; S.drawerOpen = false; applyShell(); } else applyWidth(); });

  // ── Mock-only controls ─────────────────────────────────────────────────────
  function mockBar() {
    if (params.get("mock") === "off") return;
    const ana = "#/b/leadership/edit/memory/people/ana-ruiz.md";
    const d = document.createElement("details");
    d.className = "mockbar";
    d.innerHTML = `<summary>Mock controls</summary><div class="mockbar-body">
      <p><b>Not part of the design.</b> Fake data, nothing is saved anywhere.</p>
      <label>Next save will be:<select id="mock-next">
        <option value="ok">Saved</option><option value="stale">Refused: stale (Sam's AI saved first)</option>
        <option value="readonly">Refused: no access / read-only</option><option value="busy">Busy (someone else is saving)</option>
        <option value="signedout">Session ended</option></select></label>
      <div class="links"><b>Jump to a state</b>
        <a href="app.html?demo=editing${ana}">Editing</a><a href="app.html?demo=unsaved${ana}">Unsaved</a>
        <a href="app.html?demo=saved${ana}">Saved</a><a href="app.html?demo=stale${ana}">Stale refusal</a>
        <a href="app.html?demo=readonly${ana}">Read-only refusal</a><a href="app.html?demo=busy${ana}">Busy</a>
        <a href="app.html?demo=signedout${ana}">Session ended</a><a href="app.html?demo=badformat${ana}">Bad format (no title)</a>
        <a href="app.html?demo=leave${ana}">Unsaved, then leave</a>
        <a href="app.html#/b/my-notes">Empty bundle</a><a href="app.html#/b/sales/memory/playbook.md">Viewer-only bundle</a>
        <a href="app.html#/b/leadership/${D.LONG_PATH}">Long page with frontmatter</a><a href="app.html#/b/leadership/raw/2026-12-02-atlas-kickoff-call.md">raw/ source</a>
        <a href="phone.html">Phone frames (drawer open and closed)</a><a href="index.html">Review guide</a></div>
      <button type="button" data-action="mock-reset">Forget remembered panel state</button></div>`;
    document.body.appendChild(d);
    $("#mock-next").addEventListener("change", (e) => (S.nextResult = e.target.value));
  }

  function runDemo() {
    const d = params.get("demo");
    if (!d || S.route.name !== "page") return;
    if (!S.edit) startEdit();
    if (d === "editing") return;
    // Make an edit the way a person would: add a sentence to the Role section.
    const body = $("#ed-body");
    const target = $$("h2", body).find((h) => h.textContent === "Role");
    const para = target ? target.nextElementSibling : body.querySelector("p");
    para.insertAdjacentHTML("beforeend", " From January, Tom Becker reports to her.");
    markDirty();
    if (d === "unsaved") return;
    if (d === "leave") return askLeave(() => go("#/b/leadership/memory/pricing.md"));
    if (d === "badformat") { $("#ed-title").value = ""; return save({ instant: true }); }
    S.nextResult = d === "saved" ? "ok" : d;
    save({ instant: true });
  }

  // ── Start ──────────────────────────────────────────────────────────────────
  restore();
  if (isTablet()) { S.leftCollapsed = true; S.rightOpen = false; } // tablet: left starts collapsed
  if (isPhone()) S.rightOpen = false;
  if (params.get("left") === "collapsed") S.leftCollapsed = true;
  if (params.get("right") === "open") S.rightOpen = true;
  if (!location.hash) history.replaceState(null, "", "#/");
  lastHash = location.hash;
  render();
  // Bundles remembered as open but not on the current path load on demand, one level at a time.
  S.open.forEach((n) => { const bid = n.split(":")[0]; if (n.endsWith(":") && !S.loaded.has(bid) && bundle(bid)) loadBundle(bid); });
  mockBar();
  runDemo();
  if (params.get("drawer") === "open" && isPhone()) setDrawer(true);
})();
