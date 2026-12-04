/**
 * Core layer (spec 2.1). May import only @10x-wiki/interfaces and its own
 * files. Enforced by scripts/check-layers.mjs, which runs before every build.
 */
import type { Identity, Permissions, Principal } from "@10x-wiki/interfaces";
import { ping, type PingResult } from "./ping";
import { admit, authenticate, resume, whoami, type WhoAmI } from "./session";

export { ping, type PingResult } from "./ping";
export { Refused, type RefusalCode, type WhoAmI } from "./session";
export type { Principal } from "@10x-wiki/interfaces";

export interface CoreDeps {
  version: string;
  identity: Identity;
  permissions: Permissions;
}

/** What surfaces may call. Built once per request by the host. */
export interface Core {
  ping(): PingResult;
  admit(principal: Principal): Promise<Principal>;
  resume(sessionRecord: unknown): Promise<Principal>;
  authenticate(sessionRecord: unknown): Promise<Principal>;
  whoami(principal: Principal): WhoAmI;
}

export function createCore(deps: CoreDeps): Core {
  return {
    ping: () => ping(deps.version),
    admit: (principal) => admit(deps, principal),
    resume: (record) => resume(deps, record),
    authenticate: (record) => authenticate(deps, record),
    whoami,
  };
}
