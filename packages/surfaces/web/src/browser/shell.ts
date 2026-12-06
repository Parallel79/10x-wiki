/**
 * /assets/shell.js: the app shell in the browser (UI-SPEC 2.2, 2.6, 5, 6).
 * Stage 1: the theme, and the left panel: expanding and collapsing the
 * tree one level at a time, the title filter, the tree keys, resizing and
 * hiding the panel, and the phone drawer.
 *
 * Every page works without it: links are links, the panel search is a
 * form, and on a phone the ☰ link opens the panel with CSS alone. This
 * script only improves the page the server sent.
 *
 * Loaded in <head>, not deferred, so the theme, the panel's width and
 * whether it's hidden apply before the first paint. Everything that needs
 * the page waits for DOMContentLoaded.
 *
 * CSP (D40): no eval, no inline anything. Widths and the drawer's swipe go
 * through the CSSOM (style.setProperty), which style-src 'self' allows;
 * markup never gets a style attribute. HTML inserted into the tree comes
 * only from our own tree route, which escapes everything in it.
 *
 * Remembered (UI-SPEC 5), in localStorage under a key the server derives
 * from the person (meta wiki-user): the panel's width, whether it's hidden,
 * and which bundles and folders are open, as SHA-256 hashes of bundle id
 * and folder path, so a folder's name can't be read back from storage. The
 * signed-out page (meta wiki-clear) removes all of it. Fetched levels stay
 * in the page only.
 */
