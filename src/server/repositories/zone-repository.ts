import { sql } from "drizzle-orm";

import { zoneCount } from "@/lib/conquest/zones";
import { STREAK_MIN_NEW_METERS } from "@/lib/conquest/streak";
import { COVERAGE_RULES, type CoverageRules } from "@/server/coverage/coverage-rules";
import type { Database } from "@/server/db/client";

export type ZoneCoverage = {
  id: number;
  areaId: number;
  cityName: string;
  name: string;
  totalMeters: number;
  coveredMeters: number;
  strictCoveredMeters: number;
  /** Fully covered by runs Cityfil holds itself, the only ones other runners may be told about (ADR 0092). */
  ownStrictCoveredMeters: number;
  center: [number, number];
  bounds: [[number, number], [number, number]];
};

export type ZoneConquest = { userId: string; zoneId: number; conqueredAt: Date; ownConqueredAt: Date | null };

export type ZoneRepository = {
  /**
   * Splits the city into neighbourhoods the first time, and gives its streets one each. Streets imported again join
   * the neighbourhoods already there, so a conquest never moves. Costs one query when there is nothing to do.
   */
  ensureZones: (areaId: number) => Promise<void>;
  /** Cities where the runner covered streets that have no neighbourhood yet, most covered first. */
  listAreasToZone: (userId: string, limit: number) => Promise<number[]>;
  /** The runner's neighbourhoods: all of one city's, or, without `areaId`, those they covered a street of anywhere. */
  listCoverage: (userId: string, areaId?: number) => Promise<ZoneCoverage[]>;
  /** Outline of each neighbourhood of the city, as GeoJSON. */
  listOutlines: (areaId: number) => Promise<Map<number, GeoJSON.MultiPolygon | GeoJSON.Polygon>>;
  /** Records conquests, keeping the first date of each kind; returns the zones conquered for the first time. */
  recordConquests: (userId: string, zones: readonly { zoneId: number; own: boolean }[], at: Date) => Promise<number[]>;
  listConquests: (scope: { userId: string } | { areaId: number }) => Promise<ZoneConquest[]>;
  findLatestConquest: (
    userId: string,
  ) => Promise<{ id: number; areaId: number; name: string; cityName: string; conqueredAt: Date } | null>;
  /** Pairs of these zones that touch, whatever their city. */
  listBorders: (zoneIds: readonly number[]) => Promise<[number, number][]>;
  /** Distinct street metres each runner ran in each neighbourhood during [from, to), from Cityfil's own runs only. */
  listSeasonMeters: (
    areaId: number,
    from: Date,
    to: Date,
  ) => Promise<{ zoneId: number; userId: string; meters: number }[]>;
  /** Mondays (UTC) of the weeks in which the runner ran a street for the first time. */
  listNewStreetWeeks: (userId: string) => Promise<string[]>;
};

/** Web Mercator: equal in every direction around a point, so neighbourhoods come out round, not squeezed. */
const flat = (geometry: ReturnType<typeof sql>) => sql`ST_Transform(${geometry}, 3857)`;
const middle = sql`ST_LineInterpolatePoint(street.path, 0.5)`;
/** Commune outlines share their points in OSM; this only forgives rounding. */
const TOUCH_DEGREES = 0.00005;

const idArray = (ids: readonly number[]) =>
  sql`ARRAY[${sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )}]::bigint[]`;

