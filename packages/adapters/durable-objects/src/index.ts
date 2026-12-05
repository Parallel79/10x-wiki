/**
 * Durable Object adapters for the per-bundle parts that are not storage:
 * the bundle lock (Coordination) and our own search index (Search). Both
 * are backend-neutral: the Drive adapter will reuse them (DRIVE-FIT).
 */
export { BundleLock, durableCoordination, type LockSettings } from "./lock";
export { SearchIndex, durableSearch } from "./search";
