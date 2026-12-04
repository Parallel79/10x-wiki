export interface PingResult {
  ok: true;
  service: "10x-wiki";
  version: string;
}

/**
 * Liveness check. Touches no bundle and needs no principal, so it is the one
 * call exempt from design rule 11.1.
 */
export function ping(version: string): PingResult {
  return { ok: true, service: "10x-wiki", version };
}