export function createZoneRepository(database: Database, rules: CoverageRules = COVERAGE_RULES): ZoneRepository {
  /** The runner's credited segments (twins included, ADR 0023), each with its best share, from any run and own runs. */
  const creditedOf = (userId: string) => sql`(
    WITH mine AS MATERIALIZED (
      SELECT matched.segment_id, matched.covered_share, activities.start_date, activities.source = 'cityfil' AS own
      FROM activities
      JOIN activity_street_segments AS matched ON matched.activity_id = activities.strava_activity_id
      WHERE activities.user_id = ${userId}
    )
    SELECT segment_id, covered_share, start_date, own FROM mine
    UNION ALL
    SELECT twin.twin_id, mine.covered_share, mine.start_date, mine.own
    FROM mine JOIN street_segment_twins AS twin ON twin.segment_id = mine.segment_id
  )`;

  const softCredit = sql`
    CASE WHEN best.share >= ${rules.minCoveredShare}::float8 THEN 1.0
         WHEN best.share < ${rules.softCreditFloor}::float8 THEN 0.0
         ELSE (best.share - ${rules.softCreditFloor}::float8)
              / (${rules.minCoveredShare}::float8 - ${rules.softCreditFloor}::float8) END`;

  return {
    async ensureZones(areaId) {
      await database.transaction(async (transaction) => {
        // Two runners opening the same city must not split it twice.
        await transaction.execute(sql`SELECT pg_advisory_xact_lock(92, hashint8(${areaId}::bigint))`);
        const [state] = await transaction.execute<{ to_place: boolean; zoned: boolean }>(sql`
          SELECT EXISTS (
                   SELECT 1 FROM street_segments AS street
                   WHERE street.area_id = area.osm_relation_id AND street.counts_for_coverage AND street.zone_id IS NULL
                 ) AS to_place,
                 EXISTS (SELECT 1 FROM city_zones WHERE area_id = area.osm_relation_id) AS zoned
          FROM areas AS area
          -- Zero while its streets are still coming in: half a city must not be split.
          WHERE area.osm_relation_id = ${areaId} AND area.street_length_meters > 0
        `);
        if (!state?.to_place) return;
        if (!state.zoned) {
          const [size] = await transaction.execute<{ meters: number }>(sql`
            SELECT sum(length_meters)::float8 AS meters FROM street_segments
            WHERE area_id = ${areaId} AND counts_for_coverage
          `);
          const count = zoneCount(size?.meters ?? 0);
          await transaction.execute(sql`
            WITH street AS MATERIALIZED (
              SELECT ${flat(middle)} AS point
              FROM street_segments AS street
              WHERE street.area_id = ${areaId} AND street.counts_for_coverage
            ),
            grouped AS (SELECT point, ST_ClusterKMeans(point, ${count}::int) OVER () AS zone FROM street),
            center AS (SELECT zone, ST_Centroid(ST_Collect(point)) AS point FROM grouped GROUP BY zone),
            cell AS (
              SELECT (ST_Dump(ST_VoronoiPolygons(
                       ST_Collect(point), 0, (SELECT ${flat(sql`ST_Envelope(boundary)`)} FROM areas WHERE osm_relation_id = ${areaId})
                     ))).geom AS shape
              FROM center
            )
            INSERT INTO city_zones (area_id, name, center, boundary)
            SELECT ${areaId}, '', ST_Transform(center.point, 4326),
                   ST_Multi(${
                     count === 1
                       ? sql`area.boundary`
                       : sql`ST_CollectionExtract(ST_Intersection(area.boundary, ST_Transform(cell.shape, 4326)), 3)`
                   })
            FROM center
            JOIN areas AS area ON area.osm_relation_id = ${areaId}
            LEFT JOIN cell ON ST_Contains(cell.shape, center.point)
          `);
        }
        await transaction.execute(sql`
          UPDATE street_segments AS placed SET zone_id = nearest.zone_id
          FROM (
            SELECT street.id, zone.id AS zone_id
            FROM street_segments AS street
            CROSS JOIN LATERAL (
              SELECT id FROM city_zones WHERE area_id = ${areaId}
              ORDER BY ${flat(sql`center`)} <-> ${flat(middle)}, id LIMIT 1
            ) AS zone
            WHERE street.area_id = ${areaId} AND street.counts_for_coverage AND street.zone_id IS NULL
          ) AS nearest
          WHERE placed.id = nearest.id
        `);
        await transaction.execute(sql`
          UPDATE city_zones AS zone SET street_length_meters = coalesce(measured.meters, 0), updated_at = now()
          FROM city_zones AS listed
          LEFT JOIN (
            SELECT zone_id, sum(length_meters) AS meters FROM street_segments
            WHERE area_id = ${areaId} AND counts_for_coverage GROUP BY zone_id
          ) AS measured ON measured.zone_id = listed.id
          WHERE zone.id = listed.id AND listed.area_id = ${areaId}
        `);
        if (state.zoned) return;
        const [streets, zones] = await Promise.all([
          transaction.execute<{ zone_id: string; name: string; meters: number }>(sql`
            SELECT zone_id, name, sum(length_meters)::float8 AS meters FROM street_segments
            WHERE area_id = ${areaId} AND counts_for_coverage AND name IS NOT NULL
            GROUP BY zone_id, name ORDER BY meters DESC, name
          `),
          transaction.execute<{ id: string; city: string }>(sql`
            SELECT zone.id, area.name AS city FROM city_zones AS zone
            JOIN areas AS area ON area.osm_relation_id = zone.area_id WHERE zone.area_id = ${areaId} ORDER BY zone.id
          `),
        ]);
        const names = nameZones(
          zones.map((zone) => Number(zone.id)),
          streets.map((street) => ({ zoneId: Number(street.zone_id), name: street.name })),
          zones[0]?.city ?? "",
        );
        await transaction.execute(sql`
          UPDATE city_zones AS zone SET name = named.name
          FROM (VALUES ${sql.join(
            [...names].map(([id, name]) => sql`(${id}::bigint, ${name}::text)`),
            sql`, `,
          )}) AS named(id, name)
          WHERE zone.id = named.id
        `);
      });
    },

    async listAreasToZone(userId, limit) {
      const rows = await database.execute<{ area_id: string }>(sql`
        SELECT street.area_id
        FROM activities
        JOIN activity_street_segments AS matched ON matched.activity_id = activities.strava_activity_id
        JOIN street_segments AS street ON street.id = matched.segment_id
        JOIN areas ON areas.osm_relation_id = street.area_id AND areas.street_length_meters > 0
        WHERE activities.user_id = ${userId} AND street.counts_for_coverage AND street.zone_id IS NULL
        GROUP BY street.area_id ORDER BY count(*) DESC LIMIT ${limit}
      `);
      return rows.map((row) => Number(row.area_id));
    },

    async listCoverage(userId, areaId) {
      const rows = await database.execute<{
        id: string;
        area_id: string;
        city_name: string;
        name: string;
        total: number;
        covered: number | null;
        strict: number | null;
        own_strict: number | null;
        lng: number;
        lat: number;
        west: number;
        south: number;
        east: number;
        north: number;
      }>(sql`
        WITH best AS (
          SELECT segment_id, max(covered_share)::float8 AS share, max(covered_share) FILTER (WHERE own)::float8 AS own_share
          FROM ${creditedOf(userId)} AS credited GROUP BY segment_id
        ),
        covered AS (
          SELECT street.zone_id,
                 sum(street.length_meters * (${softCredit})) AS covered,
                 sum(street.length_meters) FILTER (WHERE best.share >= ${rules.minCoveredShare}::float8) AS strict,
                 sum(street.length_meters) FILTER (WHERE best.own_share >= ${rules.minCoveredShare}::float8) AS own_strict
          FROM best JOIN street_segments AS street ON street.id = best.segment_id
          WHERE street.counts_for_coverage AND street.zone_id IS NOT NULL
            ${areaId == null ? sql`` : sql`AND street.area_id = ${areaId}`}
          GROUP BY street.zone_id
        )
        SELECT zone.id, zone.area_id, area.name AS city_name, zone.name, zone.street_length_meters AS total,
               covered.covered::float8 AS covered, covered.strict::float8 AS strict, covered.own_strict::float8 AS own_strict,
               ST_X(zone.center)::float8 AS lng, ST_Y(zone.center)::float8 AS lat,
               ST_XMin(zone.boundary)::float8 AS west, ST_YMin(zone.boundary)::float8 AS south,
               ST_XMax(zone.boundary)::float8 AS east, ST_YMax(zone.boundary)::float8 AS north
        FROM city_zones AS zone
        JOIN areas AS area ON area.osm_relation_id = zone.area_id
        ${areaId == null ? sql`JOIN` : sql`LEFT JOIN`} covered ON covered.zone_id = zone.id
        WHERE zone.street_length_meters > 0 ${areaId == null ? sql`` : sql`AND zone.area_id = ${areaId}`}
        ORDER BY zone.id
      `);
      return rows.map((row) => ({
        id: Number(row.id),
        areaId: Number(row.area_id),
        cityName: row.city_name,
        name: row.name,
        totalMeters: row.total,
        coveredMeters: row.covered ?? 0,
        strictCoveredMeters: row.strict ?? 0,
        ownStrictCoveredMeters: row.own_strict ?? 0,
        center: [row.lng, row.lat],
        bounds: [
          [row.west, row.south],
          [row.east, row.north],
        ],
      }));
    },

    async listOutlines(areaId) {
      const rows = await database.execute<{ id: string; outline: string }>(sql`
        SELECT id, ST_AsGeoJSON(ST_SimplifyPreserveTopology(boundary, 0.00005), 5) AS outline
        FROM city_zones WHERE area_id = ${areaId}
      `);
      return new Map(rows.map((row) => [Number(row.id), JSON.parse(row.outline)]));
    },

    async recordConquests(userId, zones, at) {
      if (zones.length === 0) return [];
      const rows = await database.execute<{ zone_id: string; is_new: boolean }>(sql`
        INSERT INTO zone_conquests AS held (user_id, zone_id, conquered_at, own_conquered_at)
        VALUES ${sql.join(
          zones.map(
            ({ zoneId, own }) =>
              sql`(${userId}::uuid, ${zoneId}::bigint, ${at.toISOString()}::timestamptz, ${own ? at.toISOString() : null}::timestamptz)`,
          ),
          sql`, `,
        )}
        ON CONFLICT (user_id, zone_id) DO UPDATE
          SET own_conquered_at = coalesce(held.own_conquered_at, excluded.own_conquered_at)
        -- Zero only on a row this statement inserted.
        RETURNING zone_id, xmax = 0 AS is_new
      `);
      return rows.filter((row) => row.is_new).map((row) => Number(row.zone_id));
    },

    async listConquests(scope) {
      const rows = await database.execute<{
        user_id: string;
        zone_id: string;
        conquered_at: string | Date;
        own_conquered_at: string | Date | null;
      }>(sql`
        SELECT held.user_id, held.zone_id, held.conquered_at, held.own_conquered_at
        FROM zone_conquests AS held
        ${
          "userId" in scope
            ? sql`WHERE held.user_id = ${scope.userId}`
            : sql`JOIN city_zones AS zone ON zone.id = held.zone_id WHERE zone.area_id = ${scope.areaId}`
        }
        ORDER BY held.conquered_at, held.zone_id
      `);
      return rows.map((row) => ({
        userId: row.user_id,
        zoneId: Number(row.zone_id),
        conqueredAt: new Date(row.conquered_at),
        ownConqueredAt: row.own_conquered_at ? new Date(row.own_conquered_at) : null,
      }));
    },

    async findLatestConquest(userId) {
      const [row] = await database.execute<{
        id: string;
        area_id: string;
        name: string;
        city_name: string;
        conquered_at: string | Date;
      }>(sql`
        SELECT zone.id, zone.area_id, zone.name, area.name AS city_name, held.conquered_at
        FROM zone_conquests AS held
        JOIN city_zones AS zone ON zone.id = held.zone_id
        JOIN areas AS area ON area.osm_relation_id = zone.area_id
        WHERE held.user_id = ${userId}
        ORDER BY held.conquered_at DESC, zone.id DESC LIMIT 1
      `);
      if (!row) return null;
      return {
        id: Number(row.id),
        areaId: Number(row.area_id),
        name: row.name,
        cityName: row.city_name,
        conqueredAt: new Date(row.conquered_at),
      };
    },

    async listBorders(zoneIds) {
      if (zoneIds.length < 2) return [];
      const rows = await database.execute<{ one: string; other: string }>(sql`
        SELECT one.id AS one, other.id AS other
        FROM city_zones AS one
        JOIN city_zones AS other ON other.id > one.id AND ST_DWithin(one.boundary, other.boundary, ${TOUCH_DEGREES}::float8)
        WHERE one.id = ANY(${idArray(zoneIds)}) AND other.id = ANY(${idArray(zoneIds)})
      `);
      return rows.map((row) => [Number(row.one), Number(row.other)]);
    },

    async listSeasonMeters(areaId, from, to) {
      const rows = await database.execute<{ zone_id: string; user_id: string; meters: number }>(sql`
        SELECT zone_id, user_id, sum(length_meters)::float8 AS meters
        FROM (
          SELECT DISTINCT street.id, street.zone_id, street.length_meters, activities.user_id
          FROM street_segments AS street
          JOIN activity_street_segments AS matched ON matched.segment_id = street.id
          JOIN activities ON activities.strava_activity_id = matched.activity_id
          WHERE street.area_id = ${areaId} AND street.counts_for_coverage AND street.zone_id IS NOT NULL
            AND matched.covered_share >= ${rules.minCoveredShare}::float8
            AND activities.source = 'cityfil'
            AND activities.start_date >= ${from.toISOString()}::timestamptz
            AND activities.start_date < ${to.toISOString()}::timestamptz
        ) AS run
        GROUP BY zone_id, user_id
      `);
      return rows.map((row) => ({ zoneId: Number(row.zone_id), userId: row.user_id, meters: row.meters }));
    },

    async listNewStreetWeeks(userId) {
      const rows = await database.execute<{ week: string }>(sql`
        WITH first_run AS (
          SELECT segment_id, min(start_date) AS first_at FROM ${creditedOf(userId)} AS credited
          WHERE covered_share >= ${rules.minCoveredShare}::float8 GROUP BY segment_id
        )
        SELECT to_char(date_trunc('week', first_run.first_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS week
        FROM first_run JOIN street_segments AS street ON street.id = first_run.segment_id AND street.counts_for_coverage
        GROUP BY 1 HAVING sum(street.length_meters) >= ${STREAK_MIN_NEW_METERS}::float8
        ORDER BY 1
      `);
      return rows.map((row) => row.week);
    },
  };
}

/**
 * Each neighbourhood takes the name of its longest street, one no other neighbourhood took: longest first, so the
 * boulevard names the place it crosses most. `streets` come longest first. Alone, it is the city.
 */
export function nameZones(
  zoneIds: readonly number[],
  streets: readonly { zoneId: number; name: string }[],
  cityName: string,
): Map<number, string> {
  if (zoneIds.length === 1) return new Map([[zoneIds[0]!, cityName]]);
  const names = new Map<number, string>();
  const taken = new Set<string>();
  for (const { zoneId, name } of streets) {
    if (names.has(zoneId) || taken.has(name)) continue;
    names.set(zoneId, name);
    taken.add(name);
  }
  zoneIds.forEach((id, index) => {
    if (!names.has(id)) names.set(id, `${cityName} ${index + 1}`);
  });
  return names;
}
