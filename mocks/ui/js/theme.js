/* Light and dark mode. Loaded in <head> (an external file, so no inline script under the CSP)
   so the first paint already has the right theme.
   Choice: "system" (the default: follows the device), "light" or "dark".
   <html data-theme> always holds the effective theme; data-theme-choice holds the choice.
   Kept per browser, not per person: it isn't content, so sign-out leaves it alone. */
(function () {
  "use strict";
  var KEY = "10xwiki-theme";
  var mq = window.matchMedia("(prefers-color-scheme: dark)");

  function choice() {
    try { var v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "system"; }
    catch (e) { return "system"; }
  }
  function effective(c) { return c === "system" ? (mq.matches ? "dark" : "light") : c; }

  function sync() {
    var c = choice(), e = effective(c);
    var set = document.querySelectorAll("[data-theme-set]");
    // Radio group pattern: one tab stop (the checked option), arrow keys move the choice.
    for (var i = 0; i < set.length; i++) {
      var on = set[i].getAttribute("data-theme-set") === c;
      set[i].setAttribute("aria-checked", String(on));
      set[i].tabIndex = on ? 0 : -1;
    }
    var tg = document.querySelectorAll("[data-theme-toggle]");
    for (var j = 0; j < tg.length; j++) {
      var label = e === "dark" ? "Switch to light mode" : "Switch to dark mode";
      tg[j].setAttribute("aria-label", label);
      tg[j].setAttribute("title", label);
    }
  }
  function apply() {
    var c = choice(), e = effective(c), root = document.documentElement;
    root.setAttribute("data-theme", e);
    root.setAttribute("data-theme-choice", c);
    sync();
  }
  function set(c) {
    try { if (c === "system") localStorage.removeItem(KEY); else localStorage.setItem(KEY, c); } catch (e) { /* blocked: this page only */ }
    apply();
  }

  // Follow the device while the choice is "system"; follow other tabs and frames too.
  if (mq.addEventListener) mq.addEventListener("change", apply); else if (mq.addListener) mq.addListener(apply);
  window.addEventListener("storage", function (e) { if (e.key === KEY || e.key === null) apply(); });
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-theme-set],[data-theme-toggle]");
    if (!t) return;
    if (t.hasAttribute("data-theme-toggle")) set(effective(choice()) === "dark" ? "light" : "dark");
    else set(t.getAttribute("data-theme-set"));
  });
  document.addEventListener("keydown", function (e) {
    var t = e.target.closest && e.target.closest("[data-theme-set]");
    if (!t) return;
    var group = t.closest("[role=radiogroup]");
    if (!group) return;
    var opts = Array.prototype.slice.call(group.querySelectorAll("[data-theme-set]"));
    var i = opts.indexOf(t), n = opts.length, k = e.key, j = -1;
    if (k === "ArrowRight" || k === "ArrowDown") j = (i + 1) % n;
    else if (k === "ArrowLeft" || k === "ArrowUp") j = (i - 1 + n) % n;
    else if (k === "Home") j = 0;
    else if (k === "End") j = n - 1;
    if (j < 0) return;
    e.preventDefault();
    set(opts[j].getAttribute("data-theme-set"));
    opts[j].focus();
  });
  document.addEventListener("DOMContentLoaded", sync);
  apply();

  window.Theme = { set: set, choice: choice, effective: function () { return effective(choice()); }, sync: sync };
})();
