/**
 * The markers text uses for what this install calls a bundle (D75). Kept in
 * a file with no imports, so any core file can use them. terms.ts fills them.
 */
export type TermKey = "one" | "many" | "One" | "Many" | "aOne" | "AOne";
const mark = (k: TermKey) => `\u0001${k}\u0001`;
/** W.one "memory bank", W.many "memory banks", W.One "Memory bank", W.Many "Memory banks", W.aOne "a memory bank", W.AOne "A memory bank". */
export const W: Readonly<Record<TermKey, string>> = { one: mark("one"), many: mark("many"), One: mark("One"), Many: mark("Many"), aOne: mark("aOne"), AOne: mark("AOne") };
export const MARKS = /\u0001(one|many|One|Many|aOne|AOne)\u0001/g;
