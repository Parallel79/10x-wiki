/**
 * Per-device rate limits for the sync API (Obsidian plugin spec S-8, D93):
 * one Durable Object per device (its OAuth grant), so a runaway plugin can't
 * use up the install's operations budget. Two limits: a burst bucket that
 * refills each second, and a cap per day (UTC). The bucket lives in memory
 * (an evicted object starts full again, which is harmless); the day's count
 * is kept in storage, so it survives eviction.
 */
import { DurableObject } from "cloudflare:workers";

export interface RateLimits {
  /** Requests allowed at once. */
  readonly burst: number;
  /** Requests added back to the bucket each second. */
  readonly perSecond: number;
  /** Requests allowed per UTC day. */
  readonly perDay: number;
}

export interface RateDecision {
  readonly ok: boolean;
  /** Seconds to wait before trying again, when not ok. */
  readonly retryAfter: number;
}

export class DeviceLimit extends DurableObject<unknown> {
  private tokens: number | null = null;
  private last = 0;

  async take(limits: RateLimits, nowMs: number = Date.now()): Promise<RateDecision> {
    const day = new Date(nowMs).toISOString().slice(0, 10);
    const stored = await this.ctx.storage.get<{ day: string; count: number }>("day");
    const count = stored?.day === day ? stored.count : 0;
    if (count >= limits.perDay) {
      const midnight = Date.parse(`${day}T00:00:00Z`) + 24 * 3600 * 1000;
      return { ok: false, retryAfter: Math.max(1, Math.ceil((midnight - nowMs) / 1000)) };
    }
    if (this.tokens === null) this.tokens = limits.burst;
    else this.tokens = Math.min(limits.burst, this.tokens + (Math.max(0, nowMs - this.last) / 1000) * limits.perSecond);
    this.last = nowMs;
    if (this.tokens < 1) return { ok: false, retryAfter: Math.max(1, Math.ceil((1 - this.tokens) / limits.perSecond)) };
    this.tokens -= 1;
    await this.ctx.storage.put("day", { day, count: count + 1 });
    return { ok: true, retryAfter: 0 };
  }
}

/** Asks the device's object whether one more request may go ahead. */
export function durableRateLimit(namespace: DurableObjectNamespace<DeviceLimit>, limits: RateLimits): (device: string) => Promise<RateDecision> {
  return async (device) => {
    const stub = namespace.get(namespace.idFromName(`device:${device}`));
    return (await stub.take(limits)) as RateDecision;
  };
}
