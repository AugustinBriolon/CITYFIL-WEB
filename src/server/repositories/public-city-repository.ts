import { sql } from "drizzle-orm";

import type { Database } from "@/server/db/client";
import type { CityStreetFiles } from "@/server/streets/city-street-files";
import type { Position } from "geojson";

import { planOuting, type PlanSegment } from "@/lib/coverage/run-plan-route";
import { namedStreetCountSql } from "@/server/repositories/area-repository";
import { loadPlanSegments, NO_COVERED_SEGMENTS } from "@/server/repositories/coverage-repository";

/** A city as its public page shows it: figures only, never a runner's own streets. */
export type PublicCity = {
  areaId: number;
  slug: string;
  name: string;
  inseeCode: string | null;
  countryCode: string | null;
  streetLengthMeters: number;
  /** Distinct named streets that count for coverage. */
  streetCount: number;
  updatedAt: Date;
  /** When its parks and watersides were last measured (ADR 0062). */
  placesReadAt: Date | null;
};

export type PublicStreet = { name: string; lengthMeters: number };
export type CityNeighbour = { slug: string; name: string };
/** The city's streets as one SVG path in Web Mercator metres, with the box that frames it. */
export type CityStreetMap = { path: string; viewBox: string };

/** Where a suggested loop starts: on the street network, as near the city's centre as it gets. */
export type RouteStart = { lng: number; lat: number; streetName: string | null };

/** A loop planned for someone who has never run the city (ADR 0038). */
export type NewcomerLoop = {
  coordinates: Position[];
  pathMeters: number;
  /** Streets in the order the loop takes them, each once. */
  streetNames: string[];
};

/**
 * How long a city's streets stay in memory for its next loop (ADR 0065): the 5, 10 and 15 km loops of a city are
 * planned one after the other, and Paris takes about 20 s each.
 */
export const NEWCOMER_STREETS_TTL_MS = 5 * 60_000;

/** Read-only queries behind the public city pages (ADR 0037). Nothing here reads a runner or their runs (ADR 0113). */
export type PublicCityRepository = {
  /** Every city with a page: imported, with a slug. */
  listCities: () => Promise<PublicCity[]>;
  findBySlug: (slug: string) => Promise<PublicCity | null>;
  /** The public address of a city, or null for one with no page. */
  slugOf: (areaId: number) => Promise<string | null>;
  /** Longest named streets. */
  listLongestStreets: (areaId: number, limit: number) => Promise<PublicStreet[]>;
  /** The cities with a page around this one, the nearest centre first. */
  listNearestCities: (areaId: number, limit: number) => Promise<PublicCity[]>;
  /** Each city with a page and a point inside it, to the nearest hundred metres. */
  listCentres: () => Promise<[slug: string, longitude: number, latitude: number][]>;
  streetMap: (areaId: number) => Promise<CityStreetMap | null>;
  /** The point of the city's streets nearest its centre. */
  routeStart: (areaId: number) => Promise<RouteStart | null>;
  /** A loop of about `budgetMeters` from `start`, every street counted as new. */
  planNewcomerLoop: (areaId: number, budgetMeters: number, start: RouteStart) => Promise<NewcomerLoop | null>;
};

type CityRow = {
  area_id: number;
  slug: string;
  name: string;
  insee_code: string | null;
  country_code: string | null;
  street_length_meters: number;
  street_count: number;
  updated_at: Date | string;
  places_imported_at: Date | string | null;
};

const toPublicCity = (row: CityRow): PublicCity => ({
  areaId: Number(row.area_id),
  slug: row.slug,
  name: row.name,
  inseeCode: row.insee_code,
  countryCode: row.country_code,
  streetLengthMeters: Number(row.street_length_meters),
  streetCount: Number(row.street_count),
  updatedAt: new Date(row.updated_at),
  placesReadAt: row.places_imported_at === null ? null : new Date(row.places_imported_at),
});

const citySelect = (where: ReturnType<typeof sql>, order = sql`area.name`) => sql`
  SELECT area.osm_relation_id::float8 AS area_id, area.slug, area.name, area.insee_code, area.country_code,
         area.street_length_meters, area.updated_at, area.places_imported_at,
         -- An archived city's streets are gone: the count kept with it stands for them (ADR 0089).
         CASE WHEN area.streets_archived_at IS NULL THEN ${namedStreetCountSql(sql`area.osm_relation_id`)}
              ELSE coalesce(area.archived_street_count, 0) END AS street_count
  FROM areas AS area
  WHERE area.slug IS NOT NULL AND area.street_length_meters > 0 AND ${where}
  ORDER BY ${order}
`;

