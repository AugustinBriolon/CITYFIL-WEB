/** A city is complete when essentially every street is covered (float slack on the last centimetres). */
export const COMPLETE_SHARE = 0.999;

export function isCityComplete(share: number | null | undefined): boolean {
  return share != null && share >= COMPLETE_SHARE;
}

/**
 * Street metres in a month before a runner can be first of the month in a city or a neighbourhood: crossing it once is
 * not keeping it.
 */
export const KEEPER_MIN_METERS = 1_000;

export type ConquestRecord = {
  userId: string;
  completedAt: Date;
  completionDistanceMeters: number;
};

export type SeasonWindow = {
  start: Date;
  end: Date;
  /** Calendar month in UTC, e.g. "2026-10". */
  id: string;
};

/** Keeper crown resets on the first of each UTC month. */
export function keeperSeason(now: Date): SeasonWindow {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return { start, end, id: `${now.getUTCFullYear()}-${month}` };
}

/** The month before `now`'s, the one a new month has just closed. */
export function previousSeason(now: Date): SeasonWindow {
  return keeperSeason(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
}

/** The month a season id ("2026-11") names; null for anything else. */
export function seasonOf(id: string): SeasonWindow | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(id);
  return match ? keeperSeason(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))) : null;
}

/** Runs synced late still count for this long after the month: a Strava sync looks back a week, then half a day to match. */
const LATE_SYNC_MS = 7.5 * 24 * 60 * 60 * 1000;

/** From when a finished month is final: noon UTC on the 8th of the next one. */
export function finalFrom(season: SeasonWindow): Date {
  return new Date(season.end.getTime() + LATE_SYNC_MS);
}

export type CityTitles = {
  founderUserId: string | null;
  keeperUserId: string | null;
  /** Fewest GPS kilometres to reach 100%, then earliest completion. */
  conquerorUserIds: string[];
};

/**
 * Titles for one city. Completing first is Founder (permanent). Later 100%s still compete on efficiency (Conqueror).
 * Keeper is open to everyone: the most distinct streets run this month, finished city or not (ADR 0101).
 */
export function pickCityTitles(
  conquests: readonly ConquestRecord[],
  seasonMetersByUser: ReadonlyMap<string, number>,
): CityTitles {
  const founder = [...conquests].sort(byFounder)[0];
  const conquerorUserIds = [...conquests].sort(byConqueror).map((row) => row.userId);

  const [keeper] = [...seasonMetersByUser]
    .filter(([, meters]) => meters >= KEEPER_MIN_METERS)
    .sort(([oneId, one], [otherId, other]) => other - one || oneId.localeCompare(otherId));

  return { founderUserId: founder?.userId ?? null, keeperUserId: keeper?.[0] ?? null, conquerorUserIds };
}

function byFounder(a: ConquestRecord, b: ConquestRecord): number {
  return a.completedAt.getTime() - b.completedAt.getTime() || a.userId.localeCompare(b.userId);
}

function byConqueror(a: ConquestRecord, b: ConquestRecord): number {
  return (
    a.completionDistanceMeters - b.completionDistanceMeters ||
    a.completedAt.getTime() - b.completedAt.getTime() ||
    a.userId.localeCompare(b.userId)
  );
}
