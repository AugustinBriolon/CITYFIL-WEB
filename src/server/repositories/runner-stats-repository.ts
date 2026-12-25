import { and, asc, desc, eq, inArray } from "drizzle-orm";

import type { StoredStreak } from "@/lib/conquest/streak";

import type { Database } from "@/server/db/client";
import {
  runnerBadges,
  runnerSeasonResults,
  runnerStats,
  type RunnerBadge,
  type RunnerSeasonResult,
  type RunnerStats,
} from "@/server/db/schema";

export type RunnerStatsRow = Omit<RunnerStats, "createdAt" | "updatedAt" | "streakWeeks" | "streakLastWeek">;

export type RunnerStatsRepository = {
  upsertStats: (row: RunnerStatsRow) => Promise<void>;
  /** Nothing to do before the runner's first figures are stored. */
  saveStreak: (userId: string, streak: StoredStreak) => Promise<void>;
  findStats: (userId: string) => Promise<RunnerStats | undefined>;
  /** Every runner's row: the board sorts a few hundred rows in memory (ADR 0044). */
  listStats: () => Promise<RunnerStats[]>;
  /**
   * Badges already held keep their first `unlockedAt`: a badge is earned once (ADR 0044). Returns the ids this call
   * inserted, so a badge is announced exactly once however many times the stats are refreshed.
   */
  insertBadgesIfAbsent: (userId: string, badgeIds: readonly string[], unlockedAt: Date) => Promise<string[]>;
  listBadges: (userId: string) => Promise<RunnerBadge[]>;
  /** Puts this badge on in place of the one worn, or takes it off with null. False, and no change, if it is not held. */
  wearBadge: (userId: string, badgeId: string | null) => Promise<boolean>;
  /** At most one row per runner. */
  listWornBadges: (userIds: readonly string[]) => Promise<RunnerBadge[]>;
  /** Puts these rows in place of the month's, all at once: a reader never sees half a month. */
  replaceSeasonResults: (
    seasonId: string,
    rows: readonly { userId: string; meters: number }[],
    frozenAt: Date,
  ) => Promise<void>;
  listSeasonResults: (seasonId: string) => Promise<RunnerSeasonResult[]>;
  /** Months that have been frozen, latest first. */
  listFrozenSeasonIds: () => Promise<string[]>;
};

export function createRunnerStatsRepository(database: Database): RunnerStatsRepository {
  return {
    async upsertStats(row) {
      await database
        .insert(runnerStats)
        .values(row)
        .onConflictDoUpdate({ target: runnerStats.userId, set: { ...row, updatedAt: new Date() } });
    },
    async saveStreak(userId, { weeks, lastWeek }) {
      await database
        .update(runnerStats)
        .set({ streakWeeks: weeks, streakLastWeek: lastWeek })
        .where(eq(runnerStats.userId, userId));
    },
    async findStats(userId) {
      return database.query.runnerStats.findFirst({ where: eq(runnerStats.userId, userId) });
    },
    async listStats() {
      return database.select().from(runnerStats);
    },
    async insertBadgesIfAbsent(userId, badgeIds, unlockedAt) {
      if (badgeIds.length === 0) return [];
      const inserted = await database
        .insert(runnerBadges)
        .values(badgeIds.map((badgeId) => ({ userId, badgeId, unlockedAt })))
        .onConflictDoNothing({ target: [runnerBadges.userId, runnerBadges.badgeId] })
        .returning({ badgeId: runnerBadges.badgeId });
      return inserted.map((row) => row.badgeId);
    },
    async listBadges(userId) {
      return database.query.runnerBadges.findMany({
        where: eq(runnerBadges.userId, userId),
        orderBy: [asc(runnerBadges.unlockedAt), asc(runnerBadges.badgeId)],
      });
    },
    async wearBadge(userId, badgeId) {
      return database.transaction(async (transaction) => {
        // Locks the runner's badges, so two devices choosing at once cannot leave two worn.
        const held = await transaction
          .select({ badgeId: runnerBadges.badgeId })
          .from(runnerBadges)
          .where(eq(runnerBadges.userId, userId))
          .for("update");
        if (badgeId !== null && !held.some((row) => row.badgeId === badgeId)) return false;
        await transaction
          .update(runnerBadges)
          .set({ worn: false })
          .where(and(eq(runnerBadges.userId, userId), eq(runnerBadges.worn, true)));
        if (badgeId !== null) {
          await transaction
            .update(runnerBadges)
            .set({ worn: true })
            .where(and(eq(runnerBadges.userId, userId), eq(runnerBadges.badgeId, badgeId)));
        }
        return true;
      });
    },
    async listWornBadges(userIds) {
      if (userIds.length === 0) return [];
      return database
        .select()
        .from(runnerBadges)
        .where(and(inArray(runnerBadges.userId, [...userIds]), eq(runnerBadges.worn, true)));
    },
    async replaceSeasonResults(seasonId, rows, frozenAt) {
      await database.transaction(async (transaction) => {
        await transaction.delete(runnerSeasonResults).where(eq(runnerSeasonResults.seasonId, seasonId));
        if (rows.length === 0) return;
        await transaction.insert(runnerSeasonResults).values(rows.map((row) => ({ seasonId, frozenAt, ...row })));
      });
    },
    async listSeasonResults(seasonId) {
      return database.select().from(runnerSeasonResults).where(eq(runnerSeasonResults.seasonId, seasonId));
    },
    async listFrozenSeasonIds() {
      const rows = await database
        .selectDistinct({ seasonId: runnerSeasonResults.seasonId })
        .from(runnerSeasonResults)
        .orderBy(desc(runnerSeasonResults.seasonId));
      return rows.map((row) => row.seasonId);
    },
  };
}
