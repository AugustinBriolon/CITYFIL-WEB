import { and, asc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";

import type { Database } from "@/server/db/client";
import { activities, stravaAccounts, users, type StravaAccount, type User } from "@/server/db/schema";
import type { StravaId } from "@/server/strava/strava-types";

export type StravaTokens = Pick<StravaAccount, "accessTokenEncrypted" | "refreshTokenEncrypted" | "tokenExpiresAt">;

export type StravaAccountRepository = {
  findByAthleteId: (athleteId: StravaId) => Promise<StravaAccount | undefined>;
  findByUserId: (userId: string) => Promise<StravaAccount | undefined>;
  createWithUser: (
    profile: Pick<User, "displayName" | "avatarUrl">,
    account: Pick<StravaAccount, "athleteId"> & StravaTokens,
  ) => Promise<User>;
  /** Binds an athlete to a runner who already has an account; false when either side is already bound. */
  createForUser: (userId: string, account: Pick<StravaAccount, "athleteId"> & StravaTokens) => Promise<boolean>;
  /** Forgets the athlete, their Strava photo and every run imported from Strava; runs Cityfil holds itself stay. */
  unlink: (athleteId: StravaId) => Promise<void>;
  /** Stores the tokens of a fresh Strava consent, which also lifts any earlier refusal of activity access. */
  updateTokens: (athleteId: StravaId, tokens: StravaTokens) => Promise<void>;
  /**
   * Locks the account row, hands its current tokens to `rotate` and stores what it returns, so concurrent
   * refreshes run one after another, each with the newest refresh token. Resolves false when the account is gone.
   */
  rotateTokens: (athleteId: StravaId, rotate: (current: StravaAccount) => Promise<StravaTokens>) => Promise<boolean>;
  markSynced: (athleteId: StravaId, syncedAt: Date) => Promise<void>;
  setHistorySyncPage: (athleteId: StravaId, page: number | null) => Promise<void>;
  markActivityAccessDenied: (athleteId: StravaId, deniedAt: Date) => Promise<void>;
  /** Accounts whose stored runs were last read again before `before`, the longest ago first; not those mid-import. */
  listReviewDue: (before: Date) => Promise<StravaAccount[]>;
  markReviewed: (athleteId: StravaId, reviewedAt: Date, unconfirmedRuns: number) => Promise<void>;
};

export function createStravaAccountRepository(database: Database): StravaAccountRepository {
  return {
    async findByAthleteId(athleteId) {
      return database.query.stravaAccounts.findFirst({ where: eq(stravaAccounts.athleteId, athleteId) });
    },
    async findByUserId(userId) {
      return database.query.stravaAccounts.findFirst({ where: eq(stravaAccounts.userId, userId) });
    },
    async createWithUser(profile, account) {
      return database.transaction(async (transaction) => {
        const [user] = await transaction.insert(users).values(profile).returning();
        await transaction.insert(stravaAccounts).values({ ...account, userId: user!.id });
        return user!;
      });
    },
    async createForUser(userId, account) {
      const rows = await database
        .insert(stravaAccounts)
        .values({ ...account, userId })
        .onConflictDoNothing()
        .returning({ userId: stravaAccounts.userId });
      return rows.length > 0;
    },
    async unlink(athleteId) {
      await database.transaction(async (transaction) => {
        const [account] = await transaction
          .delete(stravaAccounts)
          .where(eq(stravaAccounts.athleteId, athleteId))
          .returning({ userId: stravaAccounts.userId });
        if (!account) return;
        await transaction
          .delete(activities)
          .where(and(eq(activities.userId, account.userId), eq(activities.source, "strava")));
        await transaction.update(users).set({ avatarUrl: null }).where(eq(users.id, account.userId));
      });
    },
    async updateTokens(athleteId, tokens) {
      await database
        .update(stravaAccounts)
        .set({ ...tokens, activityAccessDeniedAt: null })
        .where(eq(stravaAccounts.athleteId, athleteId));
    },
    async rotateTokens(athleteId, rotate) {
      return database.transaction(async (transaction) => {
        const [current] = await transaction
          .select()
          .from(stravaAccounts)
          .where(eq(stravaAccounts.athleteId, athleteId))
          .for("update");
        if (!current) return false;
        await transaction
          .update(stravaAccounts)
          .set(await rotate(current))
          .where(eq(stravaAccounts.athleteId, athleteId));
        return true;
      });
    },
    async markSynced(athleteId, syncedAt) {
      await database
        .update(stravaAccounts)
        .set({ lastSyncedAt: syncedAt, historySyncPage: null, activityAccessDeniedAt: null })
        .where(eq(stravaAccounts.athleteId, athleteId));
    },
    async setHistorySyncPage(athleteId, page) {
      await database
        .update(stravaAccounts)
        .set({ historySyncPage: page })
        .where(eq(stravaAccounts.athleteId, athleteId));
    },
    async markActivityAccessDenied(athleteId, deniedAt) {
      await database
        .update(stravaAccounts)
        .set({ activityAccessDeniedAt: deniedAt })
        .where(eq(stravaAccounts.athleteId, athleteId));
    },
    async listReviewDue(before) {
      return database
        .select()
        .from(stravaAccounts)
        .where(
          and(
            isNotNull(stravaAccounts.lastSyncedAt),
            isNull(stravaAccounts.historySyncPage),
            isNull(stravaAccounts.activityAccessDeniedAt),
            or(isNull(stravaAccounts.reviewedAt), lt(stravaAccounts.reviewedAt, before)),
          ),
        )
        .orderBy(sql`${stravaAccounts.reviewedAt} ASC NULLS FIRST`, asc(stravaAccounts.athleteId));
    },
    async markReviewed(athleteId, reviewedAt, unconfirmedRuns) {
      await database
        .update(stravaAccounts)
        .set({ reviewedAt, unconfirmedRuns })
        .where(eq(stravaAccounts.athleteId, athleteId));
    },
  };
}
