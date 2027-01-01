import type { AppleIdentity } from "@/server/apple/apple-identity";
import type { TokenCipher } from "@/server/crypto/token-cipher";
import type { AppleAccountRepository } from "@/server/repositories/apple-account-repository";

export type AppleSignIn = {
  identityToken: string;
  nonce: string;
  authorizationCode: string;
  /** Apple gives the name on the very first consent only, and only if the runner shares it. */
  displayName?: string;
};

export type AppleSignInService = {
  /** The user this Apple account opens, created on first sign-in; null when the token is not valid. */
  signIn: (request: AppleSignIn) => Promise<string | null>;
  /** Adds Apple as a way into an account that signs in with Strava. */
  link: (userId: string, request: AppleSignIn) => Promise<"linked" | "invalid" | "taken">;
};

type Dependencies = {
  apple: AppleIdentity;
  appleAccounts: AppleAccountRepository;
  cipher: TokenCipher;
  onSignUp: (userId: string) => void;
};

export function createAppleSignInService({ apple, appleAccounts, cipher, onSignUp }: Dependencies): AppleSignInService {
  async function encryptedRefreshToken(authorizationCode: string): Promise<string | null> {
    const refreshToken = await apple.exchangeCode(authorizationCode);
    return refreshToken && cipher.encrypt(refreshToken);
  }

  return {
    async signIn({ identityToken, nonce, authorizationCode, displayName }) {
      const subject = await apple.verifySubject(identityToken, nonce);
      if (!subject) return null;
      const existing = await appleAccounts.findBySubject(subject);
      const refreshTokenEncrypted = await encryptedRefreshToken(authorizationCode);
      if (existing) {
        if (refreshTokenEncrypted) await appleAccounts.updateRefreshToken(subject, refreshTokenEncrypted);
        return existing.userId;
      }
      const userId = await appleAccounts.createWithUser(
        { displayName: displayName || "Runner", avatarUrl: null },
        { subject, refreshTokenEncrypted },
      );
      onSignUp(userId);
      return userId;
    },

    async link(userId, { identityToken, nonce, authorizationCode }) {
      const subject = await apple.verifySubject(identityToken, nonce);
      if (!subject) return "invalid";
      const existing = await appleAccounts.findBySubject(subject);
      if (existing) return existing.userId === userId ? "linked" : "taken";
      const refreshTokenEncrypted = await encryptedRefreshToken(authorizationCode);
      return (await appleAccounts.link(userId, { subject, refreshTokenEncrypted })) ? "linked" : "taken";
    },
  };
}