(() => {
  const root = document.documentElement;
  root.classList.remove("no-js");
  root.classList.add("js");

  // ── Storage that may be blocked ────────────────────────────────────────
  const store = {
    get(key: string): string | null {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key: string, value: string | null): void {
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      } catch {
        /* blocked: this page only */
      }
    },
    keys(): string[] {
      try {
        return Object.keys(localStorage);
      } catch {
        return [];
      }
    },
  };
  const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? "";

  // ── Theme: follows the device until someone picks Light or Dark ─────────
  // Kept per browser, not per person: it isn't content, so sign-out leaves it.
  const THEME = "10xwiki-theme";
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const themeChoice = () => {
    const v = store.get(THEME);
    return v === "light" || v === "dark" ? v : "system";
  };
  const themeNow = (c = themeChoice()) => (c === "system" ? (dark.matches ? "dark" : "light") : c);
  function syncTheme(): void {
    const c = themeChoice();
    for (const b of document.querySelectorAll<HTMLElement>("[data-theme-set]")) {
      const on = b.dataset.themeSet === c;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    const label = themeNow() === "dark" ? "Switch to light mode" : "Switch to dark mode";
    for (const b of document.querySelectorAll("[data-theme-toggle]")) {
      b.setAttribute("aria-label", label);
      b.setAttribute("title", label);
    }
  }
  function applyTheme(): void {
    root.dataset.theme = themeNow();
    root.dataset.themeChoice = themeChoice();
    syncTheme();
  }
  function setTheme(c: string): void {
    store.set(THEME, c === "light" || c === "dark" ? c : null);
    applyTheme();
  }
  dark.addEventListener("change", applyTheme);
  addEventListener("storage", (e) => {
    if (e.key === THEME || e.key === null) applyTheme();
  });
  applyTheme();

  // ── Remembered panel state ──────────────────────────────────────────────
  const PREFIX = "10xwiki:";
  if (meta("wiki-clear")) for (const k of store.keys()) if (k.startsWith(PREFIX)) store.set(k, null);
  const user = meta("wiki-user");
  const KEY = /^[0-9a-f]{8,64}$/.test(user) ? `${PREFIX}${user}:panel` : null;
  interface Saved {
    w?: number;
    hidden?: boolean;
    open?: string[];
  }
  let saved: Saved = {};
  if (KEY) {
    try {
      const j = JSON.parse(store.get(KEY) ?? "{}") as unknown;
      if (j && typeof j === "object") saved = j as Saved;
    } catch {
      saved = {};
    }
  }
  const open = new Set((Array.isArray(saved.open) ? saved.open : []).filter((h): h is string => typeof h === "string" && /^[0-9a-f]{16}$/.test(h)));
  const persist = () => {
    if (KEY) store.set(KEY, JSON.stringify({ ...(saved.w ? { w: saved.w } : {}), ...(saved.hidden !== undefined ? { hidden: saved.hidden } : {}), open: [...open].slice(-500) }));
  };

  // ── Widths and breakpoints (UI-SPEC 2.6: phone < 768, tablet < 1024) ────
  const isPhone = () => matchMedia("(max-width: 767px)").matches;
  const isTablet = () => matchMedia("(min-width: 768px) and (max-width: 1023px)").matches;
  const MIN = 200;
  const DEFAULT = 280;
  // The panel never leaves the page less than 360 px; the remembered width comes back when there's room.
  const maxWidth = () => Math.max(MIN, Math.min(480, innerWidth - 360));
  const width = () => Math.max(MIN, Math.min(maxWidth(), typeof saved.w === "number" ? saved.w : DEFAULT));
  function applyWidth(): void {
    const w = width();
    root.style.setProperty("--left-w", `${w}px`); // CSSOM, not a style attribute (UI-SPEC 4)
    const rz = document.getElementById("resize");
    if (rz) {
      rz.setAttribute("aria-valuenow", String(w));
      rz.setAttribute("aria-valuemax", String(maxWidth()));
      rz.setAttribute("aria-valuetext", `${w} pixels wide`);
    }
  }
  // A desktop shows the panel unless the person hid it there (remembered). A tablet starts
  // with it hidden on every page (UI-SPEC 2.6); showing it there lasts for that page only.
  let hidden = false;
  function applyHidden(): void {
    hidden = isPhone() ? false : isTablet() ? true : saved.hidden === true;
    root.classList.toggle("left-hidden", hidden);
  }
  applyWidth();
  applyHidden();

  document.addEventListener("DOMContentLoaded", start);

  function start(): void {
    syncTheme();
    wireTheme();
    wireAccount();
    const left = document.getElementById("left");
    const tree = document.getElementById("tree");
    if (!left) return;
    const btnLeft = document.getElementById("btn-left");
    const top = document.querySelector<HTMLElement>(".top");
    const content = document.getElementById("content");
    const filterInput = document.getElementById("tree-filter") as HTMLInputElement | null;
    const note = document.getElementById("filter-note");
    const live = document.getElementById("live-polite");
    const announce = (text: string) => {
      if (!live) return;
      live.textContent = "";
      setTimeout(() => (live.textContent = text), 30);
    };
    const $$ = <T extends Element = HTMLElement>(sel: string, scope: ParentNode = document) => Array.from(scope.querySelectorAll<T>(sel)) as T[];
    const items = () => (tree ? $$("[role=treeitem]", tree) : []);
    const shown = () => items().filter((n) => n.getClientRects().length > 0);
    const own = (li: Element, sel: string) => li.querySelector<HTMLElement>(`:scope > ${sel}`);
    const nameOf = (li: Element) => (own(li, ".row")?.querySelector(".name")?.textContent ?? "").trim();

    // ── Roving focus: one tab stop in the tree (WAI-ARIA tree pattern) ────
    function prepare(scope: ParentNode): void {
      for (const li of $$("[role=treeitem]", scope)) {
        li.tabIndex = -1;
        const row = own(li, "a.row");
        if (row) row.tabIndex = -1;
      }
    }
    function focusable(li: HTMLElement | null | undefined): void {
      if (!li) return;
      for (const n of items()) if (n !== li) n.tabIndex = -1;
      li.tabIndex = 0;
    }
    function focus(li: HTMLElement | null | undefined): void {
      if (!li) return;
      focusable(li);
      li.focus();
    }
    function select(li: HTMLElement): void {
      for (const n of $$('[role=treeitem][aria-selected="true"]', tree ?? document)) n.removeAttribute("aria-selected");
      li.setAttribute("aria-selected", "true");
    }
    if (tree) {
      prepare(tree);
      const current = tree.querySelector<HTMLElement>("[aria-current=page]")?.closest<HTMLElement>("[role=treeitem]");
      if (current) select(current);
      focusable(current ?? items()[0]);
    }

    // ── Which nodes are open, remembered as hashes ────────────────────────
    const hashes = new Map<string, Promise<string | null>>();
    function hashOf(li: HTMLElement): Promise<string | null> {
      const id = `${li.dataset.bundle ?? ""}\n${li.dataset.folder ?? ""}`;
      let h = hashes.get(id);
      if (!h) {
        h = crypto?.subtle
          ? crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)).then(
              (d) => [...new Uint8Array(d).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join(""),
              () => null,
            )
          : Promise.resolve(null);
        hashes.set(id, h);
      }
      return h;
    }
    async function remember(li: HTMLElement, isOpen: boolean): Promise<void> {
      const h = await hashOf(li);
      if (!h) return;
      if (isOpen) {
        open.delete(h);
        open.add(h); // newest last; the oldest go first past 500
      } else open.delete(h);
      persist();
    }
    /** Opens the remembered nodes in `scope` that aren't open yet; each fetches its level. */
    async function reopen(scope: ParentNode): Promise<void> {
      if (!open.size) return;
      for (const li of $$('[role=treeitem][aria-expanded="false"]', scope)) {
        const h = await hashOf(li);
        if (h && open.has(h)) void expand(li, false);
      }
    }

    // ── One level at a time (GET /b/<bundle>/tree?folder=…) ───────────────
    class SignedOut extends Error {}
    async function fetchLevel(bundle: string, folder: string, after: number): Promise<string> {
      const url = `/b/${encodeURIComponent(bundle)}/tree?folder=${encodeURIComponent(folder)}${after ? `&after=${after}` : ""}`;
      const res = await fetch(url, { credentials: "same-origin", redirect: "manual", headers: { accept: "text/html" } });
      if (res.type === "opaqueredirect" || res.status === 0 || res.status === 401) throw new SignedOut();
      if (!res.ok) throw new Error(String(res.status));
      return res.text();
    }
    const indentFor = (li: HTMLElement) => `l${Math.min(Math.max(Number(li.getAttribute("aria-level") ?? "1"), 1), 6)}`;
    function failed(group: HTMLElement, li: HTMLElement, error: unknown): void {
      const why = error instanceof SignedOut ? "You've been signed out. Reload the page to sign in again." : "This didn't load.";
      group.replaceChildren();
      const row = document.createElement("li");
      row.className = `empty-level ${indentFor(li)}`;
      row.setAttribute("role", "none");
      row.append(why, " ");
      if (!(error instanceof SignedOut)) {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "linkish";
        retry.dataset.action = "retry";
        retry.textContent = "Try again";
        row.append(retry);
      }
      group.append(row);
    }
    async function load(li: HTMLElement): Promise<void> {
      let group = own(li, "[role=group]");
      if (!group) {
        group = document.createElement("ul");
        group.setAttribute("role", "group");
        li.append(group);
      }
      const loading = document.createElement("li");
      loading.className = `loading ${indentFor(li)}`;
      loading.setAttribute("role", "none");
      loading.textContent = "Loading…";
      group.replaceChildren(loading);
      li.setAttribute("aria-busy", "true");
      try {
        group.innerHTML = await fetchLevel(li.dataset.bundle ?? "", li.dataset.folder ?? "", 0); // our own escaped markup
        group.dataset.loaded = "1";
        prepare(group);
        if (li.dataset.kind === "bundle") announce(`${nameOf(li)} loaded.`);
        if (filterInput?.value.trim()) filter(filterInput.value);
        void reopen(group);
      } catch (error) {
        failed(group, li, error);
      } finally {
        li.removeAttribute("aria-busy");
      }
    }
    async function expand(li: HTMLElement, keep = true): Promise<void> {
      li.setAttribute("aria-expanded", "true");
      if (keep) void remember(li, true);
      const group = own(li, "[role=group]");
      if (!group || (!group.dataset.loaded && !group.querySelector("[role=treeitem]"))) await load(li);
    }
    function collapse(li: HTMLElement): void {
      li.setAttribute("aria-expanded", "false");
      void remember(li, false);
    }
    const toggle = (li: HTMLElement) => (li.getAttribute("aria-expanded") === "true" ? collapse(li) : void expand(li));
    async function more(btn: HTMLElement): Promise<void> {
      const row = btn.closest("li");
      if (!row) return;
      btn.setAttribute("disabled", "");
      btn.textContent = "Loading…";
      try {
        row.insertAdjacentHTML("beforebegin", await fetchLevel(btn.dataset.bundle ?? "", btn.dataset.folder ?? "", Number(btn.dataset.after ?? "0")));
        const parent = row.parentElement;
        row.remove();
        if (parent) {
          prepare(parent);
          void reopen(parent);
        }
      } catch (error) {
        btn.removeAttribute("disabled");
        btn.textContent = error instanceof SignedOut ? "Signed out: reload the page" : "Didn't load. Try again";
      }
    }

    // The server opened the way to the current page: keep those open too, then open what was remembered.
    if (tree) {
      for (const li of $$('[role=treeitem][aria-expanded="true"]', tree)) {
        own(li, "[role=group]")?.setAttribute("data-loaded", "1");
        void remember(li, true);
      }
      void reopen(tree);
    }

    // ── Clicks in the panel ───────────────────────────────────────────────
    left.addEventListener("click", (e) => {
      if (!(e.target instanceof Element)) return;
      const t = e.target;
      const action = t.closest<HTMLElement>("[data-action]");
      if (action?.dataset.action === "more") return void more(action);
      if (action?.dataset.action === "retry") {
        const li = action.closest<HTMLElement>("[role=treeitem]");
        if (li) void load(li);
        return;
      }
      if (action?.dataset.action === "toggle-left") return toggleLeft();
      if (action?.dataset.action === "close-drawer") {
        e.preventDefault();
        return setDrawer(false);
      }
      const li = t.closest<HTMLElement>("[role=treeitem]");
      if (!li) return;
      focusable(li);
      if (li.dataset.kind === "folder") {
        select(li);
        return toggle(li);
      }
      if (li.dataset.kind === "bundle" && t.closest(".twisty")) {
        e.preventDefault();
        select(li);
        return toggle(li);
      }
      if (li.dataset.kind === "bundle") void remember(li, true); // opening a bundle's page opens it in the tree
    });
    left.addEventListener("focusin", (e) => {
      const li = e.target instanceof Element ? e.target.closest<HTMLElement>("[role=treeitem]") : null;
      if (li && li === e.target) focusable(li);
    });

    // ── Tree keys (WAI-ARIA tree pattern) ─────────────────────────────────
    tree?.addEventListener("keydown", (e) => {
      const li = e.target instanceof Element ? e.target.closest<HTMLElement>("[role=treeitem]") : null;
      if (!li || li !== e.target || e.altKey || e.metaKey || e.ctrlKey) return;
      const list = shown();
      const i = list.indexOf(li);
      const expanded = li.getAttribute("aria-expanded");
      const to = (n: HTMLElement | undefined | null) => {
        if (!n) return;
        e.preventDefault();
        focus(n);
      };
      switch (e.key) {
        case "ArrowDown":
          return to(list[i + 1]);
        case "ArrowUp":
          return to(list[i - 1]);
        case "Home":
          return to(list[0]);
        case "End":
          return to(list[list.length - 1]);
        case "ArrowRight":
          e.preventDefault();
          if (expanded === "false") return void expand(li);
          if (expanded === "true") return to(own(li, "[role=group]")?.querySelector<HTMLElement>(":scope > [role=treeitem]"));
          return;
        case "ArrowLeft":
          e.preventDefault();
          if (expanded === "true") return collapse(li);
          return to(li.parentElement?.closest<HTMLElement>("[role=treeitem]"));
        case "Enter":
        case " ": {
          e.preventDefault();
          if (li.dataset.kind === "folder") {
            select(li);
            return toggle(li);
          }
          own(li, "a")?.click();
          return;
        }
        case "*": {
          e.preventDefault();
          for (const n of $$('[role=treeitem][aria-expanded="false"]', li.parentElement ?? li)) if (n.parentElement === li.parentElement) void expand(n);
          return;
        }
      }
      if (e.key.length === 1 && /\S/.test(e.key) && e.key !== "/") {
        // Type-ahead: the next shown item whose name starts with the key.
        const ch = e.key.toLowerCase();
        const order = list.slice(i + 1).concat(list.slice(0, i + 1));
        const hit = order.find((n) => nameOf(n).toLowerCase().startsWith(ch));
        if (hit) {
          e.stopPropagation();
          to(hit);
        }
      }
    });

    // ── The panel's search: typing filters the loaded tree by title ───────
    // Enter sends the form: the full search, scoped to the current bundle.
    const names = new WeakMap<HTMLElement, string>();
    let noteTimer: ReturnType<typeof setTimeout> | undefined;
    function unmark(): void {
      if (!tree) return;
      tree.classList.remove("filtering");
      for (const n of $$(".f-show", tree)) n.classList.remove("f-show");
      for (const name of $$(".name", tree)) {
        const was = names.get(name);
        if (was !== undefined) {
          name.textContent = was;
          names.delete(name);
        }
      }
    }
    function filter(text: string): void {
      if (!tree || !note) return;
      unmark();
      const f = text.trim().toLowerCase();
      if (!f) {
        note.hidden = true;
        return;
      }
      tree.classList.add("filtering");
      let count = 0;
      for (const li of $$('[role=treeitem][data-kind="page"]', tree)) {
        const name = own(li, ".row")?.querySelector<HTMLElement>(".name");
        const title = name?.textContent ?? "";
        const at = title.toLowerCase().indexOf(f);
        if (!name || at < 0) continue;
        count++;
        names.set(name, title);
        const mark = document.createElement("mark");
        mark.textContent = title.slice(at, at + f.length);
        name.replaceChildren(title.slice(0, at), mark, title.slice(at + f.length));
        for (let n: HTMLElement | null = li; n; n = n.parentElement?.closest<HTMLElement>("[role=treeitem]") ?? null) n.classList.add("f-show");
      }
      // Bundles not opened yet stay listed: Enter searches them on the server.
      for (const b of $$('[role=treeitem][data-kind="bundle"]', tree)) if (!own(b, "[role=group]")) b.classList.add("f-show");
      const scoped = !!document.querySelector('#tree-search input[name="b"]');
      note.hidden = false;
      note.textContent = `${count} ${count === 1 ? "page" : "pages"} in the folders you've opened. Press Enter to search ${scoped ? "this bundle" : "everything"}.`;
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => announce(note.textContent ?? ""), 500); // once typing pauses, not on every key
    }
    filterInput?.addEventListener("input", () => filter(filterInput.value));
    filterInput?.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (filterInput.value) {
        filterInput.value = "";
        filter("");
        announce("Search cleared.");
      } else if (drawerOpen) setDrawer(false);
      else (tree?.querySelector<HTMLElement>('[role=treeitem][tabindex="0"]') ?? filterInput).focus();
    });
    document.getElementById("tree-search")?.addEventListener("submit", (e) => {
      if (!filterInput?.value.trim()) e.preventDefault();
    });

    // ── Resizing: drag, double-click to reset, arrow keys on the edge ─────
    const rz = document.getElementById("resize");
    const setWidth = (w: number) => {
      saved.w = Math.max(MIN, Math.min(maxWidth(), Math.round(w)));
      applyWidth();
    };
    rz?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      rz.setPointerCapture(e.pointerId);
      rz.classList.add("dragging");
      const x0 = left.getBoundingClientRect().left;
      const move = (ev: PointerEvent) => setWidth(ev.clientX - x0);
      const up = () => {
        rz.classList.remove("dragging");
        rz.removeEventListener("pointermove", move);
        rz.removeEventListener("pointerup", up);
        rz.removeEventListener("pointercancel", up);
        persist();
      };
      rz.addEventListener("pointermove", move);
      rz.addEventListener("pointerup", up);
      rz.addEventListener("pointercancel", up);
    });
    rz?.addEventListener("dblclick", () => {
      setWidth(DEFAULT);
      persist();
    });
    rz?.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 32 : 8;
      const w = width();
      const next = e.key === "Home" ? MIN : e.key === "End" ? maxWidth() : e.key === "ArrowRight" ? w + step : e.key === "ArrowLeft" ? w - step : null;
      if (next === null) return;
      e.preventDefault();
      setWidth(next);
      persist();
    });

    // ── Hiding the panel (desktop, tablet) and the drawer (phone) ─────────
    let drawerOpen = false;
    function syncButtons(): void {
      btnLeft?.setAttribute("aria-expanded", String(isPhone() ? drawerOpen : !hidden));
      if (btnLeft) btnLeft.setAttribute("role", "button");
      // While the drawer is open everything behind it is inert, header included (UI-SPEC 2.6).
      if (top) top.inert = drawerOpen;
      if (content) content.inert = drawerOpen;
    }
    function setDrawer(isOpen: boolean, moveFocus = true): void {
      drawerOpen = isOpen && isPhone();
      root.classList.toggle("drawer-open", drawerOpen);
      syncButtons();
      if (!moveFocus) return;
      if (drawerOpen) setTimeout(() => (tree?.querySelector<HTMLElement>('[role=treeitem][tabindex="0"]') ?? filterInput)?.focus(), 30);
      else btnLeft?.focus();
    }
    function toggleLeft(): void {
      if (isPhone()) return setDrawer(!drawerOpen);
      const wasInside = left!.contains(document.activeElement);
      hidden = !hidden;
      root.classList.toggle("left-hidden", hidden);
      if (!isTablet()) {
        saved.hidden = hidden;
        persist();
      }
      syncButtons();
      if (hidden && wasInside) btnLeft?.focus();
    }
    btnLeft?.addEventListener("click", (e) => {
      e.preventDefault();
      toggleLeft();
    });
    btnLeft?.addEventListener("keydown", (e) => {
      if (e.key !== " ") return; // it's a button now: Space presses it too
      e.preventDefault();
      toggleLeft();
    });
    document.getElementById("scrim")?.addEventListener("click", (e) => {
      e.preventDefault();
      setDrawer(false);
    });
    syncButtons();

    // The drawer follows a leftward swipe, then closes past 60 px or springs back.
    let sx: number | null = null;
    let sy = 0;
    let dx = 0;
    let sideways: boolean | null = null;
    left.addEventListener(
      "touchstart",
      (e) => {
        const t = e.touches[0];
        if (!drawerOpen || !t) return;
        sx = t.clientX;
        sy = t.clientY;
        dx = 0;
        sideways = null;
      },
      { passive: true },
    );
    left.addEventListener(
      "touchmove",
      (e) => {
        const t = e.touches[0];
        if (sx === null || !t) return;
        if (sideways === null && (Math.abs(t.clientX - sx) > 6 || Math.abs(t.clientY - sy) > 6)) sideways = Math.abs(t.clientX - sx) > Math.abs(t.clientY - sy);
        if (!sideways) return;
        dx = Math.min(0, t.clientX - sx);
        left.classList.add("swiping");
        left.style.setProperty("transform", `translateX(${dx}px)`);
      },
      { passive: true },
    );
    const endSwipe = () => {
      if (sx === null) return;
      left.classList.remove("swiping");
      left.style.removeProperty("transform");
      if (sideways && dx < -60) setDrawer(false);
      sx = null;
    };
    left.addEventListener("touchend", endSwipe);
    left.addEventListener("touchcancel", endSwipe);

    // ── Keys anywhere (UI-SPEC 6): / searches the panel, Mod-\ hides it, Esc closes the drawer ──
    const inField = (el: Element | null) => !!el && ((el as HTMLElement).isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    document.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.shiftKey && !e.altKey && e.code === "Backslash") {
        e.preventDefault();
        return toggleLeft();
      }
      if (e.key === "Escape" && drawerOpen) {
        e.preventDefault();
        return setDrawer(false);
      }
      if (mod || e.altKey || inField(document.activeElement) || document.querySelector("dialog[open]")) return;
      if (e.key === "/" && filterInput) {
        e.preventDefault();
        if (isPhone()) setDrawer(true, false);
        else if (hidden) {
          root.classList.remove("left-hidden");
          hidden = false;
          syncButtons();
        }
        setTimeout(() => filterInput.focus(), 40);
      }
    });

    let wasPhone = isPhone();
    addEventListener("resize", () => {
      const phone = isPhone();
      if (phone !== wasPhone) {
        wasPhone = phone;
        setDrawer(false, false);
        applyHidden();
        syncButtons();
      }
      applyWidth();
    });
    // Back to a page from the browser's cache: the drawer starts closed.
    addEventListener("pageshow", (e) => {
      if (e.persisted) setDrawer(false, false);
    });
  }

  // ── Theme controls: the header switch, and System / Light / Dark ───────
  function wireTheme(): void {
    document.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-theme-set],[data-theme-toggle]") : null;
      if (!t) return;
      if (t.hasAttribute("data-theme-toggle")) setTheme(themeNow() === "dark" ? "light" : "dark");
      else setTheme(t.dataset.themeSet ?? "system");
    });
    // A radio group: one tab stop, arrow keys move the choice.
    document.addEventListener("keydown", (e) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-theme-set]") : null;
      const group = t?.closest("[role=radiogroup]");
      if (!t || !group) return;
      const opts = Array.from(group.querySelectorAll<HTMLElement>("[data-theme-set]"));
      const i = opts.indexOf(t);
      const n = opts.length;
      const j = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % n : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
      const to = opts[j];
      if (!to) return;
      e.preventDefault();
      setTheme(to.dataset.themeSet ?? "system");
      to.focus();
    });
  }

  // ── Account menu: Esc closes it and returns to its button; so does leaving it ──
  function wireAccount(): void {
    document.addEventListener(
      "keydown",
      (e) => {
        const acc = e.key === "Escape" ? document.querySelector<HTMLDetailsElement>(".account[open]") : null;
        if (!acc) return;
        e.preventDefault();
        e.stopPropagation();
        acc.open = false;
        acc.querySelector("summary")?.focus();
      },
      true,
    );
    document.addEventListener("focusout", (e) => {
      const acc = e.target instanceof Element ? e.target.closest<HTMLDetailsElement>(".account[open]") : null;
      if (acc && e.relatedTarget instanceof Node && !acc.contains(e.relatedTarget)) acc.open = false;
    });
    document.addEventListener("click", (e) => {
      const acc = document.querySelector<HTMLDetailsElement>(".account[open]");
      if (acc && !acc.contains(e.target as Node)) acc.open = false;
    });
  }
})();
