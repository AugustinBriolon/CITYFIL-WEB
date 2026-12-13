import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Strava from "next-auth/providers/strava";

import { ADMIN_USERNAME, authenticateAdmin, isAdminSessionFresh } from "@/server/admin/admin-auth";
import { getServerEnv } from "@/server/env";
import { clientAddress, reviewClientKey } from "@/server/mobile/review-access";
import { getServices } from "@/server/services";
import { toAthleteIdentity } from "@/server/strava/strava-profile";

declare module "next-auth" {
  interface Session {
    /**
     * `id` is empty for the admin, who is not a runner; `role` is set only while the admin session is fresh.
     * `signedInAt` (epoch ms) is when the runner signed in with Strava, 0 for a cookie older than the claim.
     */
    user: { id: string; role?: "admin"; signedInAt: number };
  }
}

export const ADMIN_PROVIDER_ID = "admin";

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login", error: "/login" },
  providers: [
    Strava({
      clientId: process.env.STRAVA_CLIENT_ID,
      clientSecret: process.env.STRAVA_CLIENT_SECRET,
      // Strava ignores PKCE, so `state` is what actually protects the callback from CSRF.
      checks: ["pkce", "state"],
      authorization: {
        params: { scope: "read,activity:read_all", approval_prompt: "auto", response_type: "code" },
      },
    }),
    // The admin is a separate identity, never a Strava user, so a hijacked Strava account cannot escalate.
    Credentials({
      id: ADMIN_PROVIDER_ID,
      credentials: { username: {}, password: {} },
      async authorize(credentials, request) {
        const env = getServerEnv();
        // Capped per caller and stored in the database: a counter in memory is one per serverless instance.
        const caller = `ip:${reviewClientKey(clientAddress(request), env.AUTH_SECRET)}`;
        const isAdmin = await authenticateAdmin(
          { username: credentials.username, password: credentials.password },
          env.ADMIN_PASSWORD_HASH,
          async () => (await getServices().consumeUsage(caller, "adminSignIn")).ok,
        );
        return isAdmin ? { id: ADMIN_USERNAME } : null;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account, profile }) {
      if (!account) return token;
      if (account.provider === ADMIN_PROVIDER_ID) {
        return { sub: ADMIN_USERNAME, role: "admin", adminIssuedAt: Date.now() };
      }
      if (!account.access_token || !account.refresh_token || !account.expires_at) {
        throw new Error("Strava did not return a complete token set");
      }

      // Strava embeds the athlete in the token exchange response; the /athlete profile is only a fallback.
      const identity = toAthleteIdentity(account.athlete, profile);
      const userId = await getServices().accountLinking.linkStravaAthlete({
        ...identity,
        tokens: {
          accessToken: account.access_token,
          refreshToken: account.refresh_token,
          expiresAtEpochSeconds: account.expires_at,
        },
      });
      // Only the internal id is kept in the cookie; Strava tokens stay encrypted in the database. The JWT's own
      // `iat` is reset each time the cookie is renewed, so the sign-in time is kept apart for revocation (ADR 0060).
      return { sub: userId, userId, signedInAt: Date.now() };
    },
    session({ session, token }) {
      const isAdmin = token.role === "admin" && isAdminSessionFresh(token.adminIssuedAt);
      session.user = {
        ...session.user,
        id: typeof token.userId === "string" ? token.userId : "",
        role: isAdmin ? "admin" : undefined,
        signedInAt: typeof token.signedInAt === "number" ? token.signedInAt : 0,
      };
      return session;
    },
  },
});
