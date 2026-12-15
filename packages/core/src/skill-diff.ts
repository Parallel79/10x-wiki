/**
 * The review screen's diff (docs/SKILLS-BANK.md 6.9): a line diff, Myers'
 * O(ND) algorithm, with a cap on the edit distance. Past the cap the file
 * shows as "replaced whole", so a hostile pair of files can't make it slow
 * (SKT17). Lines in common at the start and end are taken off first.
 */

export type DiffOp = "same" | "add" | "del";

export interface DiffLine {
  readonly op: DiffOp;
  readonly text: string;
}

export interface Diff {
  readonly lines: readonly DiffLine[];
  /** Too different to compare line by line: every old line removed, every new one added. */
  readonly replacedWhole: boolean;
}

/** The most lines added plus removed that are worked out one by one. */
export const MAX_DIFF_EDITS = 1000;
/** The most steps the comparison takes before it gives up and shows "replaced whole". */
const MAX_WORK = 4_000_000;

const split = (text: string) => (text === "" ? [] : text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n"));

/** The lines that differ between two texts, in order, with the lines in common around them. */
export function lineDiff(before: string, after: string, maxEdits = MAX_DIFF_EDITS): Diff {
  const a = split(before);
  const b = split(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const head: DiffLine[] = a.slice(0, start).map((text) => ({ op: "same", text }));
  const tail: DiffLine[] = a.slice(endA).map((text) => ({ op: "same", text }));
  const middle = myers(a.slice(start, endA), b.slice(start, endB), maxEdits);
  if (middle) return { lines: [...head, ...middle, ...tail], replacedWhole: false };
  return { lines: [...head, ...a.slice(start, endA).map((text) => ({ op: "del" as const, text })), ...b.slice(start, endB).map((text) => ({ op: "add" as const, text })), ...tail], replacedWhole: true };
}

/** Myers' shortest edit script, or null past max edits. Time O((N+M)·D), memory O(D²). */
function myers(a: readonly string[], b: readonly string[], max: number): DiffLine[] | null {
  const n = a.length;
  const m = b.length;
  if (n + m === 0) return [];
  // Lines as numbers, so comparing them is cheap.
  const ids = new Map<string, number>();
  const id = (s: string) => {
    let v = ids.get(s);
    if (v === undefined) ids.set(s, (v = ids.size));
    return v;
  };
  const x0 = a.map(id);
  const y0 = b.map(id);
  const limit = Math.min(max, n + m);
  const off = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  let work = 0;
  for (let d = 0; d <= limit && found < 0; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const from = k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!) ? v[off + k + 1]! : v[off + k - 1]! + 1;
      let x = from;
      let y = x - k;
      while (x < n && y < m && x0[x] === y0[y]) {
        x++;
        y++;
      }
      work += x - from + 1;
      if (work > MAX_WORK) return null;
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) return null;
  // Walk back through the saved rows. trace[d] is V before step d, indexed from -(d+1).
  const out: DiffLine[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const row = trace[d]!;
    const at = (k: number) => row[k + d + 1]!;
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) out.push({ op: "same", text: a[--x]! }), y--;
    if (x === prevX) out.push({ op: "add", text: b[--y]! });
    else out.push({ op: "del", text: a[--x]! });
  }
  while (x > 0 && y > 0) out.push({ op: "same", text: a[--x]! }), y--;
  return out.reverse();
}
