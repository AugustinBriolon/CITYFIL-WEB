/** A named place to run in a city: a park, a wood, or a waterway with car-free paths along it (ADR 0062). */
export type PlaceKind = "park" | "forest" | "water";
export type CityPlace = {
  kind: PlaceKind;
  name: string;
  /** Null for a waterway. */
  areaSquareMeters: number | null;
  /** Paths inside the park or wood; car-free paths along the waterway. */
  pathMeters: number;
};

/** How near the water a car-free path must be to count as "along" it: a wide river's bank is far from its centre line. */
export const WATERSIDE_METERS = 120;
/** Below this a park is a square to cross, not a place to run. */
const MIN_PARK_PATH_METERS = 300;
const MIN_WATERSIDE_PATH_METERS = 500;
const PARKS_SHOWN = 6;
const WATERSIDES_SHOWN = 3;

/** The places worth naming on a city page: the parks with the most paths first, then the watersides. */
export function placesToShow(places: readonly CityPlace[]): CityPlace[] {
  const longest = (kept: CityPlace[], limit: number) =>
    kept.sort((a, b) => b.pathMeters - a.pathMeters).slice(0, limit);
  return [
    ...longest(
      places.filter((place) => place.kind !== "water" && place.pathMeters >= MIN_PARK_PATH_METERS),
      PARKS_SHOWN,
    ),
    ...longest(
      places.filter((place) => place.kind === "water" && place.pathMeters >= MIN_WATERSIDE_PATH_METERS),
      WATERSIDES_SHOWN,
    ),
  ];
}
