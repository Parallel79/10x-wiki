/**
 * A secret value (the Cloudflare API token, the Access client secret) that
 * can't be printed by accident: every way of turning it into text gives
 * "[hidden]". The value lives in a WeakMap, so it isn't even a property
 * that JSON.stringify, a spread or a debugger's object view could reach.
 * Only reveal() returns it, and the CLI calls that in exactly two places:
 * the API client's constructor and the body of a secrets call (D76).
 */
const VALUES = new WeakMap<Secret, string>();
const HIDDEN = "[hidden]";

export class Secret {
  constructor(value: string) {
    VALUES.set(this, value);
  }

  reveal(): string {
    return VALUES.get(this) ?? "";
  }

  get length(): number {
    return this.reveal().length;
  }

  toString(): string {
    return HIDDEN;
  }

  toJSON(): string {
    return HIDDEN;
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return HIDDEN;
  }

  [Symbol.toPrimitive](): string {
    return HIDDEN;
  }
}

/** True if `text` holds any of the secrets' values (for the state file and tests). */
export function containsSecret(text: string, secrets: readonly Secret[]): boolean {
  return secrets.some((s) => s.length >= 8 && text.includes(s.reveal()));
}
