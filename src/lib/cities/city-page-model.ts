import { isLatinName } from "./city-slug";

/** Below this many named streets a page says too little to be worth a search result (ADR 0037). */
export const MIN_STREETS_TO_INDEX = 20;
/** The run length behind "how many runs to finish the city". */
export const TYPICAL_RUN_METERS = 10_000;

/**
 * Whether a city page may appear in search results, the hub and the sitemap: enough named streets, and a name
 * French readers can search for (the pages are in French; a Seoul neighbourhood is not what they look for).
 */
export function isCityIndexable(city: { name: string; streetCount: number }): boolean {
  return city.streetCount >= MIN_STREETS_TO_INDEX && isLatinName(city.name);
}

/** Runs of {@link TYPICAL_RUN_METERS} that add up to the city's streets, rounded up. */
export function runsToFinish(streetLengthMeters: number): number {
  return Math.max(1, Math.ceil(streetLengthMeters / TYPICAL_RUN_METERS));
}
