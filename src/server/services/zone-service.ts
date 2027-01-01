import { KEEPER_MIN_METERS, keeperSeason } from "@/lib/conquest/city-titles";
import { currentStreak, streakOf } from "@/lib/conquest/streak";
import {
  canSeeRunner,
  DEFAULT_PROFILE_VISIBILITY,
  parseProfileVisibility,
  hiddenFrom,
} from "@/lib/conquest/visibility";
import type { RankingWindow } from "@/lib/conquest/ranking";
import { rankRunnersByMeters, type RankedRunnerMeters } from "@/lib/conquest/runner-score";
import { isZoneConquered, largestTerritory, metersToConquer } from "@/lib/conquest/zones";
import type { ConquestRepository } from "@/server/repositories/conquest-repository";
import type { RunnerStatsRepository } from "@/server/repositories/runner-stats-repository";
import type { UserRepository } from "@/server/repositories/user-repository";
import type { ZoneConquest, ZoneCoverage, ZoneRepository } from "@/server/repositories/zone-repository";

/**
 * How old a conquest may be and still be news. Runs reach Cityfil hours late, or years late with a first import:
 * those neighbourhoods are the runner's, without a word (ADR 0094).
 */
const NEWS_MS = 3 * 24 * 60 * 60 * 1000;

/** Cities split in one refresh: a new runner's history spans dozens, and the next refresh takes the rest. */
export const AREAS_ZONED_PER_REFRESH = 20;

/** How far back a runner's cities count as where they run now: a neighbourhood seen on holiday is no goal (ADR 0109). */
export const RECENT_CITY_DAYS = 60;

export type ZoneGoal = { areaId: number; name: string; cityName: string; remainingMeters: number; share: number };

export type ConqueredZone = { id: number; areaId: number; name: string; cityName: string };

/** A title holder. A null name is a runner the viewer may not see: the title stands, not who holds it. */
export type ZoneTitle = { isYou: boolean; displayName: string | null };

/** Lines of a neighbourhood's board sent with it; further down, only the viewer's own is added. */
const ZONE_BOARD_LINES = 5;

/** One line of a neighbourhood's board. A runner the viewer may not see has no name, avatar or id. */
export type ZoneBoardEntry = ZoneTitle & {
  rank: number;
  meters: number;
  profileId: string | null;
  avatarUrl: string | null;
};

/**
 * Sent with the neighbourhood, so tapping one asks nothing more (ADR 0101). `you` is null for a viewer who opted out of
 * rankings; at 0 m, it comes one place past the last and is not in `total`.
 */
export type ZoneBoard = { total: number; entries: ZoneBoardEntry[]; you: ZoneBoardEntry | null };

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
  season: ZoneBoard;
  alltime: ZoneBoard;
  /** First of each finished month, latest first. */
  champions: (ZoneTitle & { seasonId: string; meters: number })[];
};

export type Territory = { zones: number; meters: number };

export type ZoneService = {
  /**
   * After a runner's runs were matched: splits their new cities, records what they conquered, counts their weeks.
   * `newZones` are worth telling: conquered by a run of the last days.
   */
  refreshForUser: (userId: string) => Promise<{ newZones: ConqueredZone[] }>;
  getCityZones: (viewerId: string, areaId: number) => Promise<{ zones: CityZone[]; territory: Territory }>;
  /** The same for every city of the runner already cut, at once: the app keeps them, so opening one waits for nothing. */
  getRunnerZones: (
    viewerId: string,
  ) => Promise<{ cities: { areaId: number; zones: CityZone[] }[]; territory: Territory }>;
  /**
   * Cuts this runner's cities, or any runner's, ahead of anyone opening them; returns how many it looked at, `limit`
   * when more are left.
   */
  cutCitiesAhead: (limit: number, shouldStop: () => boolean, userId?: string) => Promise<number>;
  /** The neighbourhood under way closest to conquered, at most `withinMeters` away, where the runner runs these days. */
  nearestConquest: (userId: string, withinMeters: number) => Promise<ZoneGoal | null>;
  /** Cuts one city if it is not yet. */
  cutCity: (areaId: number) => Promise<void>;
  /** What the app's home shows: the streak as of now, and a neighbourhood just taken, to celebrate it once. */
  getHome: (userId: string) => Promise<{
    streak: { weeks: number; doneThisWeek: boolean };
    latestZone: (ConqueredZone & { conqueredAt: string }) | null;
  }>;
};

