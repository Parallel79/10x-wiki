/** In-memory Settings (spec 2.3 rule 7; D75). */
import type { CallContext, Settings } from "@10x-wiki/interfaces";

export class MemorySettings implements Settings {
  private values = new Map<string, string>();

  async all(_ctx: CallContext): Promise<Readonly<Record<string, string>>> {
    return Object.fromEntries(this.values);
  }

  async set(_ctx: CallContext, key: string, value: string | null): Promise<void> {
    if (value === null) this.values.delete(key);
    else this.values.set(key, value);
  }
}