export function createPublicCityRepository(
  database: Database,
  now: () => number = Date.now,
  streetFiles?: CityStreetFiles,
): PublicCityRepository {
  // shortcut: one city only, so two cities planned in turns reload each time; keep several if pages ever do that.
  let lastStreets: { key: string; loadedAt: number; segments: Promise<PlanSegment[]> } | undefined;
  /** A newcomer's streets of the city, loaded once for the loops planned from the same start within minutes. */
  const newcomerStreets = (areaId: number, start: RouteStart) => {
    const key = `${areaId}:${start.lng}:${start.lat}`;
    if (lastStreets?.key !== key || now() - lastStreets.loadedAt > NEWCOMER_STREETS_TTL_MS) {
      const segments = loadPlanSegments(database, areaId, NO_COVERED_SEGMENTS, null, start, streetFiles);
      lastStreets = { key, loadedAt: now(), segments };
      // A failed load is not kept: the next loop asks the database again.
      segments.catch(() => {
        if (lastStreets?.segments === segments) lastStreets = undefined;
      });
    }
    return lastStreets.segments;
  };

  return {
    async listCities() {
      const rows = await database.execute<CityRow>(citySelect(sql`TRUE`));
      return rows.map(toPublicCity);
    },

    async findBySlug(slug) {
      const [row] = await database.execute<CityRow>(citySelect(sql`area.slug = ${slug}`));
      return row ? toPublicCity(row) : null;
    },

    async slugOf(areaId) {
      const [row] = await database.execute<{ slug: string | null }>(
        sql`SELECT slug FROM areas WHERE osm_relation_id = ${areaId}`,
      );
      return row?.slug ?? null;
    },

    async listLongestStreets(areaId, limit) {
      const rows = await database.execute<{ name: string; length_meters: number }>(sql`
        SELECT segment.name, sum(segment.length_meters)::float8 AS length_meters
        FROM street_segments AS segment
        WHERE segment.area_id = ${areaId} AND segment.counts_for_coverage AND segment.name IS NOT NULL
        GROUP BY segment.name
        ORDER BY length_meters DESC, segment.name
        LIMIT ${limit}
      `);
      return rows.map((row) => ({ name: row.name, lengthMeters: Number(row.length_meters) }));
    },

    async listNearestCities(areaId, limit) {
      const boundary = sql`(SELECT boundary FROM areas WHERE osm_relation_id = ${areaId})`;
      // The index finds the candidates by border (bordering cities are all at zero), then their centres order them.
      const rows = await database.execute<CityRow>(
        citySelect(
          sql`area.osm_relation_id IN (
            SELECT near.osm_relation_id FROM areas AS near
            WHERE near.osm_relation_id <> ${areaId} AND near.slug IS NOT NULL AND near.street_length_meters > 0
            ORDER BY near.boundary <-> ${boundary}
            LIMIT ${limit}
          )`,
          sql`ST_DistanceSphere(ST_Centroid(area.boundary), ST_Centroid(${boundary})), area.name`,
        ),
      );
      return rows.map(toPublicCity);
    },

    async listCentres() {
      const rows = await database.execute<{ slug: string; lng: number; lat: number }>(sql`
        SELECT slug, round(ST_X(centre)::numeric, 3)::float8 AS lng, round(ST_Y(centre)::numeric, 3)::float8 AS lat
        FROM (
          SELECT slug, ST_PointOnSurface(boundary) AS centre FROM areas
          WHERE slug IS NOT NULL AND street_length_meters > 0
        ) AS city
        ORDER BY slug
      `);
      return rows.map(({ slug, lng, lat }) => [slug, Number(lng), Number(lat)]);
    },

    async routeStart(areaId) {
      const [row] = await database.execute<{ lng: number; lat: number; name: string | null }>(sql`
        WITH centre AS (SELECT ST_PointOnSurface(boundary) AS point FROM areas WHERE osm_relation_id = ${areaId}),
        nearest AS (
          SELECT segment.name, ST_ClosestPoint(segment.path, centre.point) AS point
          FROM street_segments AS segment, centre
          WHERE segment.area_id = ${areaId} AND segment.counts_for_coverage
          ORDER BY segment.path <-> centre.point
          LIMIT 1
        )
        SELECT ST_X(point)::float8 AS lng, ST_Y(point)::float8 AS lat, name FROM nearest
      `);
      return row ? { lng: Number(row.lng), lat: Number(row.lat), streetName: row.name } : null;
    },

    async planNewcomerLoop(areaId, budgetMeters, start) {
      const segments = await newcomerStreets(areaId, start);
      const { route } = planOuting(segments, { budgetMeters, start: [start.lng, start.lat], loop: true });
      if (route.coordinates.length < 2) return null;
      const names = [start.streetName, ...route.maneuvers.map((maneuver) => maneuver.name)];
      return {
        coordinates: route.coordinates,
        pathMeters: route.pathMeters,
        streetNames: [...new Set(names.filter((name): name is string => Boolean(name)))],
      };
    },

    async streetMap(areaId) {
      // Web Mercator keeps the city's proportions; ~4 m simplification and relative, whole-metre moves keep the
      // file small. ST_AsSVG writes y downwards (negated), hence the box starting at -ymax.
      const [row] = await database.execute<{ path: string | null; x: number; y: number; w: number; h: number }>(sql`
        WITH city AS (
          SELECT ST_Simplify(ST_Transform(ST_LineMerge(ST_Collect(path)), 3857), 4) AS geom
          FROM street_segments
          WHERE area_id = ${areaId} AND counts_for_coverage
        )
        SELECT ST_AsSVG(geom, 1, 0) AS path, ST_XMin(geom)::float8 AS x, ST_YMax(geom)::float8 AS y,
               (ST_XMax(geom) - ST_XMin(geom))::float8 AS w, (ST_YMax(geom) - ST_YMin(geom))::float8 AS h
        FROM city
      `);
      if (!row?.path) return null;
      const box = [row.x, -row.y, row.w, row.h].map((value) => Math.round(Number(value)));
      return { path: row.path, viewBox: box.join(" ") };
    },
  };
}
