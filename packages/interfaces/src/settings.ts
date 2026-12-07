/**
 * Settings interface (spec 2.2; D75): a few install-wide values that people
 * choose, such as what the install calls a bundle.
 *
 * Adapters store and answer. Who may change a setting, which keys exist and
 * what a valid value is are core's job. Reads must be strongly consistent: a
 * change is seen by the next request.
 */
import type { CallContext } from "./identity";

export interface Settings {
  /** Every setting that has been set, by key. Unset keys are absent. */
  all(ctx: CallContext): Promise<Readonly<Record<string, string>>>;
  /** Sets one setting, or with null removes it (back to core's default). */
  set(ctx: CallContext, key: string, value: string | null): Promise<void>;
}
