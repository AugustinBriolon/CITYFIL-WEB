import { createHash, timingSafeEqual } from "node:crypto";

import { SignJWT, jwtVerify } from "jose";

const MOBILE_TOKEN_TYP = "cityfil-mobile";
const MOBILE_TOKEN_TTL = "30d";
const OAUTH_STATE_TYP = "cityfil-mobile-oauth";
const HANDOFF_TYP = "cityfil-mobile-handoff";
const STRAVA_LINK_TYP = "cityfil-mobile-strava-link";

export type MobileSessionClaims = {
  /** Internal Cityfil user id. */
  sub: string;
  issuedAt: Date;
};

/** True for a session issued before the runner was signed out everywhere (ADR 0050). */
export function isSessionRevoked(issuedAt: Date, sessionsValidFrom: Date | null): boolean {
  return sessionsValidFrom != null && issuedAt < sessionsValidFrom;
}

function secretKey(authSecret: string): Uint8Array {
  return new TextEncoder().encode(authSecret);
}

export async function signMobileSessionToken(userId: string, authSecret: string): Promise<string> {
  return new SignJWT({ typ: MOBILE_TOKEN_TYP })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(MOBILE_TOKEN_TTL)
    .sign(secretKey(authSecret));
}

export async function verifyMobileSessionToken(token: string, authSecret: string): Promise<MobileSessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(authSecret), { algorithms: ["HS256"] });
    if (payload.typ !== MOBILE_TOKEN_TYP || typeof payload.sub !== "string" || payload.sub.length === 0) {
      return null;
    }
    if (typeof payload.iat !== "number") return null;
    return { sub: payload.sub, issuedAt: new Date(payload.iat * 1000) };
  } catch {
    return null;
  }
}

/** PKCE (RFC 7636) S256 challenge: base64url(SHA-256(verifier)). */
export const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;

export function codeChallengeFor(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

/**
 * Short-lived state for the Strava → mobile OAuth round-trip, carrying the app's PKCE challenge, and whether a
 * signed-in runner is adding Strava to their account rather than signing in with it.
 */
export async function signMobileOAuthState(authSecret: string, codeChallenge: string, link = false): Promise<string> {
  return new SignJWT({ typ: OAUTH_STATE_TYP, codeChallenge, link })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(secretKey(authSecret));
}

export async function verifyMobileOAuthState(
  state: string,
  authSecret: string,
): Promise<{ codeChallenge: string; link: boolean } | null> {
  try {
    const { payload } = await jwtVerify(state, secretKey(authSecret), { algorithms: ["HS256"] });
    if (payload.typ !== OAUTH_STATE_TYP || typeof payload.codeChallenge !== "string") return null;
    return CODE_CHALLENGE_PATTERN.test(payload.codeChallenge)
      ? { codeChallenge: payload.codeChallenge, link: payload.link === true }
      : null;
  } catch {
    return null;
  }
}

/**
 * The callback hands this, not a session, to the cityfil:// redirect: any app can claim that scheme,
 * so the code is only worth a session together with the verifier the initiating app kept.
 */
export async function signMobileHandoffCode(
  userId: string,
  codeChallenge: string,
  authSecret: string,
): Promise<string> {
  return new SignJWT({ typ: HANDOFF_TYP, codeChallenge })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("2m")
    .sign(secretKey(authSecret));
}

function matchesChallenge(codeChallenge: string, codeVerifier: string): boolean {
  const expected = Buffer.from(codeChallenge);
  const actual = Buffer.from(codeChallengeFor(codeVerifier));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Returns the user id when the code is fresh and the verifier matches its challenge. */
export async function redeemMobileHandoffCode(
  code: string,
  codeVerifier: string,
  authSecret: string,
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(code, secretKey(authSecret), { algorithms: ["HS256"] });
    if (payload.typ !== HANDOFF_TYP || typeof payload.sub !== "string" || typeof payload.codeChallenge !== "string") {
      return null;
    }
    return matchesChallenge(payload.codeChallenge, codeVerifier) ? payload.sub : null;
  } catch {
    return null;
  }
}

/**
 * Wraps Strava's own authorization code, still unused, for the app that started the link. Nothing is linked in the
 * browser: a link prepared by someone else and opened by a runner would otherwise add that runner's Strava to the
 * other person's account. Only the app holding both the verifier and the session finishes it.
 */
export async function signStravaLinkCode(
  stravaCode: string,
  codeChallenge: string,
  authSecret: string,
): Promise<string> {
  return new SignJWT({ typ: STRAVA_LINK_TYP, codeChallenge, stravaCode })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("2m")
    .sign(secretKey(authSecret));
}

/** Returns Strava's authorization code when the wrapper is fresh and the verifier matches its challenge. */
export async function redeemStravaLinkCode(
  code: string,
  codeVerifier: string,
  authSecret: string,
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(code, secretKey(authSecret), { algorithms: ["HS256"] });
    if (
      payload.typ !== STRAVA_LINK_TYP ||
      typeof payload.stravaCode !== "string" ||
      typeof payload.codeChallenge !== "string"
    ) {
      return null;
    }
    return matchesChallenge(payload.codeChallenge, codeVerifier) ? payload.stravaCode : null;
  } catch {
    return null;
  }
}
