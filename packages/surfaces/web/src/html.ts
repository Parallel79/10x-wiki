/**
 * HTML building. Every interpolated value is escaped unless it is already
 * Html, so page text, titles, emails and URLs can't become markup by
 * accident. Markup from page content comes only from renderMarkdown, which
 * sanitises it (spec 7.1).
 */
import { fillTerms, type Terms } from "@10x-wiki/core";

export class Html {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

/** Escapes text for HTML content and double-quoted attribute values. */
export function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

type Part = Html | string | number | null | undefined | false | readonly Part[];

function render(value: Part): string {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof Html) return value.value;
  if (Array.isArray(value)) return value.map(render).join("");
  return escape(String(value));
}

/** Tagged template: html`<p>${text}</p>` escapes `text`. */
export function html(strings: TemplateStringsArray, ...values: Part[]): Html {
  let out = strings[0]!;
  for (let i = 0; i < values.length; i++) out += render(values[i]!) + strings[i + 1]!;
  return new Html(out);
}

/** What this install calls a bundle (D75): markers in text, filled when the response is made (fillHtml). */
export { W } from "@10x-wiki/core";
/** Fills every marker in a finished page with the install's words, escaped for HTML. */
export const fillHtml = (markup: string, t: Terms): string => fillTerms(markup, t, escape);

/** Markup we produced ourselves (sanitised Markdown, icons). Never page text. */
export const trusted = (markup: string) => new Html(markup);

/** /b/<bundle>[/<path>]: each part encoded, so a path can't leave its place. */
export function bundleHref(bundle: string, path?: string): string {
  const base = `/b/${encodeURIComponent(bundle)}`;
  return path ? `${base}/${path.split("/").map(encodeURIComponent).join("/")}` : base;
}

/** /skills/s/<name>[/edit|/draft]: one skill or agent. */
export const skillHref = (name: string, rest = "") => `/skills/s/${encodeURIComponent(name)}${rest}`;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "4 December 2026" from YYYY-MM-DD or an ISO time; the text itself if it is not a date. */
export function longDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return value;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** "4 Dec" this year, "4 Dec 2025" otherwise. */
export function shortDate(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]!.slice(0, 3)}`;
  return d.getUTCFullYear() === now.getUTCFullYear() ? day : `${day} ${d.getUTCFullYear()}`;
}
