import type { RunnerBadge, RunnerSeasonResult, RunnerStats } from "@/server/db/schema";
import type { RunnerStatsRepository } from "@/server/repositories/runner-stats-repository";

export function createInMemoryRunnerStatsRepository(): RunnerStatsRepository & {
  stats: Map<string, RunnerStats>;
  badges: RunnerBadge[];
  seasonResults: RunnerSeasonResult[];
} {
  const stats = new Map<string, RunnerStats>();
  const badges: RunnerBadge[] = [];
  const seasonResults: RunnerSeasonResult[] = [];

  return {
    stats,
    badges,
    seasonResults,
    async upsertStats(row) {
      const { createdAt = new Date(), streakWeeks = 0, streakLastWeek = null } = stats.get(row.userId) ?? {};
      stats.set(row.userId, { ...row, streakWeeks, streakLastWeek, createdAt, updatedAt: new Date() });
    },
    async saveStreak(userId, { weeks, lastWeek }) {
      const row = stats.get(userId);
      if (row) stats.set(userId, { ...row, streakWeeks: weeks, streakLastWeek: lastWeek });
    },
    async findStats(userId) {
      return stats.get(userId);
    },
    async listStats() {
      return [...stats.values()];
    },
    async insertBadgesIfAbsent(userId, badgeIds, unlockedAt) {
      const inserted: string[] = [];
      for (const badgeId of badgeIds) {
        if (badges.some((row) => row.userId === userId && row.badgeId === badgeId)) continue;
        badges.push({ userId, badgeId, unlockedAt });
        inserted.push(badgeId);
      }
      return inserted;
    },
    async listBadges(userId) {
      return badges.filter((row) => row.userId === userId);
    },
    async insertSeasonResultsIfAbsent(seasonId, rows) {
      for (const row of rows) {
        if (seasonResults.some((kept) => kept.seasonId === seasonId && kept.userId === row.userId)) continue;
        seasonResults.push({ seasonId, ...row, frozenAt: new Date() });
      }
    },
    async listSeasonResults(seasonId) {
      return seasonResults.filter((row) => row.seasonId === seasonId);
    },
    async listFrozenSeasonIds() {
      return [...new Set(seasonResults.map((row) => row.seasonId))].sort().reverse();
    },
  };
}
