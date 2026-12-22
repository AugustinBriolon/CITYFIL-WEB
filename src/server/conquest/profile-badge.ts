import { conquestSizeClass, parseBadgeId, tierCount, type BadgeFamily } from "@/lib/conquest/badges";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { RunnerStatsRepository } from "@/server/repositories/runner-stats-repository";

/** A badge as the app draws it. */
export type ProfileBadge = {
  id: string;
  family: BadgeFamily;
  tier: number;
  /** Tiers in the family, for the client's material scale. */
  tierCount: number;
  unlockedAt: string;
  seasonId: string | null;
  areaId: number | null;
  cityName: string | null;
};

type BadgeRow = { userId: string; badgeId: string; unlockedAt: Date };
type CityLookup = Pick<CoverageRepository, "findCityOnProfile">;

/** Null for an id this version does not know. A Conquest badge takes its size and its name from its city. */
export async function toProfileBadge(coverage: CityLookup, row: BadgeRow): Promise<ProfileBadge | null> {
  const parsed = parseBadgeId(row.badgeId);
  if (!parsed) return null;
  const base = { id: row.badgeId, unlockedAt: row.unlockedAt.toISOString(), tierCount: tierCount(parsed.family) };
  if (parsed.family !== "conquest") return { ...base, ...parsed, areaId: null, cityName: null };
  const city = await coverage.findCityOnProfile(row.userId, parsed.areaId);
  return {
    ...base,
    family: "conquest",
    tier: conquestSizeClass(city?.totalMeters ?? 0),
    seasonId: null,
    areaId: parsed.areaId,
    cityName: city?.name ?? null,
  };
}

/**
 * The badge each of these runners wears, for the boards. Pass only runners the viewer may open: a badge can name a
 * city, which would trace a private runner back (ADR 0044).
 */
export async function wornBadges(
  { coverage, runnerStats }: { coverage: CityLookup; runnerStats: Pick<RunnerStatsRepository, "listWornBadges"> },
  userIds: readonly string[],
): Promise<Map<string, ProfileBadge>> {
  const rows = await runnerStats.listWornBadges(userIds);
  const badges = await Promise.all(rows.map((row) => toProfileBadge(coverage, row)));
  return new Map(rows.flatMap((row, index) => (badges[index] ? [[row.userId, badges[index]] as const] : [])));
}
