/**
 * What an install has done so far, so a re-run skips it and `doctor` can
 * say what's next. ~/.10x-wiki/<name>.json, readable by the person only
 * (0600, in a 0700 folder). Ids, the address, what this install made,
 * timings and the human steps: never a token or a secret, which save()
 * checks before it writes.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { containsSecret, type Secret } from "./secret";

export interface HumanStepRecord {
  readonly id: string;
  readonly at: string;
  doneAt?: string;
}

export interface Waiting {
  readonly id: string;
  readonly title: string;
  readonly say: readonly string[];
  readonly link?: string;
  readonly since: string;
  /** The waiting process, so `doctor` can tell a live wait from an abandoned one. */
  readonly pid?: number;
}

export interface InstallState {
  readonly v: 1;
  readonly name: string;
  accountId?: string;
  accountName?: string;
  subdomain?: string;
  origin?: string;
  kvId?: string;
  appId?: string;
  clientId?: string;
  issuer?: string;
  adminEmail?: string;
  costAcceptedAt?: string;
  deployedVersion?: string;
  /** What this install made, so uninstall removes only that. */
  created: {
    subdomain?: string;
    kv?: string;
    worker?: boolean;
    app?: boolean;
    /** Ids of the One-time PIN method and the policy, if this install made them. */
    otp?: string;
    policy?: string;
  };
  startedAt: string;
  finishedAt?: string;
  connectedAt?: string;
  humanSteps: HumanStepRecord[];
  timings: { step: string; ms: number }[];
  /** Set while the CLI waits for a person; `doctor` reports it as what's next. */
  waiting?: Waiting | null;
}

export const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function stateDir(home: string): string {
  return join(home, ".10x-wiki");
}

export function statePath(home: string, name: string): string {
  if (!NAME.test(name)) throw new Error("bad install name");
  return join(stateDir(home), `${name}.json`);
}

export function newState(name: string, now: Date): InstallState {
  return { v: 1, name, created: {}, startedAt: now.toISOString(), humanSteps: [], timings: [] };
}

export function loadState(home: string, name: string): InstallState | null {
  const path = statePath(home, name);
  if (!existsSync(path)) return null;
  try {
    const s = JSON.parse(readFileSync(path, "utf8")) as InstallState;
    return s && s.v === 1 && s.name === name ? { ...s, created: s.created ?? {}, humanSteps: s.humanSteps ?? [], timings: s.timings ?? [] } : null;
  } catch {
    return null;
  }
}

/** Writes the state; refuses (and writes nothing) if a secret's value is anywhere in it. */
export function saveState(home: string, state: InstallState, secrets: readonly Secret[]): void {
  const text = JSON.stringify(state, null, 2) + "\n";
  if (containsSecret(text, secrets)) throw new Error("Refused to write the install's state: it would have held a secret.");
  const dir = stateDir(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = statePath(home, state.name);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

export function removeState(home: string, name: string): void {
  rmSync(statePath(home, name), { force: true });
}
