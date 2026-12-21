// @vitest-environment node
import { createHash } from "node:crypto";

import { createLocalJWKSet, exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { APPLE_CLIENT_ID, createAppleIdentity, type AppleCredentials } from "./apple-identity";

const nonce = "a-nonce-of-this-sign-in";

describe("createAppleIdentity", () => {
  let signingKey: CryptoKey;
  let keys: ReturnType<typeof createLocalJWKSet>;
  let credentials: AppleCredentials;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    signingKey = pair.privateKey;
    keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "apple", alg: "RS256" }] });
    const { privateKey } = await generateKeyPair("ES256", { extractable: true });
    credentials = { keyId: "KEY1234567", teamId: "TEAM123456", privateKey: await exportPKCS8(privateKey) };
  });

  function token({
    audience = APPLE_CLIENT_ID,
    issuer = "https://appleid.apple.com",
    expires = "10m",
    key = signingKey,
  } = {}) {
    return new SignJWT({ nonce: createHash("sha256").update(nonce).digest("hex") })
      .setProtectedHeader({ alg: "RS256", kid: "apple" })
      .setSubject("apple-1")
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(expires)
      .sign(key);
  }

  it("reads the subject of a token Apple signed for this app and this sign-in", async () => {
    const apple = createAppleIdentity({ fetch: vi.fn(), keys });

    expect(await apple.verifySubject(await token(), nonce)).toBe("apple-1");
  });

  it("refuses a replayed, foreign, expired or forged token", async () => {
    const apple = createAppleIdentity({ fetch: vi.fn(), keys });
    const forged = (await generateKeyPair("RS256")).privateKey;

    expect(await apple.verifySubject(await token(), "another-nonce-entirely")).toBeNull();
    expect(await apple.verifySubject(await token({ audience: "com.other.app" }), nonce)).toBeNull();
    expect(await apple.verifySubject(await token({ issuer: "https://evil.test" }), nonce)).toBeNull();
    expect(await apple.verifySubject(await token({ expires: "-1m" }), nonce)).toBeNull();
    expect(await apple.verifySubject(await token({ key: forged }), nonce)).toBeNull();
    expect(await apple.verifySubject("not a token", nonce)).toBeNull();
  });

  it("does not call an outage of Apple's keys a bad token", async () => {
    const apple = createAppleIdentity({ fetch: vi.fn(), keys: () => Promise.reject(new TypeError("fetch failed")) });

    await expect(apple.verifySubject(await token(), nonce)).rejects.toThrow("fetch failed");
  });

  it("exchanges the code and revokes with the signing key, and does neither without one", async () => {
    const fetch = vi.fn(async (...request: Parameters<typeof globalThis.fetch>) => {
      void request;
      return Response.json({ refresh_token: "refresh" });
    });
    const apple = createAppleIdentity({ fetch, keys, credentials });

    expect(await apple.exchangeCode("code")).toBe("refresh");
    await apple.revoke("refresh");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://appleid.apple.com/auth/token",
      "https://appleid.apple.com/auth/revoke",
    ]);

    const without = createAppleIdentity({ fetch, keys });
    expect(await without.exchangeCode("code")).toBeNull();
    await without.revoke("refresh");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("signs in without a revocation token when Apple refuses the code", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const apple = createAppleIdentity({ fetch: async () => new Response(null, { status: 400 }), keys, credentials });

    expect(await apple.exchangeCode("code")).toBeNull();
  });
});
