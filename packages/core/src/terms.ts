/**
 * What this install calls a bundle (D75). "Bundle" is the Open Knowledge
 * Format's name and stays in every technical place: tool names and fields,
 * addresses (/b/…), downloads and storage. People see the install's own
 * word, "memory bank" unless an install admin chose another.
 *
 * Text that names bundles is written with the markers in W. Core fills them
 * in its refusals before they leave it; the web app fills what is left in a
 * page when it sends the response. A marker never reaches a person.
 */
import type { Settings } from "@10x-wiki/interfaces";
import { Refused } from "./errors";
import { MARKS, W, type TermKey } from "./marks";

export { W, type TermKey };

export interface Terms {
  /** As it reads mid-sentence: "memory bank". */
  readonly one: string;
  /** "memory banks". */
  readonly many: string;
}

export const DEFAULT_TERMS: Terms = { one: "memory bank", many: "memory banks" };
/** The Settings key the choice is kept under, as JSON. */
export const TERMS_KEY = "terms";
export const TERM_LIMIT = 30;


const upper = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
/** "a" or "an" by the first letter: right for nearly every word people choose ("an hour" is not). */
const article = (s: string) => (/^[aeiou]/i.test(s) ? "an" : "a");

export function termWord(key: TermKey, t: Terms): string {
  switch (key) {
    case "one":
      return t.one;
    case "many":
      return t.many;
    case "One":
      return upper(t.one);
    case "Many":
      return upper(t.many);
    case "aOne":
      return `${article(t.one)} ${t.one}`;
    case "AOne":
      return upper(`${article(t.one)} ${t.one}`);
  }
}

/** Replaces every marker in `text`. `escape` makes each word safe for where it goes (HTML). */
export function fillTerms(text: string, t: Terms, escape: (s: string) => string = (s) => s): string {
  return text.includes("\u0001") ? text.replace(MARKS, (_, k: TermKey) => escape(termWord(k, t))) : text;
}

/** The stored choice, or the default when there is none or it can't be read. */
export function parseTerms(stored: string | undefined): Terms {
  if (!stored) return DEFAULT_TERMS;
  try {
    const v = JSON.parse(stored) as Partial<Terms>;
    return typeof v.one === "string" && typeof v.many === "string" && valid(v.one) && valid(v.many) ? { one: v.one, many: v.many } : DEFAULT_TERMS;
  } catch {
    return DEFAULT_TERMS;
  }
}

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const valid = (s: string) => s.length >= 2 && s.length <= TERM_LIMIT && /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u.test(s);

/** Checks a choice from the admin form; throws bad_format with every problem. */
export function checkTerms(input: { one: string; many: string }): Terms {
  const one = tidy(input.one);
  const many = tidy(input.many);
  const problems: string[] = [];
  for (const [label, v] of [["The name for one", one], ["The name for more than one", many]] as const) {
    if (v.length < 2 || v.length > TERM_LIMIT) problems.push(`${label} needs 2 to ${TERM_LIMIT} characters.`);
    else if (!valid(v)) problems.push(`${label} can have letters, digits, spaces and hyphens, and starts with a letter or digit.`);
  }
  if (problems.length) throw new Refused("bad_format", `Nothing was changed. Fix these:\n- ${problems.join("\n- ")}`);
  return { one, many };
}

/** Reads the install's choice; any failure gives the default, so a page never fails over a word. */
export async function loadTerms(settings: Settings | undefined, ctx: Parameters<Settings["all"]>[0]): Promise<Terms> {
  if (!settings) return DEFAULT_TERMS;
  try {
    return parseTerms((await settings.all(ctx))[TERMS_KEY]);
  } catch {
    return DEFAULT_TERMS;
  }
}