type Dependencies = {
  zones: ZoneRepository;
  users: Pick<UserRepository, "findByIds" | "listRankingAbsences">;
  conquests: Pick<ConquestRepository, "listRivalries" | "listZoneChampions">;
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
  const isNews = (conqueredAt: Date | undefined) =>
    conqueredAt !== undefined && now().getTime() - conqueredAt.getTime() < NEWS_MS;

  /** Records what these figures conquer beyond what the runner holds, dated by the run that did it. */
  async function recordConquered(userId: string, coverage: readonly ZoneCoverage[], known: readonly ZoneConquest[]) {
    const conquered = coverage.filter(isZoneConquered);
    const isOwn = (zone: ZoneCoverage) =>
      isZoneConquered({ ...zone, strictCoveredMeters: zone.ownStrictCoveredMeters });
    const held = new Map(known.map((conquest) => [conquest.zoneId, conquest]));
    const missing = conquered.filter((zone) => {
      const known = held.get(zone.id);
      return !known || (!known.ownConqueredAt && isOwn(zone));
    });
    if (missing.length === 0) return null;
    const dates = await zones.listConquestDates(
      userId,
      missing.map((zone) => zone.id),
    );
    const added = await zones.recordConquests(
      userId,
      missing.map((zone) => ({ zoneId: zone.id, conqueredAt: dates.get(zone.id) ?? now(), own: isOwn(zone) })),
      now(),
    );
    /** The zones not held before. */
    return new Map(added.map((id) => [id, dates.get(id) ?? now()]));
  }

  /** These cities' neighbourhoods as the viewer may see them, by city, and the viewer's territory. */
  async function zonesOf(viewerId: string, areaIds: readonly number[]) {
    const season = keeperSeason(now());
    const conquestsNow = () =>
      Promise.all([zones.listConquests({ areaIds }), zones.listConquests({ userId: viewerId })]);
    const [coverage, known, outlines, runRows, absences, rivalries, past] = await Promise.all([
      zones.listCoverage(viewerId, areaIds),
      conquestsNow(),
      zones.listOutlines(areaIds),
      zones.listRunMeters(areaIds, season.start, season.end),
      users.listRankingAbsences(),
      conquests.listRivalries(viewerId),
      conquests.listZoneChampions(areaIds),
    ]);
    // Runs older than the split conquered it already: no new run is coming to record it.
    const recorded = await recordConquered(viewerId, coverage, known[1]);
    const [held, mine] = recorded ? await conquestsNow() : known;
    // A rival sees who they are up against, in the city of their rivalry only.
    const rivalsIn = new Map(
      areaIds.map((areaId) => [
        areaId,
        new Set(rivalries.filter((rivalry) => rivalry.areaId === areaId).map((rivalry) => rivalry.rivalId)),
      ]),
    );
    const hiddenIn = new Map([...rivalsIn].map(([areaId, ids]) => [areaId, hiddenFrom(absences, viewerId, ids)]));
    const areaOf = new Map(coverage.map((zone) => [zone.id, zone.areaId]));
    const visibleRows = <Row extends { userId: string; zoneId: number }>(rows: readonly Row[]) =>
      rows.filter((row) => !hiddenIn.get(areaOf.get(row.zoneId) ?? 0)?.has(row.userId));
    const runners = Map.groupBy(visibleRows(runRows), (row) => row.zoneId);
    const pastChampions = Map.groupBy(visibleRows(past), (row) => row.zoneId);
    // Founder stands for good, so it rests on runs Cityfil holds itself: Strava's go when an account leaves Strava.
    const founders = visibleRows(held)
      .filter((conquest) => conquest.ownConqueredAt)
      .sort((a, b) => a.ownConqueredAt!.getTime() - b.ownConqueredAt!.getTime() || a.userId.localeCompare(b.userId));
    const [holders, borders] = await Promise.all([
      users.findByIds([...new Set([viewerId, ...[...runRows, ...founders, ...past].map((row) => row.userId)])]),
      zones.listBorders(mine.map((conquest) => conquest.zoneId)),
    ]);
    const territory = largestTerritory(
      mine.map(({ zoneId, zoneMeters }) => ({ id: zoneId, totalMeters: zoneMeters })),
      borders,
    );
    const profiles = new Map(holders.map((user) => [user.id, user]));

    const title = (userId: string, areaId: number): ZoneTitle => {
      const profile = profiles.get(userId);
      const visibility = parseProfileVisibility(profile?.profileVisibility) ?? DEFAULT_PROFILE_VISIBILITY;
      const rivalIds = rivalsIn.get(areaId) ?? new Set<string>();
      const visible = canSeeRunner({ viewerId, targetId: userId, rivalIds, visibility });
      return { isYou: userId === viewerId, displayName: visible ? (profile?.displayName ?? null) : null };
    };

    const toEntry = ({ userId, rank, meters }: RankedRunnerMeters, areaId: number): ZoneBoardEntry => {
      const named = title(userId, areaId);
      const visible = named.displayName !== null;
      return {
        ...named,
        rank,
        meters,
        profileId: visible ? userId : null,
        avatarUrl: visible ? (profiles.get(userId)?.avatarUrl ?? null) : null,
      };
    };
    const toBoard = ({ top, you, total }: RankingWindow<RankedRunnerMeters>, areaId: number): ZoneBoard => ({
      total,
      entries: top.map((row) => toEntry(row, areaId)),
      you: absences.optedOut.has(viewerId) ? null : toEntry(you, areaId),
    });

    const byCity = new Map<number, CityZone[]>();
    for (const zone of coverage) {
      const founder = founders.find((conquest) => conquest.zoneId === zone.id);
      const here = runners.get(zone.id) ?? [];
      const season = rankRunnersByMeters(
        here.map(({ userId, seasonMeters }) => ({ userId, meters: seasonMeters })),
        viewerId,
        ZONE_BOARD_LINES,
      );
      const alltime = rankRunnersByMeters(here, viewerId, ZONE_BOARD_LINES);
      const keeper = season.top.find((row) => row.meters >= KEEPER_MIN_METERS);
      // Kept once earned, even if the streets were imported again since.
      const own = held.find((conquest) => conquest.zoneId === zone.id && conquest.userId === viewerId);
      const list = byCity.get(zone.areaId) ?? [];
      byCity.set(zone.areaId, list);
      list.push({
        id: zone.id,
        name: zone.name,
        share: Math.min(1, zone.coveredMeters / zone.totalMeters),
        coveredMeters: zone.coveredMeters,
        totalMeters: zone.totalMeters,
        remainingMeters: own ? 0 : metersToConquer(zone),
        conqueredAt: own?.conqueredAt.toISOString() ?? null,
        center: zone.center,
        bounds: zone.bounds,
        outline: outlines.get(zone.id) ?? null,
        founder: founder ? title(founder.userId, zone.areaId) : null,
        keeper: keeper ? { ...title(keeper.userId, zone.areaId), meters: keeper.meters } : null,
        season: toBoard(season, zone.areaId),
        alltime: toBoard(alltime, zone.areaId),
        champions: (pastChampions.get(zone.id) ?? []).map(({ userId, seasonId, meters }) => ({
          ...title(userId, zone.areaId),
          seasonId,
          meters,
        })),
      });
    }
    return { byCity, territory };
  }

  /** A city that cannot be cut has no neighbourhoods yet; its streets and its percentage do not depend on them. */
  const tryToCut = (areaId: number) =>
    zones.ensureZones(areaId).catch((error: unknown) => console.error(`City ${areaId} not cut`, error));

  return {
    async refreshForUser(userId) {
      for (const areaId of await zones.listAreasToZone(userId, AREAS_ZONED_PER_REFRESH)) await tryToCut(areaId);
      const [coverage, known] = await Promise.all([zones.listCoverage(userId), zones.listConquests({ userId })]);
      const added = await recordConquered(userId, coverage, known);
      await runnerStats.saveStreak(userId, streakOf(await zones.listNewStreetWeeks(userId)));
      return {
        newZones: coverage
          .filter((zone) => isNews(added?.get(zone.id)))
          .sort((a, b) => added!.get(b.id)!.getTime() - added!.get(a.id)!.getTime())
          .map(toConqueredZone),
      };
    },

    async getCityZones(viewerId, areaId) {
      await tryToCut(areaId);
      const { byCity, territory } = await zonesOf(viewerId, [areaId]);
      return { territory, zones: byCity.get(areaId) ?? [] };
    },

    async getRunnerZones(viewerId) {
      const areaIds = await zones.listCutCities(viewerId);
      if (areaIds.length === 0) return { cities: [], territory: { zones: 0, meters: 0 } };
      const { byCity, territory } = await zonesOf(viewerId, areaIds);
      return { territory, cities: [...byCity].map(([areaId, list]) => ({ areaId, zones: list })) };
    },

    async cutCitiesAhead(limit, shouldStop, userId) {
      const areaIds = await zones.listCitiesToCut(limit, userId);
      for (const areaId of areaIds) {
        if (shouldStop()) return limit;
        // One city that cannot be cut must not keep the others waiting.
        await tryToCut(areaId);
      }
      return areaIds.length;
    },

    cutCity: (areaId) => zones.ensureZones(areaId),

    async nearestConquest(userId, withinMeters) {
      const areaIds = await zones.listRecentCities(userId, RECENT_CITY_DAYS);
      if (areaIds.length === 0) return null;
      const [coverage, known] = await Promise.all([
        zones.listCoverage(userId, areaIds),
        zones.listConquests({ userId }),
      ]);
      const held = new Set(known.map((conquest) => conquest.zoneId));
      const [nearest] = coverage
        .filter((zone) => zone.coveredMeters > 0 && !held.has(zone.id) && !isZoneConquered(zone))
        .map((zone) => ({ zone, remainingMeters: metersToConquer(zone) }))
        .filter(({ remainingMeters }) => remainingMeters <= withinMeters)
        .sort((a, b) => a.remainingMeters - b.remainingMeters);
      if (!nearest) return null;
      const { areaId, name, cityName, coveredMeters, totalMeters } = nearest.zone;
      return {
        areaId,
        name,
        cityName,
        remainingMeters: nearest.remainingMeters,
        share: Math.min(1, coveredMeters / totalMeters),
      };
    },

    async getHome(userId) {
      const [stats, latest] = await Promise.all([runnerStats.findStats(userId), zones.findLatestConquest(userId)]);
      return {
        streak: currentStreak({ weeks: stats?.streakWeeks ?? 0, lastWeek: stats?.streakLastWeek ?? null }, now()),
        latestZone:
          latest && isNews(latest.conqueredAt) ? { ...latest, conqueredAt: latest.conqueredAt.toISOString() } : null,
      };
    },
  };
}
