import { sql, type SQL } from "drizzle-orm";
import type { Position } from "geojson";

import { WATERSIDE_METERS, type CityPlace, type PlaceKind } from "@/lib/cities/city-places";
import { COVERAGE_RULES } from "@/server/coverage/coverage-rules";
import type { Database } from "@/server/db/client";
import { insertSegmentsSql, type AreaStreet, type TileBox } from "@/server/repositories/area-repository";

/** A place as OpenStreetMap draws it: the rings of a park or wood, or the lines of a waterway. */
export type PlaceShape = { kind: PlaceKind; name: string; lines: Position[][] };

/** At least {@link WATERSIDE_METERS} in degrees up to 77° of latitude: the box the spatial index searches. */
const WATERSIDE_BOX_DEGREES = 0.005;

/** Streets sent to the database at once. */
const STREETS_PER_INSERT = 3_000;

/** Parks, woods and waterways of each city, kept as figures (ADR 0062). */
export type CityPlaceRepository = {
  /**
   * Replaces a city's places and marks it read. Shapes sharing a kind and a name are one place. Each is measured
   * against the city's own street segments: paths inside a park, car-free paths near a waterway.
   */
  replace: (areaId: number, shapes: readonly PlaceShape[]) => Promise<void>;
  /** A city's places, unsorted. */
  list: (areaId: number) => Promise<CityPlace[]>;
  /** Cities with a page and their streets whose places were never read, the largest first: places are measured on them. */
  listPending: (limit: number) => Promise<{ areaId: number; name: string }[]>;
  /** Archived cities (ADR 0089) whose places were never read, the largest first. */
  listArchivedPending: (limit: number) => Promise<{ areaId: number; name: string }[]>;
  /** The box of an archived city's boundary; null for a city that holds its streets. */
  archivedBox: (areaId: number) => Promise<TileBox | null>;
  /**
   * Measures an archived city's places on `streets`, held for the time of the measure only (ADR 0117). Stores them
   * with `write`, and answers them either way; null when the city is no longer archived.
   */
  measureArchived: (
    areaId: number,
    shapes: readonly PlaceShape[],
    streets: AreaStreet[],
    options: { write: boolean },
  ) => Promise<CityPlace[] | null>;
};

/** Measures shapes on the city's segments held in `streets`, as rows of `city_places`. */
function measureSql(areaId: number, shapes: readonly PlaceShape[], streets = sql`street_segments`) {
  const input = JSON.stringify(
    shapes.map(({ kind, name, lines }) => ({
      kind,
      name,
      lines: lines.map((coordinates) => ({ type: "LineString", coordinates })),
    })),
  );
  return sql`
    WITH line AS (
      SELECT item->>'kind' AS kind, item->>'name' AS name, ST_SetSRID(ST_GeomFromGeoJSON(line), 4326) AS geom
      FROM jsonb_array_elements(${input}::jsonb) AS item
      CROSS JOIN LATERAL jsonb_array_elements(item->'lines') AS line
    ), shape AS (
      SELECT kind, name,
             CASE WHEN kind = 'water' THEN ST_Collect(geom)
                  ELSE ST_CollectionExtract(ST_BuildArea(ST_Collect(geom)), 3) END AS geom
      FROM line
      GROUP BY kind, name
    )
    SELECT ${areaId}, shape.kind, shape.name,
           CASE WHEN shape.kind <> 'water' THEN ST_Area(shape.geom::geography) END,
           -- Two queries, not one CASE in a WHERE: the spatial index only serves a plain "&&" condition.
           coalesce(CASE WHEN shape.kind = 'water' THEN (
             SELECT sum(near.length_meters) FROM (
               -- Line by line, so each search box stays small; a segment near two lines counts once.
               SELECT DISTINCT segment.id, segment.length_meters
               FROM line JOIN ${streets} AS segment
                 ON segment.area_id = ${areaId}
                AND segment.path && ST_Expand(line.geom, ${WATERSIDE_BOX_DEGREES})
                AND segment.highway IN ('pedestrian', 'footway', 'path')
                AND ST_DWithin(segment.path::geography, line.geom::geography, ${WATERSIDE_METERS})
               WHERE line.kind = shape.kind AND line.name = shape.name
             ) AS near
           ) ELSE (
             SELECT sum(segment.length_meters) FROM ${streets} AS segment
             WHERE segment.area_id = ${areaId}
               AND segment.highway <> 'steps'
               AND segment.path && shape.geom
               AND ST_Contains(shape.geom, ST_LineInterpolatePoint(segment.path, 0.5))
           ) END, 0)
    FROM shape
    WHERE shape.geom IS NOT NULL AND NOT ST_IsEmpty(shape.geom)
  `;
}

