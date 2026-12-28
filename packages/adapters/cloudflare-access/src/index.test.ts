import { describe, expect, it, beforeAll } from "vitest";
import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose";
import { IdentityError } from "@10x-wiki/interfaces";
import { createAccessIdentity } from "./index";

const issuer = "https://team.cloudflareaccess.com/cdn-cgi/access/sso/oidc/client-123";
const clientId = "client-123";
const now = () => Math.floor(Date.now() / 1000);

let accessKey: CryptoKey;
let otherKey: CryptoKey;
let jwk: JWK;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  accessKey = pair.privateKey;
  jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  otherKey = (await generateKeyPair("RS256")).privateKey;
});

function idToken(claims: Record<string, unknown> = {}, key = accessKey, header: Record<string, unknown> = {}) {
  return new SignJWT({ email: "Ana@Example.com", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1", ...header })
    .setIssuer(issuer)
    .setAudience(clientId)
    .setSubject("access-sub-1")
    .setIssuedAt(now() - 5)
    .setExpirationTime(now() + 300)
    .sign(key);
}

/** A fake Access: serves the JWKS, and answers the token endpoint with `token`. */
function access(token: () => Promise<Response>) {
  const calls: { url: string; body?: string }[] = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? String(init.body) : undefined });
    if (url === `${issuer}/jwks`) return Response.json({ keys: [jwk] });
    if (url === `${issuer}/token`) return token();
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const identity = createAccessIdentity({
    issuer,
    clientId,
    clientSecret: "test-secret",
    endSessions: async () => 0,
    fetch: fakeFetch,
  });
  return { identity, calls };
}

const respondWith = (idTokenPromise: Promise<string>) => async () =>
  Response.json({ access_token: "at", id_token: await idTokenPromise, token_type: "Bearer" });

const callback = { code: "c0de", codeVerifier: "v".repeat(43), redirectUri: "https://wiki.test/callback" };

async function failure(attempt: Promise<unknown>): Promise<string> {
  const error = await attempt.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(IdentityError);
  return (error as IdentityError).failure;
}

