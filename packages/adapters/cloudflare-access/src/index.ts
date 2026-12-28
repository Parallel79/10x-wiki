/**
 * Identity adapter: Cloudflare Access as the upstream identity provider
 * (spec 5), through an Access for SaaS OIDC application with one-time PIN.
 *
 * Access proves the email. It decides nothing else: membership is ours.
 * Our own sessions (OAuth grants) live in the host, which hands us
 * `endSessions` so revoke() can end them.
 */
import { createRemoteJWKSet, customFetch, errors, jwtVerify, type JWTPayload } from "jose";
import {
  IdentityError,
  type Identity,
  type Principal,
  type SignInCallback,
  type SignInStart,
  type SignOutAnswer,
  type SignOutReturn,
} from "@10x-wiki/interfaces";

export interface AccessIdentityConfig {
  /**
   * The application's issuer, shown in the Access dashboard:
   * https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client-id>
   */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Ends every session the person holds with this install. */
  endSessions: (principal: Principal) => Promise<number>;
  /** For tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
}

const SCOPES = "openid email";
const CLOCK_TOLERANCE_SECONDS = 30;

// One key set per issuer per isolate, so keys are cached between sign-ins.
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export function createAccessIdentity(config: AccessIdentityConfig): Identity {
  const issuer = config.issuer.replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+\.cloudflareaccess\.com\/cdn-cgi\/access\/sso\/oidc\/[^/]+$/.test(issuer)) {
    throw new TypeError("ACCESS_ISSUER must be the Access for SaaS OIDC issuer URL");
  }
  const doFetch = config.fetch ?? fetch;
  const keyKey = `${issuer}|${config.fetch ? "custom" : "global"}`;
  let keys = config.fetch ? undefined : keySets.get(keyKey);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/jwks`), {
      [customFetch]: (url, init) => doFetch(url, init),
    });
    if (!config.fetch) keySets.set(keyKey, keys);
  }
  const jwks = keys;

  const teamDomain = new URL(issuer).origin;

  const signInUrl = ({ redirectUri, state, codeChallenge }: SignInStart): URL => {
    const url = new URL(`${issuer}/authorization`);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: config.clientId,
      redirect_uri: redirectUri,
      scope: SCOPES,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }).toString();
    return url;
  };

  return {
    provider: "cloudflare-access",

    signInUrl: (start) => signInUrl(start).toString(),

    /**
     * Access's logout sends people on only to addresses it manages, and
     * refuses ours ("400 Invalid redirect URL", D45). It does accept its own
     * team domain, where our sign-in starts. With prompt=none (OpenID
     * Connect) that address asks nothing of the person: it comes back to our
     * callback saying whether anyone is signed in. Access answers it, but
     * its docs don't mention it, so docs/testing/manual-checks.md tries it
     * before each release.
     */
    signOutUrl(start: SignInStart): string {
      const next = signInUrl(start);
      next.searchParams.set("prompt", "none");
      const url = new URL(`${teamDomain}/cdn-cgi/access/logout`);
      url.searchParams.set("returnTo", next.toString());
      return url.toString();
    },

    signOutAnswer({ error, code }: SignOutReturn): SignOutAnswer | null {
      if (code !== null) return null;
      if (error === "login_required") return "signed_out";
      // A session Access keeps for another app or login method, not usable for ours.
      if (error === "interaction_required") return "remembered";
      return null;
    },

    async completeSignIn({ code, codeVerifier, redirectUri }: SignInCallback): Promise<Principal> {
      let response: Response;
      try {
        response = await doFetch(`${issuer}/token`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            code_verifier: codeVerifier,
          }),
        });
      } catch {
        throw new IdentityError("upstream_error", "Cloudflare Access could not be reached.");
      }
      if (!response.ok) {
        throw new IdentityError("upstream_error", `Cloudflare Access refused the sign-in (HTTP ${response.status}).`);
      }
      const body = (await response.json().catch(() => null)) as { id_token?: unknown } | null;
      if (typeof body?.id_token !== "string") {
        throw new IdentityError("upstream_error", "Cloudflare Access returned no id_token.");
      }
      return principalFromIdToken(await verify(body.id_token));
    },

    principal(record: unknown): Principal | null {
      if (!record || typeof record !== "object") return null;
      const { type, id, email } = record as Record<string, unknown>;
      if (type !== "person" || typeof email !== "string" || id !== email) return null;
      return normaliseEmail(email) === email ? { type, id, email } : null;
    },

    revoke: (principal) => config.endSessions(principal),

    // Artifacts acts with the install's own access; no per-person credential.
    storageCredential: async () => null,
  };

  async function verify(idToken: string): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(idToken, jwks, {
        issuer,
        audience: config.clientId,
        algorithms: ["RS256"],
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        requiredClaims: ["sub", "exp", "iat"],
      });
      return payload;
    } catch (error) {
      if (error instanceof errors.JWTExpired) throw new IdentityError("expired", "The sign-in has expired. Try again.");
      if (error instanceof errors.JWTClaimValidationFailed && error.claim === "nbf") {
        throw new IdentityError("expired", "The sign-in is not valid yet. Check the server clock.");
      }
      if (error instanceof errors.JOSEError) throw new IdentityError("invalid_token", "The sign-in could not be verified.");
      throw new IdentityError("upstream_error", "Cloudflare Access keys could not be loaded.");
    }
  }
}

function principalFromIdToken(payload: JWTPayload): Principal {
  const raw = payload["email"];
  const email = typeof raw === "string" ? normaliseEmail(raw) : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new IdentityError("no_email", "Cloudflare Access did not prove an email address.");
  }
  return { type: "person", id: email, email };
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}
