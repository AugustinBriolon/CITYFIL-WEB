import { sql } from "drizzle-orm";
import type { Position } from "geojson";

import { WATERSIDE_METERS, type CityPlace, type PlaceKind } from "@/lib/cities/city-places";
import type { Database } from "@/server/db/client";

/** A place as OpenStreetMap draws it: the rings of a park or wood, or the lines of a waterway. */
export type PlaceShape = { kind: PlaceKind; name: string; lines: Position[][] };

/** At least {@link WATERSIDE_METERS} in degrees up to 77° of latitude: the box the spatial index searches. */
const WATERSIDE_BOX_DEGREES = 0.005;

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
};

export function createCityPlaceRepository(database: Database): CityPlaceRepository {
  return {
    async replace(areaId, shapes) {
      const input = JSON.stringify(
        shapes.map(({ kind, name, lines }) => ({
          kind,
          name,
          lines: lines.map((coordinates) => ({ type: "LineString", coordinates })),
        })),
      );
      await database.transaction(async (transaction) => {
        await transaction.execute(sql`DELETE FROM city_places WHERE area_id = ${areaId}`);
        await transaction.execute(sql`
          INSERT INTO city_places (area_id, kind, name, area_square_meters, path_meters)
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
                     FROM line JOIN street_segments AS segment
                       ON segment.area_id = ${areaId}
                      AND segment.path && ST_Expand(line.geom, ${WATERSIDE_BOX_DEGREES})
                      AND segment.highway IN ('pedestrian', 'footway', 'path')
                      AND ST_DWithin(segment.path::geography, line.geom::geography, ${WATERSIDE_METERS})
                     WHERE line.kind = shape.kind AND line.name = shape.name
                   ) AS near
                 ) ELSE (
                   SELECT sum(segment.length_meters) FROM street_segments AS segment
                   WHERE segment.area_id = ${areaId}
                     AND segment.highway <> 'steps'
                     AND segment.path && shape.geom
                     AND ST_Contains(shape.geom, ST_LineInterpolatePoint(segment.path, 0.5))
                 ) END, 0)
          FROM shape
          WHERE shape.geom IS NOT NULL AND NOT ST_IsEmpty(shape.geom)
        `);
        // Raw SQL on purpose: reading places must not move updated_at, the date the city pages show.
        await transaction.execute(sql`UPDATE areas SET places_imported_at = now() WHERE osm_relation_id = ${areaId}`);
      });
    },
    async list(areaId) {
      const rows = await database.execute<{
        kind: PlaceKind;
        name: string;
        area_square_meters: number | null;
        path_meters: number;
      }>(sql`SELECT kind, name, area_square_meters, path_meters FROM city_places WHERE area_id = ${areaId}`);
      return rows.map((row) => ({
        kind: row.kind,
        name: row.name,
        areaSquareMeters: row.area_square_meters === null ? null : Number(row.area_square_meters),
        pathMeters: Number(row.path_meters),
      }));
    },
    async listPending(limit) {
      const rows = await database.execute<{ area_id: number; name: string }>(sql`
        SELECT osm_relation_id::float8 AS area_id, name FROM areas
        WHERE slug IS NOT NULL AND street_length_meters > 0 AND places_imported_at IS NULL
          AND streets_archived_at IS NULL
        ORDER BY street_length_meters DESC
        LIMIT ${limit}
      `);
      return rows.map((row) => ({ areaId: Number(row.area_id), name: row.name }));
    },
  };
}
