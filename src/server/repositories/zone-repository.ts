import { sql } from "drizzle-orm";

import { compassNames, DISTRICT_MAX_METERS, groupDistricts, splitLargeZone } from "@/lib/conquest/districts";
import { ZONE_CONQUERED_SHARE, zoneCount } from "@/lib/conquest/zones";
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
  /** Fully covered by runs Cityfil holds itself, the only ones a Founder title rests on (ADR 0092). */
  ownStrictCoveredMeters: number;
  center: [number, number];
  bounds: [[number, number], [number, number]];
};

export type ZoneConquest = {
  userId: string;
  zoneId: number;
  zoneMeters: number;
  conqueredAt: Date;
  ownConqueredAt: Date | null;
};

export type ZoneRepository = {
  /**
   * Splits the city into neighbourhoods the first time, and gives its streets one each. Streets imported again join
   * the neighbourhoods already there, so a conquest never moves. Costs one query when there is nothing to do.
   */
  ensureZones: (areaId: number) => Promise<void>;
  /**
   * Cuts what is still too large for one win, unless a runner conquered it: a conquest never moves. Returns how many
   * neighbourhoods were cut (ADR 0104).
   */
  splitLargeZones: (areaId: number) => Promise<number>;
  /** Cities where the runner covered streets that have no neighbourhood yet, most covered first. */
  listAreasToZone: (userId: string, limit: number) => Promise<number[]>;
  /** The runner's cities already cut into neighbourhoods. */
  listCutCities: (userId: string) => Promise<number[]>;
  /** Cities the runner ran in during the last `days` before their latest run: where they are likely to run next. */
  listRecentCities: (userId: string, days: number) => Promise<number[]>;
  /** Cities of this runner, or of any, still to cut: smallest first, so that nobody waits for it when opening one. */
  listCitiesToCut: (limit: number, userId?: string) => Promise<number[]>;
  /** The runner's neighbourhoods: all of these cities', or, without `areaIds`, those they covered a street of. */
  listCoverage: (userId: string, areaIds?: readonly number[]) => Promise<ZoneCoverage[]>;
  /** Outline of each neighbourhood of these cities, as GeoJSON. */
  listOutlines: (areaIds: readonly number[]) => Promise<Map<number, GeoJSON.MultiPolygon | GeoJSON.Polygon>>;
  /** Records conquests, keeping the first date of each kind; returns the zones conquered for the first time. */
  recordConquests: (
    userId: string,
    zones: readonly { zoneId: number; conqueredAt: Date; own: boolean }[],
    ownAt: Date,
  ) => Promise<number[]>;
  /** When the runs that conquered these neighbourhoods took place, however late Cityfil learnt of them. */
  listConquestDates: (userId: string, zoneIds: readonly number[]) => Promise<Map<number, Date>>;
  listConquests: (scope: { userId: string } | { areaIds: readonly number[] }) => Promise<ZoneConquest[]>;
  findLatestConquest: (
    userId: string,
  ) => Promise<{ id: number; areaId: number; name: string; cityName: string; conqueredAt: Date } | null>;
  /** Pairs of these zones that touch, whatever their city. */
  listBorders: (zoneIds: readonly number[]) => Promise<[number, number][]>;
  /**
   * Metres of distinct streets each runner ran in each neighbourhood: in all (`meters`), and during [from, to)
   * (`seasonMeters`). Every run counts, Strava's included, as on a city's board (ADR 0105).
   */
  listRunMeters: (
    areaIds: readonly number[],
    from: Date,
    to: Date,
  ) => Promise<{ zoneId: number; userId: string; meters: number; seasonMeters: number }[]>;
  /** Mondays (UTC) of the weeks in which the runner ran a street for the first time. */
  listNewStreetWeeks: (userId: string) => Promise<string[]>;
};

type Executor = Pick<Database, "execute">;