/** Replaces a city's places with those `measured` selects, and marks it read. */
async function store(transaction: Pick<Database, "execute">, areaId: number, measured: SQL) {
  await transaction.execute(sql`DELETE FROM city_places WHERE area_id = ${areaId}`);
  await transaction.execute(sql`
    INSERT INTO city_places (area_id, kind, name, area_square_meters, path_meters) ${measured}
  `);
  // Raw SQL on purpose: reading places must not move updated_at, the date the city pages show.
  await transaction.execute(sql`UPDATE areas SET places_imported_at = now() WHERE osm_relation_id = ${areaId}`);
}

type PlaceRow = { kind: PlaceKind; name: string; area_square_meters: number | null; path_meters: number };

const toPlace = (row: PlaceRow): CityPlace => ({
  kind: row.kind,
  name: row.name,
  areaSquareMeters: row.area_square_meters === null ? null : Number(row.area_square_meters),
  pathMeters: Number(row.path_meters),
});

async function listPlaces(database: Pick<Database, "execute">, areaId: number): Promise<CityPlace[]> {
  const rows = await database.execute<PlaceRow>(
    sql`SELECT kind, name, area_square_meters, path_meters FROM city_places WHERE area_id = ${areaId}`,
  );
  return rows.map(toPlace);
}

export function createCityPlaceRepository(database: Database): CityPlaceRepository {
  async function listUnread(where: SQL, limit: number) {
    const rows = await database.execute<{ area_id: number; name: string }>(sql`
      SELECT osm_relation_id::float8 AS area_id, name FROM areas
      WHERE slug IS NOT NULL AND street_length_meters > 0 AND places_imported_at IS NULL AND ${where}
      ORDER BY street_length_meters DESC
      LIMIT ${limit}
    `);
    return rows.map((row) => ({ areaId: Number(row.area_id), name: row.name }));
  }

  return {
    async replace(areaId, shapes) {
      await database.transaction((transaction) => store(transaction, areaId, measureSql(areaId, shapes)));
    },
    async archivedBox(areaId) {
      const [box] = await database.execute<TileBox>(sql`
        SELECT ST_XMin(boundary)::float8 AS west, ST_YMin(boundary)::float8 AS south,
               ST_XMax(boundary)::float8 AS east, ST_YMax(boundary)::float8 AS north
        FROM areas WHERE osm_relation_id = ${areaId} AND streets_archived_at IS NOT NULL
      `);
      return box ? { west: box.west, south: box.south, east: box.east, north: box.north } : null;
    },
    async measureArchived(areaId, shapes, streets, { write }) {
      return database.transaction(async (transaction) => {
        // The row first: a runner's import of this city waits, or is seen here and leaves the places to the pipeline.
        const [area] = await transaction.execute<{ archived: boolean }>(sql`
          SELECT streets_archived_at IS NOT NULL AS archived FROM areas WHERE osm_relation_id = ${areaId} FOR UPDATE
        `);
        if (!area?.archived) return null;
        const held = sql`measured_streets`;
        const boundary = sql`(SELECT boundary FROM areas WHERE osm_relation_id = ${areaId})`;
        await transaction.execute(
          sql`CREATE TEMPORARY TABLE ${held} (LIKE street_segments INCLUDING ALL) ON COMMIT DROP`,
        );
        for (let from = 0; from < streets.length; from += STREETS_PER_INSERT) {
          const some = streets.slice(from, from + STREETS_PER_INSERT);
          await transaction.execute(insertSegmentsSql(areaId, some, boundary, COVERAGE_RULES.maxSegmentMeters, held));
        }
        await transaction.execute(sql`ANALYZE ${held}`);
        const measured = measureSql(areaId, shapes, held);
        if (!write) {
          const rows = await transaction.execute<PlaceRow>(sql`
            SELECT kind, name, area_square_meters, path_meters
            FROM (${measured}) AS place (area_id, kind, name, area_square_meters, path_meters)
          `);
          return rows.map(toPlace);
        }
        await store(transaction, areaId, measured);
        return listPlaces(transaction, areaId);
      });
    },
    list: (areaId) => listPlaces(database, areaId),
    listPending: (limit) => listUnread(sql`streets_archived_at IS NULL`, limit),
    listArchivedPending: (limit) => listUnread(sql`streets_archived_at IS NOT NULL`, limit),
  };
}
