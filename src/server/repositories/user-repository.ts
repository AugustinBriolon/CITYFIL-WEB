import { eq, inArray, ne, or, sql } from "drizzle-orm";

import type { Database } from "@/server/db/client";
import type { RankingStatus } from "@/lib/conquest/ranking-status";
import type { RankingAbsences } from "@/lib/conquest/visibility";
import { usageEvents, users, type User } from "@/server/db/schema";

export type UserRepository = {
  findById: (userId: string) => Promise<User | undefined>;
  findByIds: (userIds: readonly string[]) => Promise<User[]>;
  /** What Strava says of the runner. A name they picked themselves stays. */
  updateProfile: (userId: string, profile: Pick<User, "displayName" | "avatarUrl">) => Promise<void>;
  /** The name the runner picked, already checked by `parseRunnerName`. */
  chooseName: (userId: string, displayName: string) => Promise<void>;
  /** `agreedAt`: the runner was told what others see and agreed. Going private withdraws it. */
  updateVisibility: (userId: string, profileVisibility: User["profileVisibility"], agreedAt?: Date) => Promise<void>;
  updateRankingPreferences: (
    userId: string,
    preferences: Partial<Pick<User, "appearInRankings" | "rankingScope">>,
  ) => Promise<void>;
  /** Runners left out of rankings, by choice, by an admin (ADR 0047) or for being anonymous (ADR 0111). */
  listRankingAbsences: () => Promise<RankingAbsences>;
  updateRankingStatus: (userId: string, rankingStatus: RankingStatus, changedAt: Date) => Promise<void>;
  /** Ends every mobile session issued before `at`; the runner signs in again to get a new one. */
  revokeSessions: (userId: string, at: Date) => Promise<void>;
  updatePushToken: (userId: string, expoPushToken: string | null) => Promise<void>;
  setAnalysisNotifyPending: (userId: string, pending: boolean) => Promise<void>;
  /** Runners whose first analysis has not been announced yet. */
  listAnalysisPendingIds: (limit: number) => Promise<string[]>;
  /**
   * Runners who can be notified and whose last run started before `quietSince`: those never reminded since that run,
   * and those last reminded before `remindedBefore` whose run is still after `givenUpBefore`.
   */
  listQuietRunners: (
    window: { quietSince: Date; remindedBefore: Date; givenUpBefore: Date },
    limit: number,
  ) => Promise<{ userId: string; lastRunAt: Date }[]>;
  markNudged: (userId: string, at: Date) => Promise<void>;
  delete: (userId: string) => Promise<void>;
};

export function createUserRepository(database: Database): UserRepository {
  return {
    async findById(userId) {
      return database.query.users.findFirst({ where: eq(users.id, userId) });
    },
    async findByIds(userIds) {
      if (userIds.length === 0) return [];
      const unique = [...new Set(userIds)];
      return database.query.users.findMany({ where: inArray(users.id, unique) });
    },
    async updateProfile(userId, { displayName, avatarUrl }) {
      await database
        .update(users)
        .set({
          avatarUrl,
          displayName: sql`CASE WHEN ${users.nameChosen} THEN ${users.displayName} ELSE ${displayName} END`,
        })
        .where(eq(users.id, userId));
    },
    async chooseName(userId, displayName) {
      await database.update(users).set({ displayName, nameChosen: true }).where(eq(users.id, userId));
    },
    async updateVisibility(userId, profileVisibility, agreedAt) {
      // Left alone when undefined: an older app makes a profile public without the question.
      const resultsSharedAt = profileVisibility === "public" ? agreedAt : null;
      await database.update(users).set({ profileVisibility, resultsSharedAt }).where(eq(users.id, userId));
    },
    async updateRankingPreferences(userId, preferences) {
      if (Object.keys(preferences).length === 0) return;
      await database.update(users).set(preferences).where(eq(users.id, userId));
    },
    async listRankingAbsences() {
      const optedOut = or(eq(users.appearInRankings, false), ne(users.rankingStatus, "ranked"));
      const rows = await database
        .select({ id: users.id, optedOut: sql<boolean>`${optedOut}` })
        .from(users)
        .where(or(optedOut, ne(users.profileVisibility, "public")));
      const idsWhere = (isOut: boolean) => new Set(rows.filter((row) => row.optedOut === isOut).map((row) => row.id));
      return { optedOut: idsWhere(true), anonymous: idsWhere(false) };
    },
    async updateRankingStatus(userId, rankingStatus, changedAt) {
      await database
        .update(users)
        .set({ rankingStatus, rankingStatusChangedAt: changedAt })
        .where(eq(users.id, userId));
    },
    async revokeSessions(userId, at) {
      await database.update(users).set({ sessionsValidFrom: at }).where(eq(users.id, userId));
    },
    async updatePushToken(userId, expoPushToken) {
      await database.update(users).set({ expoPushToken }).where(eq(users.id, userId));
    },
    async setAnalysisNotifyPending(userId, pending) {
      await database.update(users).set({ analysisNotifyPending: pending }).where(eq(users.id, userId));
    },
    async listAnalysisPendingIds(limit) {
      const rows = await database
        .select({ id: users.id })
        .from(users)
        .where(eq(users.analysisNotifyPending, true))
        .limit(limit);
      return rows.map((row) => row.id);
    },
    async listQuietRunners({ quietSince, remindedBefore, givenUpBefore }, limit) {
      const rows = await database.execute<{ id: string; last_run: string | Date }>(sql`
        SELECT u.id, r.last_run FROM users u
        JOIN LATERAL (SELECT max(a.start_date) AS last_run FROM activities a WHERE a.user_id = u.id) r ON true
        WHERE r.last_run < ${quietSince.toISOString()}::timestamptz
          AND (
            u.nudged_at IS NULL OR u.nudged_at < r.last_run
            OR (u.nudged_at < ${remindedBefore.toISOString()}::timestamptz
              AND r.last_run >= ${givenUpBefore.toISOString()}::timestamptz)
          )
          AND NOT u.analysis_notify_pending
          AND EXISTS (SELECT 1 FROM push_devices d WHERE d.user_id = u.id)
        LIMIT ${limit}
      `);
      return rows.map((row) => ({ userId: row.id, lastRunAt: new Date(row.last_run) }));
    },
    async markNudged(userId, at) {
      await database.update(users).set({ nudgedAt: at }).where(eq(users.id, userId));
    },
    async delete(userId) {
      // usage_events keys a runner by id without a foreign key (it also holds signed-out keys): erase it with the user.
      await database.transaction(async (transaction) => {
        await transaction.delete(usageEvents).where(eq(usageEvents.subjectKey, userId));
        await transaction.delete(users).where(eq(users.id, userId));
      });
    },
  };
}
