/**
 * Core layer (spec 2.1). May import only @10x-wiki/interfaces and its own
 * files. Enforced by scripts/check-layers.mjs, which runs before every build.
 */
export { ping, type PingResult } from "./ping";
