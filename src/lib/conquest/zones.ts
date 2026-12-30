/** Street length a neighbourhood aims for: one or two months of a median runner's new streets (ADR 0092). */
export const ZONE_TARGET_METERS = 10_000;

/** A city shorter than this is one neighbourhood: itself. */
export const SPLIT_CITY_METERS = 15_000;

/**
 * A neighbourhood is conquered here rather than at 100 %: one closed gate in ten kilometres of streets must not hold
 * it for good. The whole city still asks for every street.
 */
export const ZONE_CONQUERED_SHARE = 0.95;

export function zoneCount(streetLengthMeters: number): number {
  return streetLengthMeters < SPLIT_CITY_METERS ? 1 : Math.round(streetLengthMeters / ZONE_TARGET_METERS);
}

export function isZoneConquered(zone: { strictCoveredMeters: number; totalMeters: number }): boolean {
  return zone.totalMeters > 0 && zone.strictCoveredMeters >= ZONE_CONQUERED_SHARE * zone.totalMeters;
}

/** Metres of streets still to run in full before the neighbourhood is conquered. */
export function metersToConquer(zone: { strictCoveredMeters: number; totalMeters: number }): number {
  return Math.max(0, ZONE_CONQUERED_SHARE * zone.totalMeters - zone.strictCoveredMeters);
}

/** The runner's largest block of conquered neighbourhoods that touch each other, across city limits. */
export function largestTerritory(
  zones: readonly { id: number; totalMeters: number }[],
  borders: readonly (readonly [number, number])[],
): { zones: number; meters: number } {
  const neighbours = new Map<number, number[]>(zones.map(({ id }) => [id, []]));
  for (const [one, other] of borders) {
    neighbours.get(one)?.push(other);
    neighbours.get(other)?.push(one);
  }
  const metersOf = new Map(zones.map(({ id, totalMeters }) => [id, totalMeters]));
  const seen = new Set<number>();
  let best = { zones: 0, meters: 0 };
  for (const { id } of zones) {
    if (seen.has(id)) continue;
    seen.add(id);
    const block = [id];
    // Grows while it is read: every zone reached brings its own neighbours.
    for (const reached of block) {
      for (const next of neighbours.get(reached) ?? []) {
        if (seen.has(next) || !metersOf.has(next)) continue;
        seen.add(next);
        block.push(next);
      }
    }
    const meters = block.reduce((total, zone) => total + metersOf.get(zone)!, 0);
    if (meters > best.meters) best = { zones: block.length, meters };
  }
  return best;
}
