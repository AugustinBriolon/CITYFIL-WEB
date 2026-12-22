import type { AppleIdentity } from "@/server/apple/apple-identity";
import type { TokenCipher } from "@/server/crypto/token-cipher";
import type { AppleAccountRepository } from "@/server/repositories/apple-account-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { UserRepository } from "@/server/repositories/user-repository";
import type { StravaClient } from "@/server/strava/strava-client";

import { revokeStravaAccess } from "./strava-disconnect-service";
import type { StravaTokenService } from "./strava-token-service";

export type AccountDeletionService = {
  /** Revokes Strava and Apple access, then permanently deletes the user and every run (database cascade). */
  deleteAccount: (userId: string) => Promise<void>;
};

type Dependencies = {
  users: UserRepository;
  accounts: StravaAccountRepository;
  appleAccounts: Pick<AppleAccountRepository, "findByUserId">;
  apple: Pick<AppleIdentity, "revoke">;
  cipher: Pick<TokenCipher, "decrypt">;
  strava: StravaClient;
  tokens: StravaTokenService;
  reportError: (message: string, error: unknown) => void;
};

export function createAccountDeletionService({
  users,
  accounts,
  appleAccounts,
  apple,
  cipher,
  strava,
  tokens,
  reportError,
}: Dependencies): AccountDeletionService {
  async function revokeStrava(userId: string) {
    const account = await accounts.findByUserId(userId);
    if (account) await revokeStravaAccess({ strava, tokens, reportError }, account);
  }

  async function revokeAppleAccess(userId: string) {
    const account = await appleAccounts.findByUserId(userId);
    if (!account?.refreshTokenEncrypted) return;
    try {
      await apple.revoke(cipher.decrypt(account.refreshTokenEncrypted));
    } catch (error) {
      reportError("Apple sign-in not revoked during account deletion", error);
    }
  }

  return {
    async deleteAccount(userId) {
      await Promise.all([revokeStrava(userId), revokeAppleAccess(userId)]);
      await users.delete(userId);
    },
  };
}
