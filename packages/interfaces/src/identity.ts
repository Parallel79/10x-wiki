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
  /**
   * What the connection making the call may reach, as the person chose when
   * connecting it (FIX-PLAN F3). Set by core from the session; absent for the
   * web app, which acts with the person's whole role. Adapters ignore it.
   */
  readonly reach?: Reach;
  /**
   * The connection making the call, when its reach is kept in the member
   * registry (D139): the id the host lists and ends it by. Set by core from
   * the session; absent for the web app. Adapters ignore it.
   */
  readonly connection?: string;
}

/** One session: an AI app's connection, a web app sign-in (F4), or an Obsidian device (plugin spec S-4). */
export interface SessionInfo {
  readonly id: string;
  readonly kind: "app" | "web" | "device";
  /** The name the app gave itself: not verified. */
  readonly app: string;
  /** Where its access goes: the redirect address's host. */
  readonly host: string;
  /** ISO 8601. */
  readonly created: string;
  /** ISO 8601, or null if it has no end. */
  readonly expires: string | null;
  /** What it may reach, for an AI app's connection made since F3, or a device; null otherwise. */
  readonly reach: Reach | null;
}

/** A connection's scope: the bundles it may read and change. Never more than the person's own role. */
export interface Reach {
  /** "all" includes bundles the person is added to later. */
  readonly read: "all" | readonly string[];
  /** Changing a bundle includes reading it. */
  readonly write: "all" | readonly string[];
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

/** What the provider sent to our callback after signing out: at most one of these is set. */
export interface SignOutReturn {
  readonly error: string | null;
  readonly code: string | null;
}

/** After signing out: the provider remembers nobody in this browser, or still does. */
export type SignOutAnswer = "signed_out" | "remembered";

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
   * Optional (D44, PAR-105). Where to send the browser to end the person's
   * session with the provider itself, so the next sign-in proves the email
   * again. Signing out of our app alone leaves that session, and a shared
   * computer would sign the next person straight back in. It comes back to
   * our callback with our `state`, and never signs anyone in. Absent when
   * the provider keeps no sign-in session of its own.
   */
  signOutUrl?(start: SignInStart): string;

  /**
   * With signOutUrl: what the provider said when it came back. Null if this
   * isn't an answer to that question, so nothing is known.
   */
  signOutAnswer?(answer: SignOutReturn): SignOutAnswer | null;

  /** Rebuilds the principal from what a session stored; null if it is not a valid record. */
  principal(sessionRecord: unknown): Principal | null;

  /** Ends every session the person holds with this install. Returns how many ended. */
  revoke(principal: Principal): Promise<number>;

  /**
   * Optional (FIX-PLAN F4). The sessions kept under a member id: AI
   * connections and web sign-ins, newest first. Core decides who may see
   * whose; this only lists.
   */
  listSessions?(owner: string): Promise<SessionInfo[]>;

  /** Optional (F4). Ends one session kept under this member id. Returns whether there was one. */
  endSession?(owner: string, session: string): Promise<boolean>;

  /**
   * The credential storage should use for this person, or null when the
   * backend acts with the install's own access (Artifacts). Drive returns the
   * person's own token.
   */
  storageCredential(principal: Principal): Promise<StorageCredential | null>;
}
