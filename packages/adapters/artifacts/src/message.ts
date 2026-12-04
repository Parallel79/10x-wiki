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
 *
 * A value that is not safe as a plain line (newlines, quotes, edge spaces)
 * is written as a JSON string. Plain values never start with a quote.
 */
import type { ChangeMeta, Trigger } from "@10x-wiki/interfaces";

const KEYS = {
  actor: "10x-Actor",
  onBehalfOf: "10x-On-Behalf-Of",
  trigger: "10x-Trigger",
  time: "10x-Time",
  sourceId: "10x-Source-Id",
  summary: "10x-Summary",
  reverts: "10x-Reverts",
} as const;

const plain = (v: string) => /^[^\s"][^\n\r"]*$/.test(v) && v.trimEnd() === v;
const encode = (v: string) => (plain(v) ? v : JSON.stringify(v));

export function formatMessage(meta: ChangeMeta, revertOf: string | null): string {
  const subject = meta.summary.split(/\r?\n/, 1)[0]!.trim().slice(0, 100) || "change";
  const trailers: [string, string | null][] = [
    [KEYS.actor, meta.actor],
    [KEYS.onBehalfOf, meta.onBehalfOf],
    [KEYS.trigger, meta.trigger],
    [KEYS.time, meta.time],
    [KEYS.sourceId, meta.sourceId],
    [KEYS.summary, meta.summary],
    [KEYS.reverts, revertOf],
  ];
  const lines = trailers.filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${encode(v!)}`);
  return `${subject}\n\n${lines.join("\n")}\n`;
}

export interface ParsedMessage {
  readonly meta: ChangeMeta;
  readonly revertOf: string | null;
}

/** Null for a commit not written by us (no actor, trigger or time trailer). */
export function parseMessage(message: string): ParsedMessage | null {
  const values = new Map<string, string>();
  for (const line of message.split("\n")) {
    const m = /^(10x-[A-Za-z-]+): (.*)$/.exec(line);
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
  if (actor === undefined || time === undefined || !(trigger === "ai" || trigger === "web" || trigger === "scheduled")) return null;
  return {
    meta: {
      actor,
      onBehalfOf: values.get(KEYS.onBehalfOf) ?? null,
      trigger: trigger as Trigger,
      time,
      sourceId: values.get(KEYS.sourceId) ?? null,
      summary: values.get(KEYS.summary) ?? "",
    },
    revertOf: values.get(KEYS.reverts) ?? null,
  };
}