/** Web Mercator: equal in every direction around a point, so neighbourhoods come out round, not squeezed. */
const flat = (geometry: ReturnType<typeof sql>) => sql`ST_Transform(${geometry}, 3857)`;
const middle = sql`ST_LineInterpolatePoint(street.path, 0.5)`;
/** Never placed, or placed in a neighbourhood since dropped: a city is cut again by deleting its `city_zones`. */
const withoutZone = sql`NOT EXISTS (SELECT 1 FROM city_zones AS placed WHERE placed.id = street.zone_id)`;
/** Commune outlines share their points in OSM; this only forgives rounding. */
const TOUCH_DEGREES = 0.00005;
/** Where Web Mercator ends, for a part with no neighbour on that side. */
const MERCATOR_EDGE = 20_037_508;
/** Streets of one place this far apart, twice over, are drawn as one; the outline then stays this close to them. */
const OUTLINE_REACH_METERS = 300;
const OUTLINE_MARGIN_METERS = 150;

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
        await lockCity(transaction, areaId);
        const [state] = await transaction.execute<{ to_place: boolean; zoned: boolean }>(sql`
          SELECT EXISTS (
                   SELECT 1 FROM street_segments AS street
                   WHERE street.area_id = area.osm_relation_id AND street.counts_for_coverage
                     AND ${withoutZone}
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
          if (count === 1) await keepWhole(transaction, areaId);
          else if (!(await cutAlongDistricts(transaction, areaId))) await cutEvenly(transaction, areaId, count);
        }
        // By the outline drawn, or by the nearest one for a street along the city's edge.
        await transaction.execute(sql`
          UPDATE street_segments AS placed SET zone_id = nearest.zone_id
          FROM (
            SELECT street.id, zone.id AS zone_id
            FROM street_segments AS street
            CROSS JOIN LATERAL (
              SELECT id FROM city_zones WHERE area_id = ${areaId}
              ORDER BY ST_Distance(boundary, ${middle}), id LIMIT 1
            ) AS zone
            WHERE street.area_id = ${areaId} AND street.counts_for_coverage AND ${withoutZone}
          ) AS nearest
          WHERE placed.id = nearest.id
        `);
        await measureZones(transaction, areaId);
        if (!state.zoned) await splitLarge(transaction, areaId);
      });
    },

    splitLargeZones: (areaId) =>
      database.transaction(async (transaction) => {
        await lockCity(transaction, areaId);
        return splitLarge(transaction, areaId);
      }),

    async listAreasToZone(userId, limit) {
      const rows = await database.execute<{ area_id: string }>(sql`
        SELECT street.area_id
        FROM activities
        JOIN activity_street_segments AS matched ON matched.activity_id = activities.strava_activity_id
        JOIN street_segments AS street ON street.id = matched.segment_id
        JOIN areas ON areas.osm_relation_id = street.area_id AND areas.street_length_meters > 0
        WHERE activities.user_id = ${userId} AND street.counts_for_coverage AND ${withoutZone}
        GROUP BY street.area_id ORDER BY count(*) DESC LIMIT ${limit}
      `);
      return rows.map((row) => Number(row.area_id));
    },

    async listCutCities(userId) {
      const rows = await database.execute<{ id: string }>(sql`
        SELECT linked.osm_relation_id AS id FROM user_cities AS linked
        WHERE linked.user_id = ${userId}
          AND EXISTS (SELECT 1 FROM city_zones WHERE city_zones.area_id = linked.osm_relation_id)
        ORDER BY 1
      `);
      return rows.map((row) => Number(row.id));
    },

    async listRecentCities(userId, days) {
      const rows = await database.execute<{ area_id: string }>(sql`
        SELECT DISTINCT street.area_id
        FROM activities
        JOIN activity_street_segments AS matched ON matched.activity_id = activities.strava_activity_id
        JOIN street_segments AS street ON street.id = matched.segment_id
        WHERE activities.user_id = ${userId} AND activities.start_date > (
          SELECT max(start_date) FROM activities WHERE user_id = ${userId}
        ) - make_interval(days => ${days})
      `);
      return rows.map((row) => Number(row.area_id));
    },

    async listCitiesToCut(limit, userId) {
      const rows = await database.execute<{ id: string }>(sql`
        SELECT area.osm_relation_id AS id FROM areas AS area
        WHERE area.street_length_meters > 0 AND area.streets_archived_at IS NULL
          AND EXISTS (
            SELECT 1 FROM user_cities
            WHERE user_cities.osm_relation_id = area.osm_relation_id
              ${userId ? sql`AND user_cities.user_id = ${userId}` : sql``}
          )
          AND NOT EXISTS (SELECT 1 FROM city_zones WHERE city_zones.area_id = area.osm_relation_id)
        ORDER BY area.street_length_meters LIMIT ${limit}
      `);
      return rows.map((row) => Number(row.id));
    },

    async listCoverage(userId, areaIds) {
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
            ${areaIds ? sql`AND street.area_id = ANY(${idArray(areaIds)})` : sql``}
          GROUP BY street.zone_id
        )
        SELECT zone.id, zone.area_id, area.name AS city_name, zone.name, zone.street_length_meters AS total,
               covered.covered::float8 AS covered, covered.strict::float8 AS strict, covered.own_strict::float8 AS own_strict,
               ST_X(zone.center)::float8 AS lng, ST_Y(zone.center)::float8 AS lat,
               ST_XMin(zone.boundary)::float8 AS west, ST_YMin(zone.boundary)::float8 AS south,
               ST_XMax(zone.boundary)::float8 AS east, ST_YMax(zone.boundary)::float8 AS north
        FROM city_zones AS zone
        JOIN areas AS area ON area.osm_relation_id = zone.area_id
        ${areaIds ? sql`LEFT JOIN` : sql`JOIN`} covered ON covered.zone_id = zone.id
        WHERE zone.street_length_meters > 0 ${areaIds ? sql`AND zone.area_id = ANY(${idArray(areaIds)})` : sql``}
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

    async listOutlines(areaIds) {
      const rows = await database.execute<{ id: string; outline: string }>(sql`
        SELECT id, ST_AsGeoJSON(ST_SimplifyPreserveTopology(boundary, 0.00005), 5) AS outline
        FROM city_zones WHERE area_id = ANY(${idArray(areaIds)})
      `);
      return new Map(rows.map((row) => [Number(row.id), JSON.parse(row.outline)]));
    },

    async recordConquests(userId, zones, ownAt) {
      if (zones.length === 0) return [];
      const rows = await database.execute<{ zone_id: string; is_new: boolean }>(sql`
        INSERT INTO zone_conquests AS held (user_id, zone_id, conquered_at, own_conquered_at)
        VALUES ${sql.join(
          zones.map(
            ({ zoneId, conqueredAt, own }) =>
              sql`(${userId}::uuid, ${zoneId}::bigint, ${conqueredAt.toISOString()}::timestamptz, ${own ? ownAt.toISOString() : null}::timestamptz)`,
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

    async listConquestDates(userId, zoneIds) {
      if (zoneIds.length === 0) return new Map();
      const rows = await database.execute<{ zone_id: string; at: string | Date }>(sql`
        WITH first_run AS (
          SELECT segment_id, min(start_date) AS first_at FROM ${creditedOf(userId)} AS credited
          WHERE covered_share >= ${rules.minCoveredShare}::float8 GROUP BY segment_id
        ),
        filling AS (
          SELECT zone.id, first_run.first_at, zone.street_length_meters AS total,
                 sum(street.length_meters) OVER (PARTITION BY zone.id ORDER BY first_run.first_at) AS reached
          FROM first_run
          JOIN street_segments AS street ON street.id = first_run.segment_id AND street.counts_for_coverage
          JOIN city_zones AS zone ON zone.id = street.zone_id
          WHERE zone.id = ANY(${idArray(zoneIds)})
        )
        -- The last new street, when rounding leaves the sum a hair under the bar.
        SELECT id AS zone_id, coalesce(min(first_at) FILTER (WHERE reached >= ${ZONE_CONQUERED_SHARE}::float8 * total),
                                       max(first_at)) AS at
        FROM filling GROUP BY id
      `);
      return new Map(rows.map((row) => [Number(row.zone_id), new Date(row.at)]));
    },

    async listConquests(scope) {
      const rows = await database.execute<{
        user_id: string;
        zone_id: string;
        zone_meters: number;
        conquered_at: string | Date;
        own_conquered_at: string | Date | null;
      }>(sql`
        SELECT held.user_id, held.zone_id, zone.street_length_meters AS zone_meters, held.conquered_at,
               held.own_conquered_at
        FROM zone_conquests AS held
        JOIN city_zones AS zone ON zone.id = held.zone_id
        WHERE ${"userId" in scope ? sql`held.user_id = ${scope.userId}` : sql`zone.area_id = ANY(${idArray(scope.areaIds)})`}
        ORDER BY held.conquered_at, held.zone_id
      `);
      return rows.map((row) => ({
        userId: row.user_id,
        zoneId: Number(row.zone_id),
        zoneMeters: row.zone_meters,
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

    async listRunMeters(areaIds, from, to) {
      const rows = await database.execute<{
        zone_id: string;
        user_id: string;
        meters: number;
        season_meters: number;
      }>(sql`
        -- From the streets to their runs: from the runs, every runner's whole history is read for one city.
        WITH here AS MATERIALIZED (
          SELECT id, zone_id, length_meters FROM street_segments
          WHERE area_id = ANY(${idArray(areaIds)}) AND counts_for_coverage AND zone_id IS NOT NULL
        ),
        reached AS (
          SELECT id AS run_id, id FROM here
          UNION ALL
          SELECT twin.segment_id, here.id FROM here JOIN street_segment_twins AS twin ON twin.twin_id = here.id
        ),
        credited AS (
          SELECT activities.user_id, reached.id,
                 bool_or(activities.start_date >= ${from.toISOString()}::timestamptz
                         AND activities.start_date < ${to.toISOString()}::timestamptz) AS in_season
          FROM reached
          JOIN activity_street_segments AS matched ON matched.segment_id = reached.run_id
          JOIN activities ON activities.strava_activity_id = matched.activity_id
          WHERE matched.covered_share >= ${rules.minCoveredShare}::float8
          GROUP BY activities.user_id, reached.id
        )
        SELECT here.zone_id, credited.user_id, sum(here.length_meters)::float8 AS meters,
               coalesce(sum(here.length_meters) FILTER (WHERE credited.in_season), 0)::float8 AS season_meters
        FROM credited JOIN here ON here.id = credited.id
        GROUP BY here.zone_id, credited.user_id
      `);
      return rows.map((row) => ({
        zoneId: Number(row.zone_id),
        userId: row.user_id,
        meters: row.meters,
        seasonMeters: row.season_meters,
      }));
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

const lockCity = (transaction: Executor, areaId: number) =>
  transaction.execute(sql`SELECT pg_advisory_xact_lock(92, hashint8(${areaId}::bigint))`);

async function measureZones(transaction: Executor, areaId: number): Promise<void> {
  await transaction.execute(sql`
    UPDATE city_zones AS zone SET street_length_meters = coalesce(measured.meters, 0), updated_at = now()
    FROM city_zones AS listed
    LEFT JOIN (
      SELECT zone_id, sum(length_meters) AS meters FROM street_segments
      WHERE area_id = ${areaId} AND counts_for_coverage GROUP BY zone_id
    ) AS measured ON measured.zone_id = listed.id
    WHERE zone.id = listed.id AND listed.area_id = ${areaId}
  `);
}

/** Each part takes its streets, and an outline that follows them: a town's woods are nobody's neighbourhood. */
async function splitLarge(transaction: Executor, areaId: number): Promise<number> {
  const large = await transaction.execute<{ id: string; name: string }>(sql`
    SELECT zone.id, zone.name FROM city_zones AS zone
    WHERE zone.area_id = ${areaId} AND zone.street_length_meters > ${DISTRICT_MAX_METERS}::float8
      AND NOT EXISTS (SELECT 1 FROM zone_conquests AS held WHERE held.zone_id = zone.id)
    ORDER BY zone.id
  `);
  let cut = 0;
  for (const zone of large) {
    const streets = await transaction.execute<{ id: string; east: number; north: number; meters: number }>(sql`
      SELECT street.id, ST_X(${flat(middle)})::float8 AS east, ST_Y(${flat(middle)})::float8 AS north,
             street.length_meters::float8 AS meters
      FROM street_segments AS street
      WHERE street.area_id = ${areaId} AND street.zone_id = ${zone.id}::bigint AND street.counts_for_coverage
      ORDER BY street.id
    `);
    const parts = splitLargeZone(zone.name, streets);
    if (parts.length < 2) continue;
    for (const { name, box, members } of parts) {
      const ids = JSON.stringify(members.map((index) => streets[index]!.id));
      const edge = (value: number) => Math.max(-MERCATOR_EDGE, Math.min(MERCATOR_EDGE, value));
      await transaction.execute(sql`
        WITH mine AS (SELECT value::bigint AS id FROM jsonb_array_elements_text(${ids}::jsonb)),
        around AS (
          -- Wide enough to close the gaps between streets, then drawn back in. A piece of street is 50 m at most:
          -- its middle draws the same outline as the line, in a tenth of the time.
          SELECT ST_Buffer(ST_Buffer(ST_Collect(${middle})::geography, ${OUTLINE_REACH_METERS}::float8, 3),
                           ${OUTLINE_MARGIN_METERS - OUTLINE_REACH_METERS}::float8, 3)::geometry AS shape
          FROM mine JOIN street_segments AS street ON street.id = mine.id
        ),
        made AS (
          INSERT INTO city_zones (area_id, name, center, boundary)
          SELECT ${areaId}, ${name}, ST_PointOnSurface(part.shape), part.shape
          FROM (
            SELECT ST_Multi(ST_CollectionExtract(ST_Intersection(
                     ST_Intersection(whole.boundary, ST_MakeValid(around.shape)),
                     ST_Transform(ST_MakeEnvelope(${edge(box.west)}::float8, ${edge(box.south)}::float8,
                                                  ${edge(box.east)}::float8, ${edge(box.north)}::float8, 3857), 4326)
                   ), 3)) AS shape
            FROM city_zones AS whole CROSS JOIN around WHERE whole.id = ${zone.id}::bigint
          ) AS part
          RETURNING id
        )
        UPDATE street_segments AS placed SET zone_id = made.id
        FROM made CROSS JOIN mine WHERE placed.id = mine.id
      `);
    }
    await transaction.execute(sql`DELETE FROM city_zones WHERE id = ${zone.id}::bigint`);
    cut += 1;
  }
  if (cut > 0) await measureZones(transaction, areaId);
  return cut;
}

/** A city too small to cut is its own neighbourhood. */
async function keepWhole(transaction: Executor, areaId: number): Promise<void> {
  await transaction.execute(sql`
    INSERT INTO city_zones (area_id, name, center, boundary)
    SELECT osm_relation_id, name, ST_PointOnSurface(boundary), boundary FROM areas WHERE osm_relation_id = ${areaId}
  `);
}

/** The neighbourhoods people know, from INSEE's districts (ADR 0094); false when the city has fewer than two. */
async function cutAlongDistricts(transaction: Executor, areaId: number): Promise<boolean> {
  await transaction.execute(sql`
    CREATE TEMPORARY TABLE city_district ON COMMIT DROP AS
    SELECT (row_number() OVER (ORDER BY district.code) - 1)::int AS index, district.name, district.boundary AS shape
    FROM areas AS area
    JOIN districts AS district ON district.insee_code LIKE
      -- INSEE counts these three by arrondissement, under other codes than the commune's.
      CASE area.insee_code WHEN '75056' THEN '751__' WHEN '69123' THEN '6938_' WHEN '13055' THEN '132__'
                           ELSE area.insee_code END
    WHERE area.osm_relation_id = ${areaId}
  `);
  const [rows, borders] = await Promise.all([
    transaction.execute<{ name: string; meters: number; lng: number; lat: number }>(sql`
      SELECT district.name, coalesce(sum(street.length_meters), 0)::float8 AS meters,
             ST_X(ST_Centroid(district.shape))::float8 AS lng, ST_Y(ST_Centroid(district.shape))::float8 AS lat
      FROM city_district AS district
      LEFT JOIN street_segments AS street
        ON street.area_id = ${areaId} AND street.counts_for_coverage AND ST_Intersects(district.shape, ${middle})
      GROUP BY district.index, district.name, district.shape ORDER BY district.index
    `),
    transaction.execute<{ one: number; other: number; length: number }>(sql`
      SELECT one.index AS one, other.index AS other,
             ST_Perimeter(ST_Intersection(ST_Buffer(one.shape, ${TOUCH_DEGREES}::float8), other.shape))::float8 AS length
      FROM city_district AS one
      JOIN city_district AS other
        ON other.index > one.index AND ST_DWithin(one.shape, other.shape, ${TOUCH_DEGREES}::float8)
    `),
  ]);
  const groups = groupDistricts(
    rows.map(({ name, meters, lng, lat }) => ({ name, meters, center: [lng, lat] as const })),
    borders.map(({ one, other, length }) => [one, other, length] as const),
  );
  if (groups.length < 2) return false;
  const members = groups.flatMap(({ name, members }) => members.map((index) => ({ name, index })));
  await transaction.execute(sql`
    INSERT INTO city_zones (area_id, name, center, boundary)
    SELECT ${areaId}, cut.name, ST_PointOnSurface(cut.shape), cut.shape
    FROM (
      SELECT member.name, ST_Multi(ST_CollectionExtract(ST_Intersection(area.boundary, ST_Union(district.shape)), 3)) AS shape
      FROM jsonb_to_recordset(${JSON.stringify(members)}::jsonb) AS member(name text, index int)
      JOIN city_district AS district ON district.index = member.index
      JOIN areas AS area ON area.osm_relation_id = ${areaId}
      GROUP BY member.name, area.boundary
    ) AS cut
    WHERE NOT ST_IsEmpty(cut.shape)
    ORDER BY cut.name
  `);
  return true;
}

/** Without districts: `count` groups of streets of about the same length, named by where they lie in the city. */
async function cutEvenly(transaction: Executor, areaId: number, count: number): Promise<void> {
  const cells = await transaction.execute<{ id: string; east: number; north: number }>(sql`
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
    ),
    made AS (
      INSERT INTO city_zones (area_id, name, center, boundary)
      SELECT ${areaId}, '', ST_Transform(center.point, 4326),
             ST_Multi(ST_CollectionExtract(ST_Intersection(area.boundary, ST_Transform(cell.shape, 4326)), 3))
      FROM center
      JOIN areas AS area ON area.osm_relation_id = ${areaId}
      JOIN cell ON ST_Contains(cell.shape, center.point)
      RETURNING id, center
    )
    SELECT made.id, (ST_X(${flat(sql`made.center`)}) - ST_X(city.middle))::float8 AS east,
           (ST_Y(${flat(sql`made.center`)}) - ST_Y(city.middle))::float8 AS north
    FROM made CROSS JOIN (SELECT ST_Centroid(ST_Collect(point)) AS middle FROM center) AS city
    ORDER BY made.id
  `);
  const [city] = await transaction.execute<{ name: string }>(
    sql`SELECT name FROM areas WHERE osm_relation_id = ${areaId}`,
  );
  const names = compassNames(cells.map(({ east, north }) => ({ east, north }))).map((side) => `${city!.name} ${side}`);
  await transaction.execute(sql`
    UPDATE city_zones AS zone SET name = named.name
    FROM (VALUES ${sql.join(
      cells.map(({ id }, index) => sql`(${id}::bigint, ${names[index]!}::text)`),
      sql`, `,
    )}) AS named(id, name)
    WHERE zone.id = named.id
  `);
}
