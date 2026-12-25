import { rankDescending, windowAround, type RankingWindow } from "./ranking";

/** Street metres a runner has credited, each street once: since the first run (all-time board) or this month (season). */
export type RunnerMeters = { userId: string; meters: number };

export type RankedRunnerMeters = RunnerMeters & { rank: number };

/** One city's coverage for one runner, as the city percentages already compute it. */
export type CityMeters = { areaId: number; coveredMeters: number };

/** A commune counts as explored from this many credited metres: brushing its edge on the way past is not enough. */
export const EXPLORED_COMMUNE_MIN_METERS = 1_000;

/** Unique street metres across cities: a metre counts the same in a commune as in a capital (ADR 0044). */
export function uniqueStreetMeters(cities: readonly CityMeters[]): number {
  return cities.reduce((total, city) => total + Math.max(0, city.coveredMeters), 0);
}

export function exploredCommunes(cities: readonly CityMeters[]): number {
  return cities.filter((city) => city.coveredMeters >= EXPLORED_COMMUNE_MIN_METERS).length;
}

/** Below this a board would print 0 m: not enough to be ranked. */
export const RANKED_MIN_METERS = 10;

/** Runners by metres; one who has run nothing is not ranked (ADR 0101). */
export function rankByMeters(runners: readonly RunnerMeters[]): RankedRunnerMeters[] {
  return rankDescending(
    runners.filter((runner) => runner.meters >= RANKED_MIN_METERS),
    (runner) => runner.meters,
  );
}

/** The first `limit` runners by metres plus the viewer, at 0 m after them when they are not ranked. */
export function rankRunnersByMeters(
  runners: readonly RunnerMeters[],
  viewerId: string,
  limit: number,
): RankingWindow<RankedRunnerMeters> {
  return windowAround(rankByMeters(runners), { userId: viewerId, meters: 0 }, limit);
}
