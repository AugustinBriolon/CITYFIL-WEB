import { placesToShow, type CityPlace } from "@/lib/cities/city-places";
import "server-only";

import { unstable_cache } from "next/cache";

import { communityShare, isCityIndexable, runsToFinish, streetListKind } from "@/lib/cities/city-page-model";
import type { CityGuide } from "@/lib/cities/city-guide";
import { buildCityRankings, type CityRankings } from "@/lib/cities/city-rankings";
import { departmentOf, type Department } from "@/lib/cities/departments";
import { ROUTE_KILOMETRES, type RouteKilometres } from "@/lib/cities/city-routes";
import type {
  CityNeighbour,
  CityStreetMap,
  NewcomerLoop,
  PublicCity,
  PublicStreet,
  RouteStart,
} from "@/server/repositories/public-city-repository";
import type { PublicCityBoard } from "@/server/services/conquest-service";
import { findBinding } from "@/server/hosts/cloudflare";
import { getServices } from "@/server/services";

import { createBucketCache, type CacheBucket } from "./bucket-cache";
import { readCityGuide } from "./city-guides";

/** City pages change when runners run: a day is fresh enough, and keeps public traffic off the database. */
const ONE_DAY_SECONDS = 86_400;
/** In the Worker's bucket, past deploys (ADR 0088); in Next's own cache elsewhere. */
const cached = createBucketCache({
  findBucket: () => findBinding<CacheBucket>("CITY_STREETS"),
  fallback: (compute, name, maxAgeSeconds) =>
    unstable_cache(compute, [name], { revalidate: maxAgeSeconds, tags: ["public-cities"] }),
});
/** A newcomer's loop only changes when the city's streets are re-imported: a week keeps crawlers from replanning it daily (ADR 0056). */
export const ROUTE_REVALIDATE_SECONDS = 7 * ONE_DAY_SECONDS;
const STREETS_SHOWN = 10;
const NEIGHBOURS_SHOWN = 8;
const RANKING_SHOWN = 10;

/** A city in a list (hub, département, sitemap). Dates are ISO strings: cached data goes through JSON. */
export type CityListing = Omit<PublicCity, "updatedAt"> & {
  updatedAt: string;
  department: Department | null;
  indexable: boolean;
};

export type CityPageData = {
  city: CityListing;
  communityShare: number | null;
  runsToFinish: number;
  streets: { kind: "neverRun" | "longest"; items: PublicStreet[] };
  neighbours: CityNeighbour[];
  board: PublicCityBoard;
  /** Parks, woods and watersides worth naming, the largest first (ADR 0062); empty until the city's places are read. */
  places: CityPlace[];
  /** A local runner's guide to the city, when one is written. */
  guide: CityGuide | null;
};

const toListing = (city: PublicCity): CityListing => ({
  ...city,
  updatedAt: city.updatedAt.toISOString(),
  department: departmentOf(city.inseeCode),
  indexable: isCityIndexable(city),
});

/** Every city with a page. */
export const listCityPages = cached("city-pages", ONE_DAY_SECONDS, async (): Promise<CityListing[]> =>
  (await getServices().publicCities.listCities()).map(toListing),
);

/** The database part of a city page, cached a day. */
export const loadCityFigures = cached(
  "city-page",
  ONE_DAY_SECONDS,
  async (slug: string): Promise<Omit<CityPageData, "guide"> | null> => {
    const { publicCities, cityPlaces, conquest } = getServices();
    const city = await publicCities.findBySlug(slug);
    if (!city) return null;
    const kind = streetListKind(city);
    const [coveredMeters, streets, neighbours, board, places] = await Promise.all([
      publicCities.communityCoveredMeters(city.areaId),
      publicCities.listLongestStreets(city.areaId, { neverRun: kind === "neverRun", limit: STREETS_SHOWN }),
      publicCities.listNeighbours(city.areaId, NEIGHBOURS_SHOWN),
      conquest.getPublicCityBoard(city.areaId, city.streetLengthMeters, RANKING_SHOWN),
      cityPlaces.list(city.areaId),
    ]);
    return {
      city: toListing(city),
      communityShare: communityShare(city, coveredMeters),
      runsToFinish: runsToFinish(city.streetLengthMeters),
      streets: { kind, items: streets },
      neighbours,
      board,
      places: placesToShow(places),
    };
  },
);

/**
 * Everything a city page shows, or null for a slug no city holds. The guide is read from disk on each render, out
 * of the data cache, which outlives deploys: a guide pushed today shows with the next deploy, not a day later.
 */
export async function loadCityPage(slug: string): Promise<CityPageData | null> {
  const figures = await loadCityFigures(slug);
  return figures && { ...figures, guide: await readCityGuide(figures.city.slug) };
}

/** The city's streets as an SVG path, for its map image. */
export const loadCityStreetMap = cached(
  "city-street-map",
  ONE_DAY_SECONDS,
  async (areaId: number): Promise<CityStreetMap | null> => getServices().publicCities.streetMap(areaId),
);

export type CityRouteData = { city: CityListing; kilometres: RouteKilometres; start: RouteStart; loop: NewcomerLoop };

/**
 * A suggested loop of the city, planned once a week for someone who has never run it (ADR 0038, 0056). Null when
 * the city is unknown, not indexable (no loop is planned for a page no search result points to) or has no street
 * to start from.
 */
export const loadCityRoute = cached(
  "city-route",
  ROUTE_REVALIDATE_SECONDS,
  async (slug: string, kilometres: RouteKilometres): Promise<CityRouteData | null> => {
    const { publicCities } = getServices();
    const found = await publicCities.findBySlug(slug);
    const city = found && isCityIndexable(found) ? found : null;
    const start = city ? await publicCities.routeStart(city.areaId) : null;
    if (!city || !start) return null;
    const loop = await publicCities.planNewcomerLoop(city.areaId, kilometres * 1000, start);
    return loop ? { city: toListing(city), kilometres, start, loop } : null;
  },
);

const RANKING_ROWS = 20;

export type CityRankingsData = CityRankings<CityListing> & { asOf: string };

/** The city rankings page: computed once a day from every indexed city. */
export const loadCityRankings = cached("city-rankings", ONE_DAY_SECONDS, async (): Promise<CityRankingsData> => {
  const cities = (await getServices().publicCities.listCities()).map(toListing).filter((city) => city.indexable);
  const covered = await getServices().publicCities.communityCoveredMetersByCity(cities.map((city) => city.areaId));
  const bySlug = new Map(cities.map((city) => [city.slug, covered.get(city.areaId) ?? 0]));
  return { ...buildCityRankings(cities, bySlug, RANKING_ROWS), asOf: new Date().toISOString() };
});

/**
 * Keeps everything a city's pages show for good, before its streets leave the database (ADR 0089). False when there
 * is no bucket to keep it in: the streets must then stay.
 */
export async function freezeCityPages(slug: string, areaId: number): Promise<boolean> {
  const frozen = await Promise.all([
    loadCityFigures.freeze(slug),
    loadCityStreetMap.freeze(areaId),
    ...ROUTE_KILOMETRES.map((kilometres) => loadCityRoute.freeze(slug, kilometres)),
  ]);
  return frozen.every(Boolean);
}

/** Drops what a city's pages keep, once its streets are back: they are computed again on the next visit. */
export async function forgetCityPages(slug: string, areaId: number): Promise<void> {
  await Promise.all([
    loadCityFigures.forget(slug),
    loadCityStreetMap.forget(areaId),
    ...ROUTE_KILOMETRES.map((kilometres) => loadCityRoute.forget(slug, kilometres)),
  ]);
}
