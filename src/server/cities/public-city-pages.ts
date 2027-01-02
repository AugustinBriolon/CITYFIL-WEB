import { placesToShow, type CityPlace } from "@/lib/cities/city-places";
import "server-only";

import { unstable_cache } from "next/cache";

import { isCityIndexable, runsToFinish } from "@/lib/cities/city-page-model";
import { climbOf, sampleLine, type RouteClimb } from "@/lib/cities/route-climb";
import type { CityGuide } from "@/lib/cities/city-guide";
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
/** Read around a city to keep {@link NEIGHBOURS_SHOWN}: the ones too small to index are left out. */
const NEIGHBOUR_CANDIDATES = 24;
/** Which cities are around one only changes when cities are imported: a month keeps crawlers off the database. */
const NEIGHBOURS_MAX_AGE_SECONDS = 30 * ONE_DAY_SECONDS;
/** Forgotten as soon as a city's places are measured, so they can be kept long. */
const PLACES_MAX_AGE_SECONDS = 30 * ONE_DAY_SECONDS;
/** Forgotten with the loop when the city is imported again. */
const CLIMB_MAX_AGE_SECONDS = 365 * ONE_DAY_SECONDS;
const RANKING_SHOWN = 10;

/** A city in a list (hub, département, sitemap). Dates are ISO strings: cached data goes through JSON. */
export type CityListing = Omit<PublicCity, "updatedAt" | "placesReadAt"> & {
  updatedAt: string;
  /** When its parks and watersides were last measured; missing from lists kept before ADR 0117. */
  placesReadAt?: string | null;
  department: Department | null;
  indexable: boolean;
};

export type CityPageData = {
  city: CityListing;
  runsToFinish: number;
  streets: { items: PublicStreet[] };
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
  placesReadAt: city.placesReadAt?.toISOString() ?? null,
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
  async (slug: string): Promise<Omit<CityPageData, "guide" | "neighbours" | "places"> | null> => {
    const { publicCities, conquest } = getServices();
    const city = await publicCities.findBySlug(slug);
    if (!city) return null;
    const [streets, board] = await Promise.all([
      publicCities.listLongestStreets(city.areaId, STREETS_SHOWN),
      conquest.getPublicCityBoard(city.areaId, city.streetLengthMeters, RANKING_SHOWN),
    ]);
    return {
      city: toListing(city),
      runsToFinish: runsToFinish(city.streetLengthMeters),
      streets: { items: streets },
      board,
    };
  },
);

/**
 * The nearest cities worth a search result. Apart from the city's figures, which an archived city keeps frozen since
 * before its neighbours were imported (ADR 0089, 0116).
 */
export const loadCityNeighbours = cached(
  "city-neighbours",
  NEIGHBOURS_MAX_AGE_SECONDS,
  async (areaId: number): Promise<CityNeighbour[]> =>
    (await getServices().publicCities.listNearestCities(areaId, NEIGHBOUR_CANDIDATES))
      .filter(isCityIndexable)
      .slice(0, NEIGHBOURS_SHOWN)
      .map(({ slug, name }) => ({ slug, name })),
);

/**
 * Parks, woods and watersides worth naming. Apart from the city's figures too: an archived city's are measured after
 * its page was frozen (ADR 0117). Whoever measures them again forgets what is kept here.
 */
export const loadCityPlaces = cached(
  "city-places",
  PLACES_MAX_AGE_SECONDS,
  async (areaId: number): Promise<CityPlace[]> => placesToShow(await getServices().cityPlaces.list(areaId)),
);

/**
 * Everything a city page shows, or null for a slug no city holds. The guide is read from disk on each render, out
 * of the data cache, which outlives deploys: a guide pushed today shows with the next deploy, not a day later.
 */
export async function loadCityPage(slug: string): Promise<CityPageData | null> {
  const figures = await loadCityFigures(slug);
  if (!figures) return null;
  const [neighbours, places, guide] = await Promise.all([
    loadCityNeighbours(figures.city.areaId),
    loadCityPlaces(figures.city.areaId),
    readCityGuide(figures.city.slug),
  ]);
  return { ...figures, neighbours, places, guide };
}

/** The city's streets as an SVG path, for its map image. */
export const loadCityStreetMap = cached(
  "city-street-map",
  ONE_DAY_SECONDS,
  async (areaId: number): Promise<CityStreetMap | null> => getServices().publicCities.streetMap(areaId),
);

export type CityRouteData = { city: CityListing; kilometres: RouteKilometres; start: RouteStart; loop: NewcomerLoop };

export type CityRoutePageData = CityRouteData & {
  /** Null outside France, or when the height service did not answer. */
  climb: RouteClimb | null;
  neighbours: CityNeighbour[];
};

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

/** How much a loop climbs: it only changes with the loop, so it is asked once (ADR 0118). Null outside France. */
export const loadRouteClimb = cached(
  "route-climb",
  CLIMB_MAX_AGE_SECONDS,
  async (slug: string, kilometres: RouteKilometres): Promise<RouteClimb | null> => {
    const route = await loadCityRoute(slug, kilometres);
    if (!route || route.city.countryCode !== "FR") return null;
    return climbOf(await getServices().elevation.fetchHeights(sampleLine(route.loop.coordinates)));
  },
);

/** Everything a suggested loop's page shows, or null when there is no such loop. */
export async function loadCityRoutePage(slug: string, kilometres: RouteKilometres): Promise<CityRoutePageData | null> {
  const route = await loadCityRoute(slug, kilometres);
  if (!route) return null;
  const [climb, neighbours] = await Promise.all([
    // The page stands without it; a failure is not kept, so the next render asks again.
    loadRouteClimb(slug, kilometres).catch((error: unknown) => {
      console.warn(`Climb of ${slug}, ${kilometres} km unknown`, error);
      return null;
    }),
    loadCityNeighbours(route.city.areaId),
  ]);
  return { ...route, climb, neighbours };
}

/** A city's centre, to find the one nearest a visitor in their own browser. */
export type CityCentre = [slug: string, longitude: number, latitude: number];

/** The centre of every city the loop generator offers. */
export const loadCityCentres = cached("city-centres", ONE_DAY_SECONDS, async (): Promise<CityCentre[]> => {
  const offered = new Set((await listCityPages()).filter((city) => city.indexable).map(({ slug }) => slug));
  return (await getServices().publicCities.listCentres()).filter(([slug]) => offered.has(slug));
});

const RANKING_ROWS = 20;

export type CityRankingsData = { largest: CityListing[]; asOf: string };

/** The city rankings page: computed once a day from every indexed city. */
export const loadCityRankings = cached("city-rankings", ONE_DAY_SECONDS, async (): Promise<CityRankingsData> => {
  const cities = (await getServices().publicCities.listCities()).map(toListing).filter((city) => city.indexable);
  const largest = cities
    .sort((a, b) => b.streetLengthMeters - a.streetLengthMeters || a.name.localeCompare(b.name, "fr"))
    .slice(0, RANKING_ROWS);
  return { largest, asOf: new Date().toISOString() };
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
    loadCityPlaces.forget(areaId),
    ...ROUTE_KILOMETRES.flatMap((kilometres) => [
      loadCityRoute.forget(slug, kilometres),
      loadRouteClimb.forget(slug, kilometres),
    ]),
  ]);
}
