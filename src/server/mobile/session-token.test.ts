/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import {
  codeChallengeFor,
  redeemMobileHandoffCode,
  redeemStravaLinkCode,
  signMobileHandoffCode,
  signMobileOAuthState,
  signMobileSessionToken,
  signStravaLinkCode,
  verifyMobileOAuthState,
  isSessionRevoked,
  verifyMobileSessionToken,
} from "./session-token";

const SECRET = "test-auth-secret-at-least-thirty-two-chars!!";

describe("mobile session token", () => {
  it("round-trips a signed session", async () => {
    const token = await signMobileSessionToken("user-42", SECRET);
    await expect(verifyMobileSessionToken(token, SECRET)).resolves.toMatchObject({ sub: "user-42" });
  });

  it("tells when a session was issued, to the second", async () => {
    const before = Date.now();
    const claims = await verifyMobileSessionToken(await signMobileSessionToken("user-42", SECRET), SECRET);

    expect(claims!.issuedAt.getTime()).toBeGreaterThan(before - 1000);
    expect(claims!.issuedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("revokes only sessions issued before the runner was signed out everywhere", () => {
    const signedOutAt = new Date("2026-12-10T12:00:00Z");

    expect(isSessionRevoked(new Date("2026-12-10T11:59:59Z"), signedOutAt)).toBe(true);
    expect(isSessionRevoked(new Date("2026-12-10T12:00:01Z"), signedOutAt)).toBe(false);
    expect(isSessionRevoked(new Date("2026-12-10T11:59:59Z"), null)).toBe(false);
  });

  it("rejects a token signed with another secret", async () => {
    const token = await signMobileSessionToken("user-42", SECRET);
    await expect(verifyMobileSessionToken(token, `${SECRET}-other`)).resolves.toBeNull();
  });

  it("rejects a forged payload", async () => {
    await expect(verifyMobileSessionToken("not.a.jwt", SECRET)).resolves.toBeNull();
  });
});

// Pair computed independently (Python hashlib); the iOS tests pin the same values.
const VERIFIER = "dBjftJeZ4CVP-mJ92K1IP2ybSAlBoNBsd5ccfm5TT4w";
const CHALLENGE = "tMuGwQcXje5_eY0qcXqaQovqN-98RCs4VITSkhJUtWg";

describe("mobile oauth state", () => {
  it("computes the S256 challenge", () => {
    expect(codeChallengeFor(VERIFIER)).toBe(CHALLENGE);
  });

  it("carries the app's challenge through a fresh state", async () => {
    const state = await signMobileOAuthState(SECRET, CHALLENGE);
    await expect(verifyMobileOAuthState(state, SECRET)).resolves.toEqual({ codeChallenge: CHALLENGE, link: false });
  });

  it("remembers that a signed-in runner is adding Strava", async () => {
    const state = await signMobileOAuthState(SECRET, CHALLENGE, true);
    await expect(verifyMobileOAuthState(state, SECRET)).resolves.toEqual({ codeChallenge: CHALLENGE, link: true });
  });

  it("rejects an invalid state", async () => {
    await expect(verifyMobileOAuthState("garbage", SECRET)).resolves.toBeNull();
  });

  it("does not accept a session token as a state", async () => {
    const token = await signMobileSessionToken("user-42", SECRET);
    await expect(verifyMobileOAuthState(token, SECRET)).resolves.toBeNull();
  });
});

describe("mobile handoff code", () => {
  it("redeems only with the verifier that matches the challenge", async () => {
    const code = await signMobileHandoffCode("user-42", CHALLENGE, SECRET);
    await expect(redeemMobileHandoffCode(code, VERIFIER, SECRET)).resolves.toBe("user-42");
  });

  it("refuses an app that intercepted the code without the verifier", async () => {
    const code = await signMobileHandoffCode("user-42", CHALLENGE, SECRET);
    await expect(redeemMobileHandoffCode(code, `${VERIFIER}x`, SECRET)).resolves.toBeNull();
  });

  it("does not accept a session token as a handoff code", async () => {
    const token = await signMobileSessionToken("user-42", SECRET);
    await expect(redeemMobileHandoffCode(token, VERIFIER, SECRET)).resolves.toBeNull();
  });

  it("does not accept a handoff code as a session", async () => {
    const code = await signMobileHandoffCode("user-42", CHALLENGE, SECRET);
    await expect(verifyMobileSessionToken(code, SECRET)).resolves.toBeNull();
  });
});

describe("strava link code", () => {
  it("gives Strava's code back only to the app that holds the verifier", async () => {
    const code = await signStravaLinkCode("strava-code", CHALLENGE, SECRET);
    await expect(redeemStravaLinkCode(code, VERIFIER, SECRET)).resolves.toBe("strava-code");
    await expect(redeemStravaLinkCode(code, `${VERIFIER}x`, SECRET)).resolves.toBeNull();
  });

  it("never opens a session, nor does a sign-in code link an account", async () => {
    const link = await signStravaLinkCode("strava-code", CHALLENGE, SECRET);
    const signIn = await signMobileHandoffCode("user-42", CHALLENGE, SECRET);
    await expect(redeemMobileHandoffCode(link, VERIFIER, SECRET)).resolves.toBeNull();
    await expect(redeemStravaLinkCode(signIn, VERIFIER, SECRET)).resolves.toBeNull();
  });
});
