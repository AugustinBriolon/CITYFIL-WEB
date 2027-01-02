import type { CityCoverage } from "./street-coverage";

/** Past this distance from every city, the runner is elsewhere: keep the default city. */
export const NEAR_CITY_MAX_KM = 25;

const EARTH_RADIUS_KM = 6371;

export function distanceKm([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

/** The plannable city the runner stands in, else the closest one within reach, else null. */
export function nearestPlannableCity(cities: CityCoverage[], [lng, lat]: [number, number]): CityCoverage | null {
  let best: { city: CityCoverage; km: number } | null = null;
  for (const city of cities) {
    if (city.status !== "ready" || !city.bounds) continue;
    const [[west, south], [east, north]] = city.bounds;
    if (lng >= west && lng <= east && lat >= south && lat <= north) return city;
    const km = distanceKm([lng, lat], [(west + east) / 2, (south + north) / 2]);
    if (km <= NEAR_CITY_MAX_KM && (!best || km < best.km)) best = { city, km };
  }
  return best?.city ?? null;
}
