import type { StravaAccount } from "@/server/db/schema";
import type { AppleAccountRepository } from "@/server/repositories/apple-account-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { StravaClient } from "@/server/strava/strava-client";

import type { ConquestService } from "./conquest-service";
import type { StravaTokenService } from "./strava-token-service";
import type { ZoneService } from "./zone-service";

type RevokeDependencies = {
  strava: Pick<StravaClient, "deauthorize">;
  tokens: Pick<StravaTokenService, "getValidAccessToken">;
  reportError: (message: string, error: unknown) => void;
};

type ForgetDependencies = {
  accounts: Pick<StravaAccountRepository, "unlink">;
  coverage: Pick<CoverageRepository, "refreshCityCoverage">;
  conquest?: Pick<ConquestService, "refreshForUser">;
  zones?: Pick<ZoneService, "refreshForUser">;
};

type Dependencies = RevokeDependencies &
  ForgetDependencies & {
    accounts: Pick<StravaAccountRepository, "findByUserId">;
    appleAccounts: Pick<AppleAccountRepository, "findByUserId">;
  };

/** `only_sign_in`: without Apple, nothing would open this account again. */
export type StravaDisconnectOutcome = "disconnected" | "only_sign_in";

export type StravaDisconnectService = {
  /** Takes Strava, and every run imported from it, off an account that also opens with Apple. */
  disconnect: (userId: string) => Promise<StravaDisconnectOutcome>;
};

/** Never blocked by Strava: the athlete can still revoke access from Strava's own settings. */
export async function revokeStravaAccess(
  { strava, tokens, reportError }: RevokeDependencies,
  account: StravaAccount,
): Promise<void> {
  try {
    await strava.deauthorize(await tokens.getValidAccessToken(account));
  } catch (error) {
    reportError("Strava access not revoked", error);
  }
}

/** Forgets the athlete and what came from Strava, then recounts what the runner still covers. */
export async function forgetStrava(
  { accounts, coverage, conquest, zones }: ForgetDependencies,
  { athleteId, userId }: Pick<StravaAccount, "athleteId" | "userId">,
): Promise<void> {
  await accounts.unlink(athleteId);
  await coverage.refreshCityCoverage({ userId });
  await conquest?.refreshForUser(userId);
  await zones?.refreshForUser(userId);
}

export function createStravaDisconnectService(dependencies: Dependencies): StravaDisconnectService {
  const { accounts, appleAccounts } = dependencies;
  return {
    async disconnect(userId) {
      const account = await accounts.findByUserId(userId);
      if (!account) return "disconnected";
      if (!(await appleAccounts.findByUserId(userId))) return "only_sign_in";
      await revokeStravaAccess(dependencies, account);
      await forgetStrava(dependencies, account);
      return "disconnected";
    },
  };
}
