/**
 * Coordination (spec 2.2, 6; design rule 11.4): one Durable Object per
 * bundle holds that bundle's lock.
 *
 * A Durable Object alone is not a lock: it runs one event at a time, but an
 * awaited fetch (our git push) lets other calls in. So this is an explicit
 * FIFO queue with leases (DOC-CHECK caution 4). The caller's fn runs in the
 * Worker, between acquire and release.
 *
 * A lease expires if its holder never releases (the Worker died), so a
 * crashed save cannot block a bundle for long. Correctness does not rest on
 * the lease alone: the Artifacts push is a compare-and-swap, so a writer whose
 * lease lapsed mid-save is refused by git rather than overwriting (D30).
 */
import { DurableObject } from "cloudflare:workers";
import { AdapterError, type BundleId, type Coordination, type LockOptions } from "@10x-wiki/interfaces";

interface Waiter {
  readonly token: string;
  grant(): void;
}

export class BundleLock extends DurableObject<unknown> {
  private holder: { token: string; expiry: ReturnType<typeof setTimeout> } | null = null;
  private queue: Waiter[] = [];

  /** Resolves with a lease token once the lock is ours, or null after waitMs. */
  async acquire(waitMs: number, leaseMs: number): Promise<string | null> {
    const token = crypto.randomUUID();
    if (!this.holder && this.queue.length === 0) {
      this.hold(token, leaseMs);
      return token;
    }
    return new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => {
        this.queue = this.queue.filter((w) => w !== waiter);
        resolve(null);
      }, waitMs);
      const waiter: Waiter = {
        token,
        grant: () => {
          clearTimeout(timer);
          this.hold(token, leaseMs);
          resolve(token);
        },
      };
      this.queue.push(waiter);
    });
  }

  /** Releases the lock if this lease still holds it. */
  release(token: string): boolean {
    if (this.holder?.token !== token) return false;
    this.next();
    return true;
  }

  private hold(token: string, leaseMs: number): void {
    this.holder = { token, expiry: setTimeout(() => this.holder?.token === token && this.next(), leaseMs) };
  }

  private next(): void {
    if (this.holder) clearTimeout(this.holder.expiry);
    this.holder = null;
    this.queue.shift()?.grant();
  }
}

export interface LockSettings {
  /** How long a holder may keep the lock without releasing it. Default 60 s. */
  readonly leaseMs?: number;
}

export function durableCoordination(namespace: DurableObjectNamespace<BundleLock>, settings: LockSettings = {}): Coordination {
  const leaseMs = settings.leaseMs ?? 60_000;
  return {
    async withBundleLock<T>(bundle: BundleId, fn: () => Promise<T>, options: LockOptions = {}): Promise<T> {
      const stub = namespace.get(namespace.idFromName(bundle));
      const token = await stub.acquire(options.waitMs ?? 10_000, leaseMs);
      if (token === null) throw new AdapterError("locked", "Someone else is saving to this bundle. Try again.");
      try {
        return await fn();
      } finally {
        await stub.release(token).catch(() => false); // the lease expires anyway
      }
    },
  };
}
