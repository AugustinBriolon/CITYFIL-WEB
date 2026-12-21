import "server-only";

import type { StravaLinkOutcome, StravaSignIn } from "@/server/services/account-linking-service";
import { getServices } from "@/server/services";
import { toAthleteIdentity } from "@/server/strava/strava-profile";

async function exchange(code: string): Promise<StravaSignIn> {
  const tokenResponse = await getServices().strava.exchangeAuthorizationCode(code);
  return {
    ...toAthleteIdentity(tokenResponse.athlete),
    tokens: {
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token,
      expiresAtEpochSeconds: tokenResponse.expires_at,
    },
  };
}

/** Exchanges a Strava authorization code, links the athlete, returns the Cityfil user id. */
export async function linkMobileStravaAthlete(code: string): Promise<string> {
  return getServices().accountLinking.linkStravaAthlete(await exchange(code));
}

/** Exchanges a Strava authorization code and adds the athlete to an account that is already open. */
export async function addStravaToAccount(userId: string, code: string): Promise<StravaLinkOutcome> {
  return getServices().accountLinking.linkStravaToUser(userId, await exchange(code));
}
