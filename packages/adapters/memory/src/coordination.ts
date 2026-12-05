/**
 * In-memory Coordination: a FIFO lock per bundle within one process. The
 * Cloudflare adapter does the same with a Durable Object per bundle.
 */
import { AdapterError, type BundleId, type Coordination, type LockOptions } from "@10x-wiki/interfaces";

// Timers exist in every runtime we use; typed here so the package needs no runtime types.
const timers = globalThis as unknown as {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

export class MemoryCoordination implements Coordination {
  /** Resolves when the last holder or waiter for the bundle is done. */
  private tails = new Map<BundleId, Promise<void>>();

  async withBundleLock<T>(bundle: BundleId, fn: () => Promise<T>, options: LockOptions = {}): Promise<T> {
    const waitMs = options.waitMs ?? 5000;
    const before = this.tails.get(bundle) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const tail = before.then(() => mine);
    this.tails.set(bundle, tail);

    let timer: unknown;
    const acquired = await Promise.race([
      before.then(() => true),
      new Promise<boolean>((r) => (timer = timers.setTimeout(() => r(false), waitMs))),
    ]);
    timers.clearTimeout(timer);
    try {
      if (!acquired) throw new AdapterError("locked", "Someone else is saving to this bundle. Try again.");
      return await fn();
    } finally {
      release();
      if (this.tails.get(bundle) === tail) this.tails.delete(bundle);
    }
  }
}
