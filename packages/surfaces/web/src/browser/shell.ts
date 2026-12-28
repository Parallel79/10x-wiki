/**
 * /assets/shell.js: the app shell in the browser (UI-SPEC 2.2, 2.5, 2.6, 5, 6).
 * The theme; the left panel: expanding and collapsing the tree one level at
 * a time, the title filter, the tree keys, resizing and hiding the panel,
 * and the phone drawer; the right panel ("Page and bundle"), the shortcuts
 * list and Copy link.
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
 * from the person (meta wiki-user): the panel's width, whether each panel
 * is hidden (on a desktop),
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
    /** The right panel is open (desktop). */
    right?: boolean;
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
    if (KEY) store.set(KEY, JSON.stringify({ ...(saved.w ? { w: saved.w } : {}), ...(saved.hidden !== undefined ? { hidden: saved.hidden } : {}), ...(saved.right ? { right: true } : {}), open: [...open].slice(-500) }));
  };

  // ── Widths and breakpoints (UI-SPEC 2.6: phone < 768, tablet < 1024) ────
  const isPhone = () => matchMedia("(max-width: 767px)").matches;
  const isTablet = () => matchMedia("(min-width: 768px) and (max-width: 1023px)").matches;
  const MIN = 200;
  const DEFAULT = 280;
  const RIGHT_W = 340;
  // The panel never leaves the page less than 360 px (beside an open right panel too);
  // the remembered width comes back when there's room.
  const maxWidth = () => Math.max(MIN, Math.min(480, innerWidth - 360 - (rightOpen && innerWidth >= 1024 ? RIGHT_W : 0)));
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
  // The right panel starts closed, except on a desktop where the person left it open (UI-SPEC 2.5).
  let rightOpen = false;
  function applyRight(): void {
    rightOpen = !isPhone() && !isTablet() && saved.right === true;
    root.classList.toggle("right-open", rightOpen);
  }
  applyRight();
  applyWidth();
  applyHidden();

  // Shared by both panels: the phone drawer and sheet make everything behind them inert.
  let drawerOpen = false;
  /** What Esc closes, in order; each returns true if it closed something (UI-SPEC 6). */
  const onEscape: (() => boolean)[] = [];
  function syncInert(): void {
    const sheet = rightOpen && isPhone();
    const set = (el: Element | null, on: boolean) => {
      if (el instanceof HTMLElement) el.inert = on;
    };
    set(document.querySelector(".top"), drawerOpen || sheet);
    set(document.getElementById("content"), drawerOpen || sheet);
    set(document.getElementById("right"), drawerOpen);
    set(document.getElementById("left"), sheet);
  }

  document.addEventListener("DOMContentLoaded", start);

  function start(): void {
    syncTheme();
    wireTheme();
    wireAccount();
    wireRight();
    wireEdit();
    wireTips();
    wireKeys();
    // On a phone the properties start folded (UI-SPEC 2.6).
    const props = document.getElementById("props");
    if (props instanceof HTMLDetailsElement && isPhone()) props.open = false;
    const left = document.getElementById("left");
    const tree = document.getElementById("tree");
    if (!left) return;
    const btnLeft = document.getElementById("btn-left");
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

    wirePanelActions(tree, {
      // After New folder: the level it went into, loaded again from the server, and the new folder chosen.
      async reload(li: HTMLElement): Promise<void> {
        li.setAttribute("aria-expanded", "true");
        void remember(li, true);
        await load(li);
      },
      pick(li: HTMLElement): void {
        select(li);
        focus(li);
        li.scrollIntoView({ block: "nearest" });
      },
    });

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
      note.textContent = `${count} ${count === 1 ? "page" : "pages"} in the folders you've opened. Press Enter to search ${scoped ? `this ${document.documentElement.dataset.one || "memory bank"}` : "everything"}.`;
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
    function syncButtons(): void {
      btnLeft?.setAttribute("aria-expanded", String(isPhone() ? drawerOpen : !hidden));
      if (btnLeft) btnLeft.setAttribute("role", "button");
      // While the drawer is open everything behind it is inert, header included (UI-SPEC 2.6).
      syncInert();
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
    onEscape.unshift(() => (drawerOpen ? (setDrawer(false), true) : false));
    document.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.shiftKey && !e.altKey && e.code === "Backslash") {
        e.preventDefault();
        return toggleLeft();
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
    });
    // Back to a page from the browser's cache: the drawer starts closed.
    addEventListener("pageshow", (e) => {
      if (e.persisted) setDrawer(false, false);
    });
  }

  const inField = (el: Element | null) => !!el && ((el as HTMLElement).isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  // ── The right panel: "Page and bundle" (UI-SPEC 2.5) ───────────────────
  // A column on a desktop (remembered), an overlay on a tablet, a full-screen sheet on a phone.
  function wireRight(): void {
    const right = document.getElementById("right");
    const toggles = Array.from(document.querySelectorAll<HTMLElement>("#btn-right, #btn-right-phone"));
    let opener: HTMLElement | null = null;
    const overlay = () => isPhone() || isTablet();
    function sync(): void {
      for (const b of toggles) {
        b.setAttribute("role", "button");
        b.setAttribute("aria-expanded", String(rightOpen));
      }
      syncInert();
    }
    function setRight(isOpen: boolean, focusInside = false): void {
      if (!right) return;
      const wasInside = right.contains(document.activeElement);
      if (isOpen && !rightOpen && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) opener = document.activeElement;
      rightOpen = isOpen;
      root.classList.toggle("right-open", isOpen);
      if (!overlay()) {
        saved.right = isOpen;
        persist();
      }
      applyWidth();
      sync();
      if (isOpen) {
        // An overlay always takes focus; the desktop column takes it when opened from the keyboard.
        if (focusInside || overlay()) setTimeout(() => right.querySelector<HTMLElement>(".right-head a, .right-head button")?.focus(), 30);
      } else if (wasInside || focusInside || isPhone()) {
        const back = opener && opener.isConnected && opener.getClientRects().length ? opener : toggles.find((t) => t.getClientRects().length);
        back?.focus();
        opener = null;
      }
    }
    toggleRight = (focusInside) => setRight(!rightOpen, focusInside);
    openRight = () => {
      if (!rightOpen) setRight(true);
    };
    if (!right) return;
    document.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>('#btn-right, #btn-right-phone, [data-action="toggle-right"], [data-action="close-right"]') : null;
      if (!t) return;
      e.preventDefault();
      if (t.dataset.action === "close-right") return setRight(false, true);
      setRight(!rightOpen, e.detail === 0); // from the keyboard (no pointer): focus goes into the panel
    });
    for (const b of toggles)
      b.addEventListener("keydown", (e) => {
        if (e.key !== " ") return; // a button now: Space presses it too
        e.preventDefault();
        setRight(!rightOpen, true);
      });
    onEscape.push(() => (rightOpen && overlay() ? (setRight(false, true), true) : false));
    onEscapeLast = () => (rightOpen ? (setRight(false, true), true) : false);
    // A shared #right link opens it.
    if (location.hash === "#right") {
      history.replaceState(history.state, "", location.pathname + location.search);
      setRight(true);
    }
    sync();
    let wasMode = overlay();
    addEventListener("resize", () => {
      if (overlay() !== wasMode) {
        wasMode = overlay();
        applyRight();
        sync();
      }
      applyWidth();
    });
    addEventListener("pageshow", (e) => {
      if (e.persisted && overlay() && rightOpen) setRight(false);
    });
  }
  let toggleRight: (focusInside: boolean) => void = () => {};
  let openRight: () => void = () => {};
  let onEscapeLast: () => boolean = () => false;

  // ── Small DOM helpers (no HTML strings: text goes in as text) ──────────
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function button(label: string, cls: string, onClick: () => void): HTMLButtonElement {
    const b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }
  function announce(text: string, how: "polite" | "assertive" = "polite"): void {
    const live = document.getElementById(how === "polite" ? "live-polite" : "live-assertive");
    if (!live) return;
    live.textContent = "";
    setTimeout(() => (live.textContent = text), 30);
  }

  /**
   * A question in the page, never a browser dialog (UI-SPEC 2.3): a native
   * <dialog> opened with showModal(), so the page behind is inert and Esc
   * closes it. The last button is the safe one and has the focus.
   */
  function ask(title: string, text: string, actions: { label: string; cls: string; run: () => void }[]): void {
    const before = document.activeElement;
    const dlg = el("dialog", "dialog");
    dlg.setAttribute("aria-labelledby", "ask-h");
    dlg.setAttribute("aria-describedby", "ask-d");
    const box = el("div", "dialog-in");
    const h = el("h2", "", title);
    h.id = "ask-h";
    const p = el("p", "", text);
    p.id = "ask-d";
    const row = el("div", "actions");
    for (const a of actions)
      row.append(
        button(a.label, `btn ${a.cls}`, () => {
          dlg.close();
          a.run();
        }),
      );
    box.append(h, p, row);
    dlg.append(box);
    dlg.addEventListener("close", () => {
      dlg.remove();
      if (before instanceof HTMLElement && before.isConnected && !leaving) before.focus();
    });
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });
    document.body.append(dlg);
    dlg.showModal();
    row.lastElementChild instanceof HTMLElement && row.lastElementChild.focus();
  }
  let leaving = false;

  // ── Edit in place and the save bar (UI-SPEC 2.3, 2.4) ──────────────────
  // Saves are explicit (Mod-S or Save): every save is a change in the history.
  // The text lives only in this tab: nothing is copied to storage.
  let editKey: () => boolean = () => false;
  let saveKey: () => boolean = () => false;
  function wireEdit(): void {
    const found = document.getElementById("edit-form");
    const main = document.getElementById("page");
    if (!(found instanceof HTMLFormElement) || !main) return;
    const form: HTMLFormElement = found;
    const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const title = input("title");
    const desc = input("description");
    const summary = input("summary");
    const base = input("base");
    const csrf = input("csrf");
    const bodyJson = input("body_json");
    const stateEl = document.getElementById("save-state");
    const btns = document.getElementById("save-btns");
    const bar = document.getElementById("savebar");
    const errTitle = document.getElementById("err-title");
    const saveBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const doneBtn = form.querySelector<HTMLElement>('[data-action="done"]');
    if (!title || !desc || !base || !stateEl || !btns || !bar || !saveBtn || !doneBtn) return;
    const pageUrl = main.dataset.page ?? location.pathname;
    const editUrl = new URL(form.action, location.href).pathname;
    const bundleName = main.dataset.bundleName ?? "this bundle";
    const docTitle = document.title.replace(/^Edit /, "");
    const currentRow = () => document.querySelector<HTMLElement>("#tree .row[aria-current=page]");
    let editing = main.classList.contains("editing");
    let fields = { title: title.value, desc: desc.value };
    let docDirty = false;
    let savedOnce = false;
    let busy = false;
    let locked = false; // a refusal made it read-only: the text stays to copy
    const dirty = () => docDirty || title.value !== fields.title || desc.value !== fields.desc;
    const ready = () => form.dataset.editorReady === "1";

    type State = "idle" | "unsaved" | "saving" | "saved" | "nochange" | "stale" | "readonly" | "badformat" | "busy" | "unavailable" | "deleted" | "signedout" | "failed" | "offline";
    let state: State = "idle";
    let info: { at?: string; by?: string; trigger?: string; message?: string } = {};
    // In UTC, like every other time in the app.
    const clock = (iso?: string) => {
      const d = iso ? new Date(iso) : new Date();
      const t = Number.isNaN(d.getTime()) ? new Date() : d;
      return `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")} UTC`;
    };
    const who = (by = "someone", trigger = "ai") => {
      const name = by.split("@")[0] || "someone";
      const cap = name.charAt(0).toUpperCase() + name.slice(1);
      return trigger === "ai" ? `${cap}'s AI` : trigger === "scheduled" ? `${cap}'s scheduled task` : trigger === "obsidian" ? `${cap}'s Obsidian` : cap;
    };

    function render(next: State): void {
      state = next;
      const refused = !["idle", "unsaved", "saving", "saved", "nochange"].includes(next);
      bar!.classList.toggle("refused", refused);
      const msg = el("span", "msg");
      const line = (big: string, small?: string) => {
        msg.append(el("span", "", big));
        if (small) msg.append(el("small", "", small));
      };
      const kept = "Your text is kept.";
      const actions: HTMLElement[] = [];
      const tryAgain = () => button("Try again", "btn", () => void retry());
      const copyMine = () => button("Copy my text", "btn ghost", () => void copyMyText());
      stateEl!.className = "state";
      switch (next) {
        case "idle":
          line("Editing", "Saving makes a change anyone with a role can see and undo.");
          break;
        case "unsaved":
          stateEl!.classList.add("unsaved");
          line("Unsaved changes");
          break;
        case "saving":
          msg.append(el("span", "spin"), el("span", "", "Saving…"));
          break;
        case "saved":
          stateEl!.classList.add("ok");
          line(`Saved · ${clock(info.at)}`);
          break;
        case "nochange":
          stateEl!.classList.add("ok");
          line("No changes to save");
          break;
        case "stale":
          line(`Not saved. ${who(info.by, info.trigger)} changed this page at ${clock(info.at)}.`, `${kept} Their version is in the page and bundle panel.`);
          if (isPhone()) actions.push(button("Their version", "btn ghost", () => openRight()));
          actions.push(button("Discard mine", "btn ghost", () => leave(pageUrl)), button("Save over theirs", "btn", () => void save()));
          break;
        case "readonly":
          line(`Not saved. You can't change pages in ${bundleName} any more.`, `${kept} Copy it before you leave.`);
          actions.push(copyMine());
          break;
        case "badformat":
          line(`Not saved. ${info.message ?? "Check the title and description."}`, kept);
          break;
        case "busy":
          line("Not saved. Someone else is saving to this bundle right now.", `${kept} Try again in a moment.`);
          actions.push(tryAgain());
          break;
        case "unavailable":
          line("Not saved. Storage isn't answering right now.", `${kept} Try again in a minute.`);
          actions.push(tryAgain());
          break;
        case "deleted":
          line("Not saved. This page was deleted while you were editing.", `${kept} Copy it, then make a new page with it, or bring the page back with Undo in History.`);
          actions.push(copyMine());
          break;
        case "signedout": {
          line("Not saved. You've been signed out.", `${kept} Sign in in the new tab, then come back here and try again.`);
          const a = el("a", "btn ghost", "Sign in");
          a.href = `/sign-in?next=${encodeURIComponent(editUrl)}`;
          a.target = "_blank";
          a.rel = "noopener";
          actions.push(a, tryAgain());
          break;
        }
        case "failed":
          line("Not saved. The form expired, or something went wrong.", `${kept} Try again.`);
          actions.push(tryAgain());
          break;
        case "offline":
          line("Not saved. The connection dropped.", `${kept} Try again when you're back online.`);
          actions.push(tryAgain());
          break;
      }
      stateEl!.replaceChildren(msg);
      // Done and Save stay unless a refusal offers its own way on.
      const keepSave = ["idle", "unsaved", "saving", "saved", "nochange", "badformat"].includes(next);
      saveBtn!.disabled = next === "saving" || !ready();
      btns!.replaceChildren(...actions, ...(next === "stale" ? [] : [doneBtn!]), ...(keepSave ? [saveBtn!] : []));
    }

    function refresh(): void {
      const d = dirty();
      currentRow()?.classList.toggle("unsaved", d && editing);
      document.title = `${d && editing ? "• " : ""}${editing ? "Edit " : ""}${docTitle}`;
      if (["idle", "unsaved", "saved", "nochange"].includes(state)) {
        const next: State = d ? "unsaved" : state === "unsaved" ? "idle" : state;
        if (next !== state) render(next);
      }
    }
    form.addEventListener("wiki:dirty", (e) => {
      docDirty = (e as CustomEvent<boolean>).detail === true;
      refresh();
    });
    form.addEventListener("wiki:editor-ready", () => render(state));
    for (const i of [title, desc]) i.addEventListener("input", refresh);

    function setLocked(on: boolean): void {
      locked = on;
      form.dispatchEvent(new CustomEvent("wiki:readonly", { detail: on }));
      for (const i of [title, desc, summary]) if (i) i.readOnly = on;
    }
    const markdown = () => {
      form.dispatchEvent(new CustomEvent("wiki:collect"));
      try {
        return JSON.parse(bodyJson?.value || '""') as string;
      } catch {
        return "";
      }
    };
    const copyMyText = () => copyText(`# ${title.value}\n\n${desc.value}\n${markdown()}`, "Your text is on the clipboard, as Markdown.");

    async function retry(): Promise<void> {
      if (state === "signedout" || state === "failed") {
        // A new sign-in has a new form token: take it from a fresh copy of this page. Keep our base.
        try {
          const res = await fetch(editUrl, { credentials: "same-origin", redirect: "manual", headers: { accept: "text/html" } });
          if (res.type === "opaqueredirect" || res.status === 0) return render("signedout");
          const fresh = new DOMParser().parseFromString(await res.text(), "text/html").querySelector<HTMLInputElement>('input[name="csrf"]');
          if (fresh && csrf) csrf.value = fresh.value;
        } catch {
          return render("offline");
        }
      }
      await save();
    }

    async function save(): Promise<boolean> {
      if (busy || !ready() || locked) return false;
      busy = true;
      render("saving");
      if (errTitle) errTitle.hidden = true;
      title.removeAttribute("aria-invalid");
      form.dispatchEvent(new CustomEvent("wiki:collect"));
      const body = new URLSearchParams();
      for (const [k, v] of new FormData(form)) if (typeof v === "string") body.append(k, v);
      let res: Response;
      try {
        res = await fetch(form.action, { method: "POST", body, credentials: "same-origin", redirect: "manual", headers: { accept: "application/json" } });
      } catch {
        busy = false;
        render("offline");
        announce("Not saved. The connection dropped. Your text is kept.", "assertive");
        return false;
      }
      busy = false;
      const said = (text: string) => announce(text, "assertive");
      if (res.type === "opaqueredirect" || res.status === 0) {
        render("signedout");
        said("Not saved. You've been signed out. Your text is kept.");
        return false;
      }
      if (!(res.headers.get("content-type") ?? "").includes("application/json")) {
        render("failed");
        said("Not saved. Your text is kept.");
        return false;
      }
      const a = (await res.json()) as { state: string; revision?: string; at?: string; by?: string; trigger?: string; theirsHtml?: string; message?: string };
      info = a;
      switch (a.state) {
        case "saved":
        case "unchanged": {
          if (a.revision) base!.value = a.revision; // the next save isn't stale against this one
          fields = { title: title.value, desc: desc.value };
          if (summary) summary.value = "";
          form.dispatchEvent(new CustomEvent("wiki:saved"));
          docDirty = false;
          const theirs = document.getElementById("theirs");
          if (theirs) theirs.hidden = true;
          if (a.state === "saved") {
            savedOnce = true;
            const name = currentRow()?.querySelector(".name");
            if (name && title.value.trim()) name.textContent = title.value.trim();
          }
          render(a.state === "saved" ? "saved" : "nochange");
          refresh();
          announce(a.state === "saved" ? "Saved." : "No changes to save.");
          return true;
        }
        case "stale": {
          if (a.revision) base!.value = a.revision; // Save over theirs is based on what's there now
          const theirs = document.getElementById("theirs");
          const theirsBody = document.getElementById("theirs-body");
          const head = document.getElementById("theirs-h");
          if (theirs && theirsBody) {
            theirsBody.innerHTML = a.theirsHtml ?? ""; // our server's own sanitised render (the page view's)
            if (head) head.textContent = `Their version · ${who(a.by, a.trigger)}, ${clock(a.at)}`;
            theirs.hidden = false;
          }
          if (!isPhone()) openRight(); // on a phone the sheet would cover the text; a button opens it
          render("stale");
          said(`Not saved. ${who(a.by, a.trigger)} changed this page. Your text is kept.`);
          return false;
        }
        case "read_only":
        case "no_access":
          setLocked(true);
          render("readonly");
          said(`Not saved. You can't change pages in ${bundleName} any more. Your text is kept.`);
          return false;
        case "bad_format":
        case "no_body":
          render("badformat");
          if (/title/i.test(a.message ?? "") && errTitle) {
            errTitle.textContent = a.message ?? "";
            errTitle.hidden = false;
            title.setAttribute("aria-invalid", "true");
            title.focus();
          }
          said(`Not saved. ${a.message ?? ""}`);
          return false;
        case "locked":
          render("busy");
          said("Not saved. Someone else is saving to this bundle right now. Your text is kept.");
          return false;
        case "unavailable":
          render("unavailable");
          said("Not saved. Storage isn't answering. Your text is kept.");
          return false;
        case "deleted":
          setLocked(true);
          render("deleted");
          said("Not saved. This page was deleted while you were editing. Your text is kept.");
          return false;
        default:
          render("failed");
          return false;
      }
    }

    function leave(to: string): void {
      leaving = true;
      form.dispatchEvent(new CustomEvent("wiki:clean")); // no browser warning: they chose to leave
      location.assign(to);
    }
    function enter(field?: string): void {
      if (!editing) {
        editing = true;
        main!.classList.add("editing");
        history.replaceState(history.state, "", editUrl);
        render(dirty() ? "unsaved" : "idle");
        refresh();
        announce("Editing. Press Escape when you're done.");
      }
      setTimeout(() => {
        if (field === "title") title.focus();
        else if (field === "description") desc.focus();
        else form.dispatchEvent(new CustomEvent("wiki:focus"));
      }, 30);
    }
    function exit(): void {
      if (savedOnce) return leave(pageUrl); // the reading view shows what was saved
      editing = false;
      main!.classList.remove("editing");
      history.replaceState(history.state, "", pageUrl);
      refresh();
      document.querySelector<HTMLElement>('.read-part [data-action="edit"]')?.focus();
    }
    /** Asks first when there are unsaved changes (UI-SPEC 2.3): Save, Discard, or Keep editing. */
    function guard(then: () => void, discardTo: string, heading: string): void {
      if (!dirty()) return then();
      const acts = [{ label: "Discard my changes", cls: "ghost danger-text", run: () => leave(discardTo) }];
      if (!locked) acts.unshift({ label: "Save", cls: "", run: () => void save().then((ok) => ok && then()) });
      acts.push({ label: "Keep editing", cls: "ghost", run: () => {} });
      ask(heading, locked ? "Your text wasn't saved. Copy it first if you want to keep it." : "Your changes to this page aren't saved yet.", acts);
    }
    const done = () => (editing ? (guard(exit, pageUrl, "Done editing?"), true) : false);

    form.addEventListener("submit", (e) => {
      e.preventDefault(); // saved with fetch; the same fields, route and checks
      void save();
    });
    document.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-action]") : null;
      if (t?.dataset.action === "edit" && main!.contains(t)) {
        e.preventDefault();
        enter(t.dataset.field);
      } else if (t?.dataset.action === "done" && main!.contains(t)) {
        e.preventDefault();
        done();
      }
    });
    // Leaving by a link with unsaved changes asks first, in the page.
    document.addEventListener("click", (e) => {
      if (!editing || leaving || !dirty() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.dataset.action) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.hash)) return;
      e.preventDefault();
      guard(() => leave(url.href), url.href, "Leave this page?");
    });
    editKey = () => {
      if (editing) return false;
      enter();
      return true;
    };
    saveKey = () => {
      if (!editing) return false;
      void save();
      return true;
    };
    onEscape.push(done);
    render("idle");
  }

  // ── Tips: what a lock or a chip means, on click, tap or Enter ─────────
  function wireTips(): void {
    let tip: HTMLElement | null = null;
    let owner: HTMLElement | null = null;
    const hide = () => {
      tip?.remove();
      owner?.setAttribute("aria-expanded", "false");
      owner?.removeAttribute("aria-describedby");
      tip = owner = null;
    };
    for (const t of document.querySelectorAll<HTMLElement>("[data-tip]")) {
      t.removeAttribute("title"); // the tip replaces the hover title
      t.setAttribute("aria-expanded", "false");
    }
    document.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null;
      if (!t) {
        if (tip && !(e.target instanceof Node && tip.contains(e.target))) hide();
        return;
      }
      e.preventDefault();
      if (owner === t) return hide();
      hide();
      tip = el("div", "tip", t.dataset.tip ?? "");
      tip.id = "tip";
      tip.setAttribute("role", "tooltip");
      document.body.append(tip);
      owner = t;
      t.setAttribute("aria-expanded", "true");
      t.setAttribute("aria-describedby", "tip");
      const r = t.getBoundingClientRect();
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      const x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
      const y = r.bottom + 6 + h > innerHeight ? r.top - h - 6 : r.bottom + 6;
      tip.style.setProperty("left", `${Math.round(x)}px`); // CSSOM, not a style attribute
      tip.style.setProperty("top", `${Math.round(y)}px`);
    });
    document.getElementById("content")?.addEventListener("scroll", hide, { passive: true });
    onEscape.unshift(() => (tip ? (hide(), true) : false));
  }

  // ── New page and New folder in the panel (UI-SPEC 2.2) ─────────────────
  // They act on the selected folder, or on the current page's folder, in a
  // bundle the role table lets the person write in (data-write, from the
  // server). New folder saves the folder at once, with its .keep (D174).
  function wirePanelActions(tree: HTMLElement | null, treeOps: { reload(li: HTMLElement): Promise<void>; pick(li: HTMLElement): void }): void {
    const box = document.getElementById("panel-actions");
    const newPage = document.getElementById("new-page") as HTMLAnchorElement | null;
    const newFolder = document.getElementById("new-folder");
    const folderForm = document.getElementById("new-folder-form") as HTMLFormElement | null;
    const nameInput = document.getElementById("new-folder-name") as HTMLInputElement | null;
    const where = document.getElementById("new-folder-where");
    const hint = document.getElementById("new-folder-hint");
    if (!tree || !box || !newPage || !newFolder || !folderForm || !nameInput) return;
    const hintText = hint?.textContent ?? "";
    const folderOfPath = (p: string) => p.replace(/^memory\//, "").split("/").slice(0, -1).join("/");
    let target: { bundle: string; folder: string; name: string } | null = null;
    function update(): void {
      const sel = tree!.querySelector<HTMLElement>('[role=treeitem][aria-selected="true"]') ?? tree!.querySelector<HTMLElement>(".row[aria-current=page]")?.closest<HTMLElement>("[role=treeitem]") ?? null;
      const bundle = sel?.dataset.bundle ?? "";
      const bundleLi = bundle ? Array.from(tree!.querySelectorAll<HTMLElement>('[data-kind="bundle"]')).find((b) => b.dataset.bundle === bundle) : undefined;
      if (!sel || !bundleLi?.hasAttribute("data-write")) {
        target = null;
        newPage!.hidden = true;
        newFolder!.hidden = true;
        box!.hidden = !document.getElementById("new-bundle"); // New bundle stays for install admins
        folderForm!.hidden = true;
        return;
      }
      const folder = sel.dataset.kind === "page" ? folderOfPath(sel.dataset.path ?? "") : (sel.dataset.folder ?? "");
      target = { bundle, folder, name: (bundleLi.querySelector(".name")?.textContent ?? "").trim() };
      box!.hidden = false;
      newPage!.hidden = false;
      newFolder!.hidden = false;
      newPage!.href = `/b/${encodeURIComponent(bundle)}/new${folder ? `?folder=${encodeURIComponent(folder)}` : ""}`;
      newPage!.title = `New page in ${target.name}${folder ? ` / ${folder}` : ""}`;
      if (where) where.textContent = `${target.name}${folder ? ` / ${folder}` : ""}`;
    }
    tree.addEventListener("click", () => setTimeout(update, 0));
    tree.addEventListener("keydown", () => setTimeout(update, 0));
    update();
    newFolder.addEventListener("click", () => {
      folderForm.hidden = !folderForm.hidden;
      newFolder.setAttribute("aria-expanded", String(!folderForm.hidden));
      if (!folderForm.hidden) nameInput.focus();
    });
    const closeForm = () => {
      folderForm.hidden = true;
      newFolder.setAttribute("aria-expanded", "false");
      nameInput.value = "";
      if (hint) {
        hint.textContent = hintText;
        hint.removeAttribute("role");
      }
      newFolder.focus();
    };
    folderForm.querySelector('[data-action="cancel-folder"]')?.addEventListener("click", closeForm);
    nameInput.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      closeForm();
    });
    const say = (text: string) => {
      if (!hint) return;
      hint.textContent = text;
      hint.setAttribute("role", "alert");
    };
    let busy = false;
    folderForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy) return;
      const name = nameInput.value.trim();
      // Core's own folder-name rule, checked again by core.
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || !target) {
        say("Use lower-case letters, digits and hyphens, such as customers or q1-plans.");
        nameInput.setAttribute("aria-invalid", "true");
        return;
      }
      nameInput.removeAttribute("aria-invalid");
      const { bundle, folder: parent } = target;
      const csrf = (folderForm.elements.namedItem("csrf") as HTMLInputElement | null)?.value ?? "";
      const submit = folderForm.querySelector<HTMLButtonElement>('button[type="submit"]');
      busy = true;
      submit?.setAttribute("disabled", "");
      void (async () => {
        try {
          const res = await fetch(`/b/${encodeURIComponent(bundle)}/folder`, {
            method: "POST",
            credentials: "same-origin",
            redirect: "manual",
            headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ csrf, parent, name }).toString(),
          });
          if (res.type === "opaqueredirect" || res.status === 0 || res.status === 401) return say("You've been signed out. Reload the page to sign in again.");
          const answer = (await res.json().catch(() => null)) as { state?: string; folder?: string; message?: string } | null;
          if (!answer || answer.state !== "created" || !answer.folder) {
            say(answer?.message ?? (res.status === 403 ? "The form expired. Reload the page and try again." : "The folder wasn't made. Try again."));
            return;
          }
          const made = answer.folder;
          closeForm();
          const holder = Array.from(tree.querySelectorAll<HTMLElement>("[role=treeitem]")).find((li) => li.dataset.bundle === bundle && (li.dataset.folder ?? "") === parent && li.dataset.kind !== "page");
          if (holder) {
            await treeOps.reload(holder);
            const li = Array.from(tree.querySelectorAll<HTMLElement>('[data-kind="folder"]')).find((n) => n.dataset.bundle === bundle && n.dataset.folder === made);
            if (li) treeOps.pick(li);
          }
          update();
          toast(`Folder ${made.split("/").pop() ?? made} added.`);
        } catch {
          say("The folder wasn't made. Check your connection and try again.");
        } finally {
          busy = false;
          submit?.removeAttribute("disabled");
        }
      })();
    });
  }

  // ── Toast: short news, also read out (Copy link) ───────────────────────
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function toast(text: string): void {
    let t = document.getElementById("toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      t.className = "toast";
      t.setAttribute("role", "status");
      document.body.append(t);
    }
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t!.setAttribute("hidden", ""), Math.max(3000, text.length * 50 + 2000));
  }
  async function copyText(text: string, done: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      toast(done);
      return true;
    } catch {
      toast("Couldn't reach the clipboard. Copy it from the address bar instead.");
      return false;
    }
  }

  // ── Keys anywhere (UI-SPEC 6): Mod-Shift-\, ?, and Esc's order ─────────
  function wireKeys(): void {
    const keys = document.getElementById("keys") as HTMLDialogElement | null;
    if (isMac) for (const m of document.querySelectorAll("[data-mod]")) m.textContent = "⌘";
    let before: Element | null = null;
    function openKeys(): void {
      if (!keys || keys.open) return;
      before = document.activeElement;
      keys.showModal(); // the page behind is inert, focus stays inside, Esc closes it
      keys.querySelector<HTMLElement>("[data-action=close-dialog]")?.focus();
    }
    keys?.addEventListener("close", () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    });
    keys?.addEventListener("click", (e) => {
      if (e.target === keys) keys.close(); // the backdrop
    });
    document.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-action]") : null;
      if (t?.dataset.action === "shortcuts") openKeys();
      else if (t?.dataset.action === "close-dialog") t.closest("dialog")?.close();
      else if (t?.dataset.action === "copy-link") void copyText(t.dataset.text ?? location.href, "Link copied.");
    });
    document.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.shiftKey && !e.altKey && e.code === "Backslash") {
        e.preventDefault();
        return toggleRight(true);
      }
      // Mod-S saves while editing; otherwise the browser keeps it.
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s" && !document.querySelector("dialog[open]")) {
        if (saveKey()) e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        if (e.defaultPrevented || document.querySelector("dialog[open]")) return; // a dialog closes itself
        for (const close of [...onEscape, onEscapeLast]) {
          if (close()) {
            e.preventDefault();
            return;
          }
        }
        return;
      }
      if (mod || e.altKey || inField(document.activeElement) || document.querySelector("dialog[open]")) return;
      if (e.key === "?") {
        e.preventDefault();
        openKeys();
      } else if (e.key === "e" && !e.shiftKey) {
        if (editKey()) e.preventDefault();
      }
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

  // ── The account menu, and a page's own menus (New, under Skills): Esc closes one and returns to its button; leaving it or a click outside closes it ──
  const OPEN_MENU = "details.account[open], details.menu[open]";
  function wireAccount(): void {
    document.addEventListener(
      "keydown",
      (e) => {
        const acc = e.key === "Escape" ? document.querySelector<HTMLDetailsElement>(OPEN_MENU) : null;
        if (!acc) return;
        e.preventDefault();
        e.stopPropagation();
        acc.open = false;
        acc.querySelector("summary")?.focus();
      },
      true,
    );
    document.addEventListener("focusout", (e) => {
      const acc = e.target instanceof Element ? e.target.closest<HTMLDetailsElement>(OPEN_MENU) : null;
      if (acc && e.relatedTarget instanceof Node && !acc.contains(e.relatedTarget)) acc.open = false;
    });
    document.addEventListener("click", (e) => {
      for (const acc of document.querySelectorAll<HTMLDetailsElement>(OPEN_MENU)) if (!acc.contains(e.target as Node)) acc.open = false;
    });
  }
})();
