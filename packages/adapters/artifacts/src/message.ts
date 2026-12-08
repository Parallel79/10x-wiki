/**
 * The change metadata as commit trailers (spec 6), readable in any git log
 * and exactly recoverable, so the change index can be rebuilt from the repo.
 *
 *   save: Pricing from the board call
 *
 *   10x-Actor: ana@example.com
 *   10x-Trigger: ai
 *   10x-Time: 2026-12-04T09:01:00.000Z
 *   10x-Source-Id: meeting:evt1:2026-12-04T09:00:00Z
 *   10x-Summary: "Pricing from the board call"
 *   10x-Kind: save
 *   10x-Device: "Obsidian on Ana's MacBook"     (trigger obsidian only)
 *
 * A value that is not safe as a plain line (newlines, quotes, edge spaces)
 * is written as a JSON string. Plain values never start with a quote.
 *
 * Trailers are read from the last paragraph only, as git does, and a subject
 * that looks like a trailer is prefixed: the subject is the caller's summary,
 * and a summary "10x-Reverts: <id>" once marked another change undone
 * (security review AI-H2). A commit from before D85 has no 10x-Kind.
 */
import { CHANGE_KINDS, TRIGGERS, type ChangeKind, type ChangeMeta, type Trigger } from "@10x-wiki/interfaces";

const KEYS = {
  actor: "10x-Actor",
  onBehalfOf: "10x-On-Behalf-Of",
  trigger: "10x-Trigger",
  time: "10x-Time",
  sourceId: "10x-Source-Id",
  summary: "10x-Summary",
  reverts: "10x-Reverts",
  kind: "10x-Kind",
  device: "10x-Device",
} as const;

const TRAILER = /^(10x-[A-Za-z-]+): (.*)$/;

const plain = (v: string) => /^[^\s"][^\n\r"]*$/.test(v) && v.trimEnd() === v;
const encode = (v: string) => (plain(v) ? v : JSON.stringify(v));

export function formatMessage(meta: ChangeMeta, revertOf: string | null): string {
  const first = meta.summary.split(/\r?\n/, 1)[0]!.trim().slice(0, 100) || "change";
  const subject = /^10x-[A-Za-z-]*:/i.test(first) ? `Summary: ${first}` : first;
  const trailers: [string, string | null][] = [
    [KEYS.actor, meta.actor],
    [KEYS.onBehalfOf, meta.onBehalfOf],
    [KEYS.trigger, meta.trigger],
    [KEYS.time, meta.time],
    [KEYS.sourceId, meta.sourceId],
    [KEYS.summary, meta.summary],
    [KEYS.reverts, revertOf],
    [KEYS.kind, meta.kind ?? null],
    [KEYS.device, meta.device ?? null],
  ];
  const lines = trailers.filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${encode(v!)}`);
  return `${subject}\n\n${lines.join("\n")}\n`;
}

export interface ParsedMessage {
  readonly meta: ChangeMeta;
  readonly revertOf: string | null;
}

/** Null for a commit not written by us (no actor, trigger or time trailer in its last paragraph). */
export function parseMessage(message: string): ParsedMessage | null {
  const paragraphs = message.replace(/\r\n/g, "\n").split(/\n[ \t]*\n/).filter((p) => p.trim() !== "");
  const last = paragraphs.length > 1 ? paragraphs.at(-1)! : ""; // a lone paragraph is the subject, never trailers
  const values = new Map<string, string>();
  for (const line of last.split("\n")) {
    const m = TRAILER.exec(line);
    if (!m) continue;
    const raw = m[2]!;
    try {
      values.set(m[1]!, raw.startsWith('"') ? (JSON.parse(raw) as string) : raw);
    } catch {
      return null;
    }
  }
  const actor = values.get(KEYS.actor);
  const trigger = values.get(KEYS.trigger);
  const time = values.get(KEYS.time);
  if (actor === undefined || time === undefined || trigger === undefined || !(TRIGGERS as readonly string[]).includes(trigger)) return null;
  const kind = values.get(KEYS.kind);
  const device = values.get(KEYS.device);
  return {
    meta: {
      actor,
      onBehalfOf: values.get(KEYS.onBehalfOf) ?? null,
      trigger: trigger as Trigger,
      time,
      sourceId: values.get(KEYS.sourceId) ?? null,
      summary: values.get(KEYS.summary) ?? "",
      ...(kind !== undefined && (CHANGE_KINDS as readonly string[]).includes(kind) ? { kind: kind as ChangeKind } : {}),
      ...(device !== undefined ? { device } : {}),
    },
    revertOf: values.get(KEYS.reverts) ?? null,
  };
}
