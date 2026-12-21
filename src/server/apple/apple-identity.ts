import { createHash } from "node:crypto";

import { createRemoteJWKSet, errors, importPKCS8, jwtVerify, SignJWT, type JWTVerifyGetKey } from "jose";
import { z } from "zod";

const APPLE_ORIGIN = "https://appleid.apple.com";
/** The iOS app's bundle id: Apple names it as the audience of the tokens it gives the app. */
export const APPLE_CLIENT_ID = "run.cityfil.app";
const CLIENT_SECRET_LIFETIME = "5m";

export type AppleCredentials = { keyId: string; teamId: string; privateKey: string };

export type AppleIdentity = {
  /** The Apple account's stable id for this app, or null when the token is not Apple's, not ours or not this sign-in's. */
  verifySubject: (identityToken: string, rawNonce: string) => Promise<string | null>;
  /**
   * Trades the sign-in's one-time code for the refresh token Apple asks to revoke when the account is deleted.
   * Null without a signing key, or when Apple refuses: signing in never depends on it.
   */
  exchangeCode: (authorizationCode: string) => Promise<string | null>;
  revoke: (refreshToken: string) => Promise<void>;
};

type Dependencies = {
  fetch: typeof fetch;
  /** Absent: sign-in works, but Apple's side of a deleted account stays until the runner removes it. */
  credentials?: AppleCredentials;
  /** Apple's public keys; replaced in tests. */
  keys?: JWTVerifyGetKey;
};

const tokenResponseSchema = z.object({ refresh_token: z.string().min(1) });

export function createAppleIdentity({
  fetch: fetchImpl,
  credentials,
  keys = createRemoteJWKSet(new URL(`${APPLE_ORIGIN}/auth/keys`)),
}: Dependencies): AppleIdentity {
  async function post(path: string, fields: Record<string, string>, { keyId, teamId, privateKey }: AppleCredentials) {
    const clientSecret = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: keyId })
      .setIssuer(teamId)
      .setSubject(APPLE_CLIENT_ID)
      .setAudience(APPLE_ORIGIN)
      .setIssuedAt()
      .setExpirationTime(CLIENT_SECRET_LIFETIME)
      .sign(await importPKCS8(privateKey, "ES256"));
    const response = await fetchImpl(`${APPLE_ORIGIN}${path}`, {
      method: "POST",
      body: new URLSearchParams({ client_id: APPLE_CLIENT_ID, client_secret: clientSecret, ...fields }),
    });
    if (!response.ok) throw new Error(`Apple answered ${response.status} on ${path}`);
    return response;
  }

  return {
    async verifySubject(identityToken, rawNonce) {
      try {
        const { payload } = await jwtVerify(identityToken, keys, {
          issuer: APPLE_ORIGIN,
          audience: APPLE_CLIENT_ID,
          algorithms: ["RS256"],
        });
        // The app sends Apple the nonce's hash and us the nonce: a token caught elsewhere cannot be replayed here.
        const expected = createHash("sha256").update(rawNonce).digest("hex");
        return payload.nonce === expected && payload.sub ? payload.sub : null;
      } catch (error) {
        // Unreachable keys are an outage, not a bad token: the runner is told to try again.
        const isOutage =
          !(error instanceof errors.JOSEError) || ["ERR_JWKS_TIMEOUT", "ERR_JOSE_GENERIC"].includes(error.code);
        if (isOutage) throw error;
        return null;
      }
    },

    async exchangeCode(authorizationCode) {
      if (!credentials) return null;
      try {
        const response = await post(
          "/auth/token",
          { grant_type: "authorization_code", code: authorizationCode },
          credentials,
        );
        return tokenResponseSchema.parse(await response.json()).refresh_token;
      } catch (error) {
        console.error("Apple authorization code not exchanged", error);
        return null;
      }
    },

    async revoke(refreshToken) {
      if (!credentials) return;
      await post("/auth/revoke", { token: refreshToken, token_type_hint: "refresh_token" }, credentials);
    },
  };
}
