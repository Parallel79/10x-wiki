/**
 * Colour for a skill's or agent's files shown as text (D176): YAML front
 * matter and Markdown, one line at a time, so a diff can colour each line by
 * the side it belongs to. Every piece of text goes through html``, so it is
 * escaped; the only markup added is <span class="t-…">. Each pattern is
 * bounded, so a hostile line costs linear time.
 */
import { html, type Html } from "./html";

/** Where a line sits: in the front matter, in a code fence, or in plain Markdown. */
export interface ColourState {
  line: number;
  front: boolean;
  fence: string | null;
}

export const startState = (): ColourState => ({ line: 0, front: false, fence: null });

const tok = (kind: string, text: string): Html => html`<span class="t-${kind}">${text}</span>`;

// Inline Markdown: code, bold, [text](url), [[wiki link]], a bare web address.
const INLINE = /(`[^`\n]{1,500}`)|(\*\*[^*\n]{1,500}\*\*)|(\[\[[^\]\n]{1,200}\]\])|(\[[^\]\n]{0,200}\]\([^)\s]{0,500}\))|(https?:\/\/[^\s)<>"'`]{1,500})/g;

function inline(text: string): Html[] {
  const out: Html[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push(html`${text.slice(at, m.index)}`);
    out.push(tok(m[1] ? "code" : m[2] ? "strong" : "link", m[0]));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(html`${text.slice(at)}`);
  return out;
}

const YAML_KEY = /^(\s{0,40})(-\s+)?([A-Za-z0-9_.-]{1,100})(\s{0,10}:)(.*)$/;
const YAML_ITEM = /^(\s{0,40})(-)(\s.*)?$/;
const LITERAL = /^\s*(true|false|null|~|-?\d+(\.\d+)?)\s*$/;

function yamlValue(value: string): Html | string {
  if (!value.trim()) return value;
  if (/^\s*#/.test(value)) return tok("comment", value);
  if (/^\s*["']/.test(value)) return tok("str", value);
  if (LITERAL.test(value)) return tok("lit", value);
  return tok("val", value);
}

function yamlLine(text: string): Html {
  if (/^\s*#/.test(text)) return tok("comment", text);
  const k = YAML_KEY.exec(text);
  if (k) return html`${k[1]}${k[2] ? tok("marker", k[2]) : ""}${tok("key", k[3]!)}${tok("punct", k[4]!)}${yamlValue(k[5]!)}`;
  const item = YAML_ITEM.exec(text);
  if (item) return html`${item[1]}${tok("marker", item[2]!)}${yamlValue(item[3] ?? "")}`;
  return html`${text}`;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING = /^#{1,6}(\s|$)/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^(\s{0,3}>+\s?)(.*)$/;
const LIST = /^(\s{0,40})([-*+]|\d{1,9}[.)])(\s+)(\[[ xX]\]\s)?(.*)$/;

function markdownLine(text: string): Html {
  if (HEADING.test(text)) return tok("heading", text);
  if (RULE.test(text)) return tok("punct", text);
  const q = QUOTE.exec(text);
  if (q) return html`${tok("marker", q[1]!)}<span class="t-quote">${inline(q[2]!)}</span>`;
  const l = LIST.exec(text);
  if (l) return html`${l[1]}${tok("marker", l[2]!)}${l[3]}${l[4] ? tok("marker", l[4]) : ""}${inline(l[5]!)}`;
  return html`${inline(text)}`;
}

/** One line, coloured; moves `state` on to the next line. */
export function colourLine(text: string, state: ColourState): Html {
  const first = state.line === 0;
  state.line++;
  if (first && text.trimEnd() === "---") {
    state.front = true;
    return tok("punct", text);
  }
  if (state.front) {
    if (text.trimEnd() === "---" || text.trimEnd() === "...") {
      state.front = false;
      return tok("punct", text);
    }
    return yamlLine(text);
  }
  const fence = FENCE.exec(text);
  if (state.fence) {
    if (fence && fence[1]![0] === state.fence[0] && fence[1]!.length >= state.fence.length && !text.slice(fence[0].length).trim()) state.fence = null;
    return tok(state.fence ? "code" : "punct", text);
  }
  if (fence) {
    state.fence = fence[1]!;
    return tok("punct", text);
  }
  return markdownLine(text);
}

/** A whole file, coloured, for a <pre>. */
export function colourFile(content: string): Html {
  const state = startState();
  return html`${content.split("\n").map((line, i) => html`${i ? "\n" : ""}${colourLine(line, state)}`)}`;
}