describe("Cloudflare Access sign-in", () => {
  it("builds an authorization URL with PKCE and our state", () => {
    const { identity } = access(respondWith(idToken()));
    const url = new URL(identity.signInUrl({ redirectUri: callback.redirectUri, state: "st", codeChallenge: "ch" }));
    expect(url.origin + url.pathname).toBe(`${issuer}/authorization`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: clientId,
      redirect_uri: callback.redirectUri,
      scope: "openid email",
      state: "st",
      code_challenge: "ch",
      code_challenge_method: "S256",
    });
  });

  it("signs out through Access's own logout, then asks our sign-in address whether anyone is signed in (PAR-105)", () => {
    const { identity } = access(respondWith(idToken()));
    const start = { redirectUri: callback.redirectUri, state: "s t&x=1", codeChallenge: "ch" };
    const logout = new URL(identity.signOutUrl!(start));
    expect(logout.origin + logout.pathname).toBe("https://team.cloudflareaccess.com/cdn-cgi/access/logout");
    expect([...logout.searchParams.keys()]).toEqual(["returnTo"]);
    // Access sends people on only to its own team domain (D45), which is where our sign-in starts.
    const next = new URL(logout.searchParams.get("returnTo")!);
    expect(next.origin + next.pathname).toBe(`${issuer}/authorization`);
    expect(Object.fromEntries(next.searchParams)).toEqual({ ...Object.fromEntries(new URL(identity.signInUrl(start)).searchParams), prompt: "none" });
    expect(next.searchParams.get("state")).toBe(start.state);
    expect(new URL(identity.signInUrl(start)).searchParams.has("prompt")).toBe(false);
  });

  it.each([
    ["error=login_required&state=s", "signed_out"],
    ["error=interaction_required&error_description=Access%20denied&state=s", "remembered"],
    ["code=abc&state=s", null],
    ["error=access_denied&state=s", null],
    ["error=login_required&code=abc", null],
    ["error=LOGIN_REQUIRED", null],
    ["", null],
  ])("reads what came back after signing out: %s", (query, answer) => {
    const { identity } = access(respondWith(idToken()));
    const q = new URLSearchParams(query);
    expect(identity.signOutAnswer!({ error: q.get("error"), code: q.get("code") })).toBe(answer);
  });

  it("exchanges the code and proves a lower-cased email", async () => {
    const { identity, calls } = access(respondWith(idToken()));
    await expect(identity.completeSignIn(callback)).resolves.toEqual({
      type: "person",
      id: "ana@example.com",
      email: "ana@example.com",
    });
    const tokenCall = new URLSearchParams(calls.find((c) => c.url.endsWith("/token"))!.body);
    expect(tokenCall.get("code_verifier")).toBe(callback.codeVerifier);
    expect(tokenCall.get("client_secret")).toBe("test-secret");
  });

  describe("rejected", () => {
    it("a token signed by another key", async () => {
      const { identity } = access(respondWith(idToken({}, otherKey)));
      expect(await failure(identity.completeSignIn(callback))).toBe("invalid_token");
    });

    it("a token from another issuer", async () => {
      const forged = new SignJWT({ email: "ana@example.com" })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer("https://evil.cloudflareaccess.com/cdn-cgi/access/sso/oidc/client-123")
        .setAudience(clientId)
        .setSubject("s")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(accessKey);
      const { identity } = access(respondWith(forged));
      expect(await failure(identity.completeSignIn(callback))).toBe("invalid_token");
    });

    it("a token for another application", async () => {
      const forged = new SignJWT({ email: "ana@example.com" })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer(issuer)
        .setAudience("some-other-app")
        .setSubject("s")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(accessKey);
      const { identity } = access(respondWith(forged));
      expect(await failure(identity.completeSignIn(callback))).toBe("invalid_token");
    });

    it("an unsigned token (alg none)", async () => {
      const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const unsigned = `${b64({ alg: "none" })}.${b64({ iss: issuer, aud: clientId, sub: "s", email: "ana@example.com", iat: now(), exp: now() + 300 })}.`;
      const { identity } = access(respondWith(Promise.resolve(unsigned)));
      expect(await failure(identity.completeSignIn(callback))).toBe("invalid_token");
    });

    it("a token with no email", async () => {
      const { identity } = access(respondWith(idToken({ email: undefined })));
      expect(await failure(identity.completeSignIn(callback))).toBe("no_email");
    });

    it("Access refusing the code", async () => {
      const { identity } = access(async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
      expect(await failure(identity.completeSignIn(callback))).toBe("upstream_error");
    });

    it("Access answering without an id_token", async () => {
      const { identity } = access(async () => Response.json({ access_token: "at" }));
      expect(await failure(identity.completeSignIn(callback))).toBe("upstream_error");
    });

    it("a misconfigured issuer", () => {
      expect(() =>
        createAccessIdentity({ issuer: "https://example.com", clientId, clientSecret: "x", endSessions: async () => 0 }),
      ).toThrow(/ACCESS_ISSUER/);
    });
  });

  describe("expired", () => {
    it("a token past its expiry", async () => {
      const stale = new SignJWT({ email: "ana@example.com" })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer(issuer)
        .setAudience(clientId)
        .setSubject("s")
        .setIssuedAt(now() - 3600)
        .setExpirationTime(now() - 120)
        .sign(accessKey);
      const { identity } = access(respondWith(stale));
      expect(await failure(identity.completeSignIn(callback))).toBe("expired");
    });

    it("a token not valid yet", async () => {
      const { identity } = access(respondWith(idToken({ nbf: now() + 600 })));
      expect(await failure(identity.completeSignIn(callback))).toBe("expired");
    });
  });
});

describe("session records", () => {
  const { identity } = access(async () => new Response("unused"));

  it("round-trips a principal", () => {
    const p = { type: "person", id: "ana@example.com", email: "ana@example.com" } as const;
    expect(identity.principal(p)).toEqual(p);
  });

  it.each([null, "ana", {}, { type: "agent", id: "a@b.c", email: "a@b.c" }, { type: "person", id: "x", email: "a@b.c" }, { type: "person", id: "A@b.c", email: "A@b.c" }])(
    "refuses %j",
    (record) => {
      expect(identity.principal(record)).toBeNull();
    },
  );

  it("needs no storage credential (Artifacts uses the install's access)", async () => {
    await expect(identity.storageCredential({ type: "person", id: "a@b.c", email: "a@b.c" })).resolves.toBeNull();
  });
});
