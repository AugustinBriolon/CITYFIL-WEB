import { keeperSeason } from "@/lib/conquest/city-titles";
import { currentStreak, streakOf } from "@/lib/conquest/streak";
import {
  canSeeRunner,
  DEFAULT_PROFILE_VISIBILITY,
  parseProfileVisibility,
  withoutHidden,
} from "@/lib/conquest/visibility";
import { isZoneConquered, largestTerritory, ZONE_CONQUERED_SHARE, ZONE_KEEPER_MIN_METERS } from "@/lib/conquest/zones";
import type { ConquestRepository } from "@/server/repositories/conquest-repository";
import type { RunnerStatsRepository } from "@/server/repositories/runner-stats-repository";
import type { UserRepository } from "@/server/repositories/user-repository";
import type { ZoneCoverage, ZoneRepository } from "@/server/repositories/zone-repository";

/** Cities split in one refresh: a new runner's history spans dozens, and the next refresh takes the rest. */
export const AREAS_ZONED_PER_REFRESH = 20;

export type ConqueredZone = { id: number; areaId: number; name: string; cityName: string };

/** A title holder. A null name is a runner the viewer may not see: the title stands, not who holds it. */
export type ZoneTitle = { isYou: boolean; displayName: string | null };

export type CityZone = {
  id: number;
  name: string;
  share: number;
  coveredMeters: number;
  totalMeters: number;
  /** Streets still to run before it is conquered; 0 once it is. */
  remainingMeters: number;
  conqueredAt: string | null;
  center: [number, number];
  bounds: [[number, number], [number, number]];
  outline: GeoJSON.MultiPolygon | GeoJSON.Polygon | null;
  founder: ZoneTitle | null;
  keeper: (ZoneTitle & { meters: number }) | null;
};

export type Territory = { zones: number; meters: number };

export type ZoneService = {
  /** After a runner's runs were matched: splits their new cities, records what they conquered, counts their weeks. */
  refreshForUser: (userId: string) => Promise<{ newZones: ConqueredZone[] }>;
  getCityZones: (viewerId: string, areaId: number) => Promise<{ zones: CityZone[]; territory: Territory }>;
  /** What the app's home shows: the streak as of now, and the last neighbourhood taken, to celebrate it once. */
  getHome: (userId: string) => Promise<{
    streak: { weeks: number; doneThisWeek: boolean };
    latestZone: (ConqueredZone & { conqueredAt: string }) | null;
  }>;
};

type Dependencies = {
  zones: ZoneRepository;
  users: Pick<UserRepository, "findByIds" | "listHiddenFromRankingIds">;
  conquests: Pick<ConquestRepository, "listRivalIds">;
  runnerStats: Pick<RunnerStatsRepository, "saveStreak" | "findStats">;
  now?: () => Date;
};

const toConqueredZone = ({ id, areaId, name, cityName }: ZoneCoverage): ConqueredZone => ({
  id,
  areaId,
  name,
  cityName,
});

export function createZoneService({
  zones,
  users,
  conquests,
  runnerStats,
  now = () => new Date(),
}: Dependencies): ZoneService {
  async function territoryOf(userId: string): Promise<Territory> {
    const held = new Set((await zones.listConquests({ userId })).map((conquest) => conquest.zoneId));
    if (held.size === 0) return { zones: 0, meters: 0 };
    const own = (await zones.listCoverage(userId)).filter((zone) => held.has(zone.id));
    return largestTerritory(own, await zones.listBorders(own.map((zone) => zone.id)));
  }

  return {
    async refreshForUser(userId) {
      for (const areaId of await zones.listAreasToZone(userId, AREAS_ZONED_PER_REFRESH))
        await zones.ensureZones(areaId);
      const coverage = await zones.listCoverage(userId);
      const conquered = coverage.filter(isZoneConquered);
      const added = new Set(
        await zones.recordConquests(
          userId,
          conquered.map((zone) => ({
            zoneId: zone.id,
            own: isZoneConquered({ ...zone, strictCoveredMeters: zone.ownStrictCoveredMeters }),
          })),
          now(),
        ),
      );
      await runnerStats.saveStreak(userId, streakOf(await zones.listNewStreetWeeks(userId)));
      return { newZones: conquered.filter((zone) => added.has(zone.id)).map(toConqueredZone) };
    },

    async getCityZones(viewerId, areaId) {
      await zones.ensureZones(areaId);
      const season = keeperSeason(now());
      const [coverage, outlines, held, seasonRows, hidden, rivalIds, territory] = await Promise.all([
        zones.listCoverage(viewerId, areaId),
        zones.listOutlines(areaId),
        zones.listConquests({ areaId }),
        zones.listSeasonMeters(areaId, season.start, season.end),
        users.listHiddenFromRankingIds(),
        conquests.listRivalIds(viewerId, areaId),
        territoryOf(viewerId),
      ]);
      const ranked = withoutHidden(seasonRows, hidden).filter((row) => row.meters >= ZONE_KEEPER_MIN_METERS);
      // Titles are told to others, so they rest on runs Cityfil holds itself.
      const founders = withoutHidden(held, hidden)
        .filter((conquest) => conquest.ownConqueredAt)
        .sort((a, b) => a.ownConqueredAt!.getTime() - b.ownConqueredAt!.getTime() || a.userId.localeCompare(b.userId));
      const holders = await users.findByIds([...new Set([...ranked, ...founders].map((row) => row.userId))]);
      const profiles = new Map(holders.map((user) => [user.id, user]));
      const rivals = new Set(rivalIds);

      const title = (userId: string): ZoneTitle => {
        const profile = profiles.get(userId);
        const visibility = parseProfileVisibility(profile?.profileVisibility) ?? DEFAULT_PROFILE_VISIBILITY;
        const visible = canSeeRunner({ viewerId, targetId: userId, rivalIds: rivals, visibility });
        return { isYou: userId === viewerId, displayName: visible ? (profile?.displayName ?? null) : null };
      };

      return {
        territory,
        zones: coverage.map((zone) => {
          const founder = founders.find((conquest) => conquest.zoneId === zone.id);
          const keeper = ranked
            .filter((row) => row.zoneId === zone.id)
            .sort((a, b) => b.meters - a.meters || a.userId.localeCompare(b.userId))[0];
          // Kept once earned, even if the streets were imported again since.
          const own = held.find((conquest) => conquest.zoneId === zone.id && conquest.userId === viewerId);
          return {
            id: zone.id,
            name: zone.name,
            share: Math.min(1, zone.coveredMeters / zone.totalMeters),
            coveredMeters: zone.coveredMeters,
            totalMeters: zone.totalMeters,
            remainingMeters: own ? 0 : Math.max(0, ZONE_CONQUERED_SHARE * zone.totalMeters - zone.strictCoveredMeters),
            conqueredAt: own?.conqueredAt.toISOString() ?? null,
            center: zone.center,
            bounds: zone.bounds,
            outline: outlines.get(zone.id) ?? null,
            founder: founder ? title(founder.userId) : null,
            keeper: keeper ? { ...title(keeper.userId), meters: keeper.meters } : null,
          };
        }),
      };
    },

    async getHome(userId) {
      const [stats, latest] = await Promise.all([runnerStats.findStats(userId), zones.findLatestConquest(userId)]);
      return {
        streak: currentStreak({ weeks: stats?.streakWeeks ?? 0, lastWeek: stats?.streakLastWeek ?? null }, now()),
        latestZone: latest && { ...latest, conqueredAt: latest.conqueredAt.toISOString() },
      };
    },
  };
}
