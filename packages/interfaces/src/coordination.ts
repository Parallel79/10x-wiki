/**
 * Coordination interface (spec 2.2, 6; design rule 11.4): one writer per
 * bundle at a time.
 */
import type { BundleId } from "./common";

export interface LockOptions {
  /** Give up with AdapterError "locked" after this long. Default: adapter's choice, a few seconds. */
  readonly waitMs?: number;
}

export interface Coordination {
  /**
   * Runs fn while holding the bundle's lock. Calls for the same bundle never
   * overlap; different bundles do not wait for each other. The lock is
   * released when fn settles, including when it throws.
   */
  withBundleLock<T>(bundle: BundleId, fn: () => Promise<T>, options?: LockOptions): Promise<T>;
}
