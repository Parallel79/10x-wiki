# Layout mock (UI-SPEC)

Clickable static mock of `docs/UI-SPEC.md` (draft, 6 December 2026). Plain HTML, CSS and JS, fake data, no backend, no build step. Open `index.html` in a browser; it links to every state.

- `index.html`: review guide, one link per state
- `app.html`: the mock. Hash routes mirror the real addresses (`#/b/<bundle>/<path>`); mock-only switches sit in the query string (`?demo=stale`, `?drawer=open`, `?right=open`, `?mock=off`, `?fresh=1`)
- `phone.html`: four live 390 px frames (drawer closed, drawer open, editing, stale refusal)
- `css/base.css`: the deployed Parallel79 stylesheet from `build/s7-s8`, copied verbatim (asset paths made relative). Don't edit it.
- `css/shell.css`: the new layout only, built from base.css tokens
- `js/data.js`: 3 bundles, 40 pages, one long page with 11 frontmatter fields, one raw/ source. All names are made up.
- `js/app.js`: tree, panels, edit in place, save states
- `js/theme.js`, `css/theme.css`: light and dark mode. Follows the device until someone picks Light or Dark (header sun/moon button, or System / Light / Dark in the account menu). The dark palette is a proposal: the deployed Parallel79 stylesheet is light only.
- Keyboard and screen reader behaviour follows the standard patterns, with no libraries:
  - Tree: positions and one selected item; `*` opens all sibling folders; a bundle that finishes loading is announced.
  - Search box: Esc clears it.
  - Panel resize: Home and End, and it never leaves the page under 360 px.
  - Drawer: it follows the finger, and everything behind it is inert.
  - Locks and chips: they open a tip (popover) on click, tap or Enter.
  - Save bar: focus stays in it, and a refusal takes focus to its message.
  - Side panel: opening it from the keyboard moves focus in, and closing brings focus back.
  - Dialogs: native `<dialog>`.
  - Account menu: Esc and Tab close it.
  - Theme choice: works as a radio group.
  - Toasts: they stay at least 4 s and pause while hovered.

Not shown by a static mock: the real ProseMirror editor (a plain editable area stands in), no-JavaScript reading, server checks and headers, and hashing of remembered keys (plain ids here so they can be inspected).

Nothing under `apps/` or `packages/` is touched by this mock.
