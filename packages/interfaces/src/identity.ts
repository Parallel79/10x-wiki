/**
 * Identity interface (spec 2.2, 5): who is this person?
 *
 * Our server is always the OAuth server to AI clients. The identity provider
 * behind it only proves who someone is. Whether they get anything is decided
 * by Permissions, never here.
 */

/** Passed into every call (design rule 11.1). */
export interface Principal {
  readonly type: "person";
  /** Opaque and stable within an install. Core never parses it. */
  readonly id: string;
  /** Lower-cased, as proven by the identity provider. */
  readonly email: string;
}

/** Step 1 of sign-in: where to send the person's browser. */
export interface SignInStart {
  /** Our callback address, registered with the provider. */
  readonly redirectUri: string;
  /** Opaque value the provider must send back unchanged. */
  readonly state: string;
  /** PKCE S256 challenge; the verifier stays on our server. */
  readonly codeChallenge: string;
}

/** Step 2 of sign-in: what came back to our callback. */
export interface SignInCallback {
  readonly code: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
}

/** A credential the storage backend should act with on someone's behalf. */
export interface StorageCredential {
  readonly kind: string;
  readonly value: string;
  /** Unix seconds. */
  readonly expiresAt?: number;
}

/**
 * Who is calling, and the credential to act with. Passed to every Storage,
 * Search and Permissions call (D26). Backends with no service identity of
 * their own (Drive) act as the caller with it; the rest ignore it (null).
 */
export interface CallContext {
  readonly principal: Principal;
  readonly credential: StorageCredential | null;
}

export type IdentityFailure =
  | "upstream_error" // the provider refused or failed
  | "invalid_token" // bad signature, wrong issuer or audience, malformed
  | "expired" // token outside its validity window
  | "no_email"; // token proves no usable email

export class IdentityError extends Error {
  constructor(
    readonly failure: IdentityFailure,
    message: string,
  ) {
    super(message);
    this.name = "IdentityError";
  }
}

export interface Identity {
  /** For example "cloudflare-access" or "google". */
  readonly provider: string;

  /** signIn, step 1. */
  signInUrl(start: SignInStart): string;

  /** signIn, step 2. Proves who the person is, or throws IdentityError. */
  completeSignIn(callback: SignInCallback): Promise<Principal>;

  /**
   * Optional (D44). Where to send the browser to end the person's session
   * with the provider itself, so the next sign-in proves the email again.
   * Signing out of our app alone leaves that session, and a shared computer
   * would sign the next person straight back in. `returnTo` is a full
   * address on our site to come back to. Absent when the provider keeps no
   * sign-in session of its own.
   */
  signOutUrl?(returnTo: string): string;

  /** Rebuilds the principal from what a session stored; null if it is not a valid record. */
  principal(sessionRecord: unknown): Principal | null;

  /** Ends every session the person holds with this install. Returns how many ended. */
  revoke(principal: Principal): Promise<number>;

  /**
   * The credential storage should use for this person, or null when the
   * backend acts with the install's own access (Artifacts). Drive returns the
   * person's own token.
   */
  storageCredential(principal: Principal): Promise<StorageCredential | null>;
}
