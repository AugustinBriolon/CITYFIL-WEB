import type { TokenCipher } from "@/server/crypto/token-cipher";
import type { StravaAccount } from "@/server/db/schema";
import type { StravaAccountRepository, StravaTokens } from "@/server/repositories/strava-account-repository";
import { StravaApiError, type StravaClient } from "@/server/strava/strava-client";

// Refresh slightly before expiry so a token never dies mid-sync.
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

export type PlainStravaTokens = {
  accessToken: string;
  refreshToken: string;
  expiresAtEpochSeconds: number;
};

export type StravaTokenService = {
  encrypt: (tokens: PlainStravaTokens) => StravaTokens;
  getValidAccessToken: (account: StravaAccount) => Promise<string>;
  isAuthorizationRevoked: (account: StravaAccount) => Promise<boolean>;
};

type Dependencies = {
  accounts: StravaAccountRepository;
  strava: StravaClient;
  cipher: TokenCipher;
  now: () => Date;
};

export function createStravaTokenService({ accounts, strava, cipher, now }: Dependencies): StravaTokenService {
  function encrypt({ accessToken, refreshToken, expiresAtEpochSeconds }: PlainStravaTokens): StravaTokens {
    return {
      accessTokenEncrypted: cipher.encrypt(accessToken),
      refreshTokenEncrypted: cipher.encrypt(refreshToken),
      tokenExpiresAt: new Date(expiresAtEpochSeconds * 1000),
    };
  }

  // Under the row lock and with the newest stored refresh token, so a concurrent refresh can never make
  // this one fail with a token it already rotated (a 4xx here would otherwise read as a revocation).
  async function refresh(account: StravaAccount): Promise<string> {
    let accessToken: string | undefined;
    await accounts.rotateTokens(account.athleteId, async (current) => {
      const response = await strava.refreshAccessToken(cipher.decrypt(current.refreshTokenEncrypted));
      accessToken = response.access_token;
      return encrypt({
        accessToken: response.access_token,
        refreshToken: response.refresh_token,
        expiresAtEpochSeconds: response.expires_at,
      });
    });
    if (accessToken === undefined) throw new Error(`Strava account ${account.athleteId} is no longer linked`);
    return accessToken;
  }

  return {
    encrypt,

    async getValidAccessToken(account) {
      const isFresh = account.tokenExpiresAt.getTime() - now().getTime() > EXPIRY_MARGIN_MS;
      return isFresh ? cipher.decrypt(account.accessTokenEncrypted) : refresh(account);
    },

    // Webhooks are unsigned: confirm revocation with Strava before acting on it. Any other refusal is thrown, since
    // the caller deletes accounts on a yes.
    async isAuthorizationRevoked(account) {
      try {
        await refresh(account);
        return false;
      } catch (error) {
        if (error instanceof StravaApiError && error.isAthleteGrantInvalid) return true;
        throw error;
      }
    },
  };
}
