import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { UserRepository } from "@/server/repositories/user-repository";
import type { StravaId } from "@/server/strava/strava-types";

import type { PlainStravaTokens, StravaTokenService } from "./strava-token-service";

export type StravaSignIn = {
  athleteId: StravaId;
  displayName: string;
  avatarUrl: string | null;
  tokens: PlainStravaTokens;
};

/** Why a Strava athlete could not join an account: they have their own, or the account has another athlete. */
export type StravaLinkOutcome = "linked" | "taken";

export type AccountLinkingService = {
  /** Returns the internal user id bound to the Strava athlete, creating it on first sign-in. */
  linkStravaAthlete: (signIn: StravaSignIn) => Promise<string>;
  /** Adds Strava to an account opened with Apple. Never moves an athlete from one account to another. */
  linkStravaToUser: (userId: string, signIn: StravaSignIn) => Promise<StravaLinkOutcome>;
};

type Dependencies = {
  users: UserRepository;
  accounts: StravaAccountRepository;
  tokens: StravaTokenService;
  onSignUp: (userId: string) => void;
};

export function createAccountLinkingService({
  users,
  accounts,
  tokens,
  onSignUp,
}: Dependencies): AccountLinkingService {
  return {
    async linkStravaAthlete({ athleteId, displayName, avatarUrl, tokens: plainTokens }) {
      const encryptedTokens = tokens.encrypt(plainTokens);
      const profile = { displayName, avatarUrl };
      const existingAccount = await accounts.findByAthleteId(athleteId);

      if (existingAccount) {
        await accounts.updateTokens(athleteId, encryptedTokens);
        await users.updateProfile(existingAccount.userId, profile);
        return existingAccount.userId;
      }

      const user = await accounts.createWithUser(profile, { athleteId, ...encryptedTokens });
      onSignUp(user.id);
      return user.id;
    },

    async linkStravaToUser(userId, { athleteId, tokens: plainTokens }) {
      const encryptedTokens = tokens.encrypt(plainTokens);
      const existingAccount = await accounts.findByAthleteId(athleteId);
      if (existingAccount) {
        if (existingAccount.userId !== userId) return "taken";
        await accounts.updateTokens(athleteId, encryptedTokens);
        return "linked";
      }
      return (await accounts.createForUser(userId, { athleteId, ...encryptedTokens })) ? "linked" : "taken";
    },
  };
}
