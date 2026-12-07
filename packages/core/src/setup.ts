/**
 * First-run setup (S8): who may set up sign-in, and who becomes the first
 * install admin. The setup page is reachable before anyone can sign in, so
 * it is not guarded by a session; it is guarded by proof of owning the
 * Cloudflare account: a token that can see this very Worker. The host makes
 * the Cloudflare calls and reports what it found; the decision is here.
 */
import { normaliseEmail } from "@10x-wiki/interfaces";
import { Refused } from "./errors";

export interface SetupFacts {
  /** All three sign-in settings are present. */
  readonly configured: boolean;
  /** The pasted token belongs to the Cloudflare account that runs this Worker. */
  readonly tokenOwnsThisWorker: boolean;
  /** Setting it up again on purpose ("repair"), from the setup page. */
  readonly repair: boolean;
}

/**
 * May this request set up sign-in? Only the account owner may, and only on
 * purpose once it is set up. Refused in plain words.
 */
export function decideSetup(f: SetupFacts): void {
  if (!f.tokenOwnsThisWorker) {
    throw new Refused("read_only", "That token can't see this 10x Wiki in Cloudflare. Make the token in the Cloudflare account that runs it, from the link on this page.");
  }
  if (f.configured && !f.repair) {
    throw new Refused("bad_format", "Sign-in is already set up. To set it up again, choose Repair sign-in.");
  }
}

/** The first install admin's email, as the person typed it. */
export function firstAdmin(input: string): string {
  const email = normaliseEmail(input);
  if (!email) throw new Refused("bad_format", "Type the email address you'll sign in with.");
  return email;
}
