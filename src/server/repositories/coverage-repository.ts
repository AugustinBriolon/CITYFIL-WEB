import { sql, type SQL } from "drizzle-orm";

import { APPROACH_STREETS_DEGREES, BORDER_STREETS_DEGREES, type LngLat } from "@/lib/coverage/plan-start";
import type { CityCoverage, CoveredStreets } from "@/lib/coverage/street-coverage";
import {
  estimateFinishMeters,
  MAX_FINISH_BUDGET_METERS,
  planFocusedOuting,
  planOuting,
  type RunPlanManeuver,
  runPlanRouteToGeoJson,
  type PlanSegment,
} from "@/lib/coverage/run-plan-route";
import { COVERAGE_RULES, PLAUSIBLE_RUN, STREET_OFFSET, type CoverageRules } from "@/server/coverage/coverage-rules";
import type { Database } from "@/server/db/client";
import type { TileBox } from "@/server/repositories/area-repository";
import type { CityStreet, CityStreetFiles } from "@/server/streets/city-street-files";
import { PLAN_PATH_PRECISION, toPlanStreets } from "@/server/streets/plan-streets";

/**
 * Max runs rematched in one DB transaction. A run takes about 15 ms (measured 2026-12-19, its street offset measured
 * apart): a batch commits in a quarter of a second, so a new runner sees their first streets that soon, and batches
 * side by side spread a history over several processors (ADR 0084).
 */
export const MATCH_ACTIVITY_BATCH_SIZE = 16;
/** Corners per piece of a run's corridor: small enough that measuring a street against one costs next to nothing. */
const CORRIDOR_PIECE_VERTICES = 128;
/** Runs whose street offset is measured in one statement: about 10 ms each (ADR 0084). */
export const STREET_OFFSET_BATCH_SIZE = 64;
/** About 110 m of latitude, and 20 m of longitude up to 80° north or south. */
const NO_STREET_MARGIN_DEGREES = 0.001;

export type CoverageRepository = {
  /**
   * Matches up to {@link MATCH_ACTIVITY_BATCH_SIZE} unmatched runs (optionally for one user)
   * against street segments; returns how many were matched in this batch.
   */
  matchPendingActivities: (scope?: { userId: string }) => Promise<number>;
  /**
   * Measures the street offset of up to `limit` activities after `afterActivityId`, for runs matched before the
   * measure existed. Returns the last id seen, null once there is none left.
   */
  backfillStreetOffsets: (afterActivityId: string, limit: number) => Promise<string | null>;
  /**
   * Measures the street offset of up to {@link STREET_OFFSET_BATCH_SIZE} runs matched since it was last measured
   * (optionally one user's); returns how many. Matching leaves it for after, so a runner never waits on it (ADR 0084).
   */
  measurePendingStreetOffsets: (scope?: { userId: string }) => Promise<number>;
  /** True when at least one run still needs coverage matching (optionally for one user). */
  hasPendingMatch: (scope?: { userId: string }) => Promise<boolean>;
  /** Forces every run to be matched again, e.g. after a global rules change. */
  markAllActivitiesPending: () => Promise<void>;
  /**
   * Marks runs that already touched this city so they rematch after its streets are replaced.
   * Must run before `replaceArea` while the old segment rows still exist.
   */
  markActivitiesPendingForArea: (areaId: number) => Promise<void>;
  /**
   * Marks the runs of the city's runners that pass through a box, so they rematch against streets just
   * imported there. Returns how many were marked.
   */
  markActivitiesPendingInBox: (areaId: number, box: TileBox) => Promise<number>;
  /**
   * Rewrites `runner_city_coverage` (ADR 0059) from the matches as they stand: for one runner, or for everyone.
   * Matching does it for the runners it matched; anything else that changes matches or twins must call this.
   */
  refreshCityCoverage: (scope?: { userId: string }) => Promise<void>;
  /** Rows of `runner_city_coverage` that differ from what the matches give now; empty when the table is true. */
  findCityCoverageDrift: () => Promise<CityCoverageDrift[]>;
  listCityCoverage: (userId: string) => Promise<CityCoverage[]>;
  /** Covered street geometry per city (merged), for map layers; one city only when `areaId` is given. */
  getCoveredStreets: (userId: string, areaId?: number) => Promise<CoveredStreets>;
  /**
   * The athlete's runs that touch the city, cut at its boundary: per Strava id, the encoded polyline of each
   * stretch inside. A run that leaves the city and comes back has several.
   */
  listRunPartsInArea: (userId: string, areaId: number) => Promise<Map<string, string[]>>;
  /** Still-uncovered street geometry for one city (merged), for conquest map layers. */
  getUncoveredStreets: (userId: string, areaId: number) => Promise<CoveredStreets>;
  /** Centroid of still-uncovered street geometry — a practical “start here” for the next run. */
  getUncoveredFocus: (userId: string, areaId: number) => Promise<[number, number] | null>;
  /** Distance in meters from a point to each of the athlete's city boundaries (0 when inside). */
  listCityDistances: (userId: string, point: LngLat) => Promise<Map<number, number>>;
  /**
   * Continuous run route through unfinished streets (short covered bridges allowed),
   * sized to about `budgetMeters`. `targetMeters` is uncovered length along that path.
   * `salt` diversifies the start when the athlete regenerates; `start` anchors the route there.
   */
  getRunPlanStreets: (
    userId: string,
    areaId: number,
    budgetMeters: number,
    options?: RunPlanRequestOptions,
  ) => Promise<{
    streets: CoveredStreets;
    targetMeters: number;
    pathMeters: number;
    jumpCount: number;
    jumpMeters: number;
    /** True only when the athlete start was requested and successfully used on-network. */
    startsFromPosition: boolean;
    /** The route runs every unfinished street left in the city. */
    coversAll: boolean;
    /** Turn instructions, indexed on the route's coordinates. */
    maneuvers: RunPlanManeuver[];
    /** The neighbourhood asked for; null when none was, or when it is not one of this city's. */
    zone: { id: number; newMeters: number; conquers: boolean } | null;
  }>;
  /** Outing length that finishes the city from `start` (see `estimateFinishMeters`). */
  /** Length of one run that finishes the city: a loop back to the start unless `loop` is false. */
  getFinishMeters: (userId: string, areaId: number, start?: LngLat, loop?: boolean) => Promise<number | null>;
  /** GPS distance of every run that touched at least one street in the city. */
  sumActivityDistanceInArea: (userId: string, areaId: number) => Promise<number>;
  /** Metres of distinct streets each runner ran in these cities during [from, to). */
  listSeasonCoveredMeters: (
    areaIds: readonly number[],
    from: Date,
    to: Date,
  ) => Promise<{ areaId: number; userId: string; meters: number }[]>;
  /**
   * The runner's streets during [from, to), each once, in the cities of their profile (ADR 0101), and how many of
   * those metres they had never run before.
   */
  sumSeasonMeters: (userId: string, from: Date, to: Date) => Promise<{ meters: number; newMeters: number }>;
  /** The metres of `sumSeasonMeters` for every runner, to freeze a finished month; runners with nothing are absent. */
  listSeasonMeters: (from: Date, to: Date) => Promise<{ userId: string; meters: number }[]>;
  /** One city of the runner's profile, without any coverage maths: its name and street length. */
  findCityOnProfile: (userId: string, areaId: number) => Promise<{ name: string; totalMeters: number } | null>;
  /** Every city of the runner's profile, likewise without coverage maths. */
  listProfileCities: (userId: string) => Promise<{ areaId: number; totalMeters: number }[]>;
  /**
   * Soft-credit covered metres of every runner who has one of these cities on their profile (same maths as
   * `listCityCoverage`), for all of them in one query.
   */
  listCityRankings: (
    areaIds: readonly number[],
  ) => Promise<{ areaId: number; userId: string; coveredMeters: number }[]>;
};

/** One runner and city whose stored covered metres differ from the live ones; null where a side has no row. */
export type CityCoverageDrift = {
  userId: string;
  areaId: number;
  storedMeters: number | null;
  liveMeters: number | null;
};

/** `zoneId`: the neighbourhood whose streets come first (ADR 0095). */
export type RunPlanRequestOptions = { salt?: number; start?: LngLat; loop?: boolean; zoneId?: number };

/**
 * Every segment a run credits: the ones it matched, and their twin carriageways with the same share
 * (ADR 0023). Every read of coverage goes through this, so percentage, map, plans and city pages agree.
 */
export const CREDITED_SEGMENTS_SQL = sql`(
  SELECT activity_id, segment_id, covered_share FROM activity_street_segments
  UNION ALL
  SELECT matched.activity_id, twin.twin_id, matched.covered_share
  FROM activity_street_segments AS matched
  JOIN street_segment_twins AS twin ON twin.segment_id = matched.segment_id
)`;

/**
 * The streets each runner ran during [from, to), as (user_id, segment_id), twins included and each once: a loop run
 * twenty times in a month counts once (ADR 0101). The one definition behind every board of the month.
 * shortcut: reads every runner's runs of the window, fine for thousands of runs a month; filter by city past that.
 */
export function streetsRunDuring(from: Date, to: Date, minCoveredShare: number, runs: SQL = sql`true`): SQL {
  return sql`(
    WITH ran AS MATERIALIZED (
      SELECT DISTINCT activities.user_id, matched.segment_id
      FROM activities
      JOIN activity_street_segments AS matched ON matched.activity_id = activities.strava_activity_id
      WHERE activities.start_date >= ${from.toISOString()}::timestamptz
        AND activities.start_date < ${to.toISOString()}::timestamptz
        AND matched.covered_share >= ${minCoveredShare}::float8
        AND ${runs}
    )
    SELECT user_id, segment_id FROM ran
    UNION
    SELECT ran.user_id, twin.twin_id FROM ran JOIN street_segment_twins AS twin ON twin.segment_id = ran.segment_id
  )`;
}

/**
 * Streets reported unreachable are left out altogether: approved for everyone, pending for their reporter.
 * Reads the street as `segment`.
 */
function notReportedBy(plannerUserId: string | null): SQL {
  const pendingForPlanner = plannerUserId
    ? sql`OR (report.status = 'pending' AND report.user_id = ${plannerUserId})`
    : sql``;
  return sql`NOT EXISTS (
    SELECT 1 FROM street_reports AS report
    WHERE report.area_id = segment.area_id AND report.osm_way_id = segment.osm_way_id
      AND (report.status = 'approved' ${pendingForPlanner})
  )`;
}

/**
 * Plan input for a city: the whole city's streets, unfinished ones flagged (clipping to a pocket left plans short), plus the neighbouring cities' along its boundary and around a start outside it or
 * near its edge. Those count for nothing: they are how a street cut by the boundary carries on instead of ending there,
 * and how the plan reaches the city along streets rather than as the crow flies.
 */
export async function loadPlanSegments(
  database: Database,
  areaId: number,
  /** Ids of the segments already run: the runner's, or none for a page that plans for a newcomer. */
  coveredSegmentIds: ReturnType<typeof sql>,
  /** The runner planned for, whose pending street reports apply too; null for a page that plans for a newcomer. */
  plannerUserId: string | null,
  start?: { lng: number; lat: number },
  /** Where the city's streets are kept outside the database; without it they are read from the database each time. */
  streetFiles?: CityStreetFiles,
): Promise<PlanSegment[]> {
  const [cityStreets, approachStreets] = await Promise.all([
    readCityStreets(database, areaId, streetFiles),
    start ? loadApproachStreets(database, areaId, start) : [],
  ]);
  let streets = cityStreets;
  if (approachStreets.length > 0) {
    const known = new Set(cityStreets.map((street) => street.id));
    streets = [...cityStreets, ...approachStreets.filter((street) => !known.has(street.id))];
  }
  const areaIds = [...new Set(streets.map((street) => street.areaId))];
  const pendingForPlanner = plannerUserId
    ? sql`OR (report.status = 'pending' AND report.user_id = ${plannerUserId})`
    : sql``;
  // Only what differs from one runner to the next is asked of the database: a few ids, never a geometry.
  const [reported, run] = await Promise.all([
    database.execute<{ area_id: number; osm_way_id: number }>(sql`
      SELECT report.area_id::float8 AS area_id, report.osm_way_id::float8 AS osm_way_id
      FROM street_reports AS report
      WHERE report.area_id = ANY(ARRAY[${sql.join(
        areaIds.map((id) => sql`${id}`),
        sql`, `,
      )}]::bigint[])
        AND (report.status = 'approved' ${pendingForPlanner})
    `),
    database.execute<{ id: number }>(sql`
      SELECT segment.id::int AS id
      FROM street_segments AS segment
      WHERE segment.area_id = ${areaId} AND segment.id IN (${coveredSegmentIds})
    `),
  ]);
  const reportedWays = new Set(reported.map((row) => `${row.area_id}:${row.osm_way_id}`));
  const runIds = new Set(run.map((row) => row.id));
  return toPlanStreets(
    streets,
    areaId,
    (street) => runIds.has(street.id),
    (street) => reportedWays.has(`${street.areaId}:${street.osmWayId}`),
  );
}

type CityStreetRow = {
  id: number;
  area_id: number;
  osm_way_id: number;
  path: string;
  length_meters: number;
  counts_for_coverage: boolean;
  name: string | null;
};

/** Reads `street` as a row of `street_segments`. */
const CITY_STREET_COLUMNS = sql`
  street.id::int AS id, street.area_id::float8 AS area_id, street.osm_way_id::float8 AS osm_way_id,
  ST_AsEncodedPolyline(street.path, ${PLAN_PATH_PRECISION}::int) AS path, street.length_meters::float8 AS length_meters,
  street.counts_for_coverage AS counts_for_coverage, street.name AS name`;

const toCityStreet = (row: CityStreetRow): CityStreet => ({
  id: row.id,
  areaId: row.area_id,
  osmWayId: row.osm_way_id,
  path: row.path,
  lengthMeters: row.length_meters,
  countsForCoverage: Boolean(row.counts_for_coverage),
  name: row.name,
});

/** The city's streets and its neighbours' along its boundary: the same for everyone, whoever plans. */
async function loadCityStreets(database: Database, areaId: number): Promise<CityStreet[]> {
  // The boundary is cut into small pieces first: against the whole of it, the index offers every street in the
  // city's bounding box and each is measured against every point of the boundary (2.7 s for Paris, 0.08 s cut).
  const rows = await database.execute<CityStreetRow>(sql`
    SELECT ${CITY_STREET_COLUMNS}
    FROM street_segments AS street
    WHERE street.area_id = ${areaId}
    UNION ALL
    (SELECT DISTINCT ON (street.id) ${CITY_STREET_COLUMNS}
     FROM (SELECT ST_Subdivide(boundary, 32) AS geom FROM areas WHERE osm_relation_id = ${areaId}) AS piece
     JOIN street_segments AS street ON ST_DWithin(street.path, piece.geom, ${BORDER_STREETS_DEGREES}::float8)
     WHERE street.area_id <> ${areaId}
     ORDER BY street.id)
  `);
  return rows.map(toCityStreet);
}

/**
 * Other cities' streets around a start outside the city or near its edge: how the plan reaches it along streets, and
 * how a loop from the edge comes back by another way than it left (ADR 0100). None for a start well inside.
 */
async function loadApproachStreets(
  database: Database,
  areaId: number,
  start: { lng: number; lat: number },
): Promise<CityStreet[]> {
  const startPoint = sql`ST_SetSRID(ST_MakePoint(${start.lng}::float8, ${start.lat}::float8), 4326)`;
  const rows = await database.execute<CityStreetRow>(sql`
    SELECT ${CITY_STREET_COLUMNS}
    FROM street_segments AS street
    JOIN areas AS city ON city.osm_relation_id = ${areaId}
    WHERE street.path && ST_Expand(${startPoint}, ${APPROACH_STREETS_DEGREES}::float8)
      AND NOT ST_Covers(city.boundary, ST_Expand(${startPoint}, ${APPROACH_STREETS_DEGREES}::float8))
      AND street.area_id <> ${areaId}
  `);
  return rows.map(toCityStreet);
}

/** Bumped when the file's content changes shape, so every stored file is rewritten. */
const CITY_STREETS_FORMAT = 1;

/** Changes whenever the city or a neighbour along its boundary is imported again. */
async function cityStreetsVersion(database: Database, areaId: number): Promise<string> {
  const [row] = await database.execute<{ version: string | null }>(sql`
    SELECT md5(string_agg(
             near.osm_relation_id::text || ':' || near.updated_at::text || ':' || near.street_length_meters::text,
             ',' ORDER BY near.osm_relation_id
           )) AS version
    FROM areas AS city
    JOIN areas AS near ON ST_DWithin(near.boundary, city.boundary, ${BORDER_STREETS_DEGREES}::float8)
    WHERE city.osm_relation_id = ${areaId}
  `);
  return `${CITY_STREETS_FORMAT}:${row?.version ?? "none"}`;
}

/** From the city's file when it is current, else from the database, which then rewrites the file. */
async function readCityStreets(database: Database, areaId: number, files?: CityStreetFiles): Promise<CityStreet[]> {
  if (!files) return loadCityStreets(database, areaId);
  const version = await cityStreetsVersion(database, areaId);
  const stored = await files.read(areaId).catch((error: unknown) => {
    console.error(`City street file ${areaId} unreadable`, error);
    return null;
  });
  if (stored?.version === version) return stored.streets;
  const streets = await loadCityStreets(database, areaId);
  // A file that cannot be written costs the next plan a database read, nothing else.
  await files
    .write(areaId, { version, streets })
    .catch((error: unknown) => console.error(`City street file ${areaId} not written`, error));
  return streets;
}

/**
 * The trace a run is matched against streets with: the full one once its details were read, which keeps the ends
 * Strava hides around the runner's home, else the summary (ADR 0052).
 */
const MATCH_TRACE_SQL = sql`coalesce(nullif(full_polyline, ''), summary_polyline)`;

/**
 * `ST_Buffer(geography)` without its casts, which cost a third of it: the same statement PostGIS runs (buffered in
 * the metric projection it picks for the shape, then brought back), so the same corridor to the byte (ADR 0084).
 */
const metricBuffer = (path: SQL, meters: number) =>
  sql`ST_Transform(ST_Buffer(ST_Transform(${path}, _ST_BestSRID(${path}::geography)), ${meters}), 4326)`;

/** No segment run yet: plans for someone who has never run the city. */
export const NO_COVERED_SEGMENTS = sql`SELECT NULL::bigint WHERE false`;

/** Writes each activity's median distance from its trace points to the nearest street; null when it cannot be told. */
async function measureStreetOffsets(executor: Pick<Database, "execute">, activityIds: SQL): Promise<void> {
  await executor.execute(sql`
    UPDATE activities SET street_offset_meters = measured.median
    FROM (
      SELECT point.activity_id,
             CASE WHEN count(*) FILTER (WHERE nearest.meters < ${STREET_OFFSET.nearMeters}) >= ${STREET_OFFSET.minPoints}
               THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY nearest.meters)
                      FILTER (WHERE nearest.meters < ${STREET_OFFSET.nearMeters})
             END AS median
      FROM (
        SELECT strava_activity_id AS activity_id,
               (ST_DumpPoints(ST_LineFromEncodedPolyline(summary_polyline))).geom AS position
        FROM activities WHERE strava_activity_id IN (${activityIds}) AND summary_polyline <> ''
      ) AS point
      -- The index finds the nearest street in degrees; the distance kept is in metres.
      LEFT JOIN LATERAL (
        SELECT ST_Distance(point.position::geography, street.path::geography) AS meters
        FROM street_segments AS street ORDER BY street.path <-> point.position LIMIT 1
      ) AS nearest ON true
      GROUP BY point.activity_id
    ) AS measured
    WHERE activities.strava_activity_id = measured.activity_id
  `);
}

export function createCoverageRepository(
  database: Database,
  rules: CoverageRules = COVERAGE_RULES,
  streetFiles?: CityStreetFiles,
): CoverageRepository {
  /**
   * Map layers only, never coverage math: ~1 m simplification and 5 decimals (1.1 m) cut Paris's uncovered
   * layer from 2.2 MB to 0.8 MB with no visible change at street zoom (docs/audit/2026-11-data-audit.md).
   */
  const mapGeoJson = (lines: ReturnType<typeof sql>) =>
    sql`ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_LineMerge(ST_Collect(${lines})), 0.00001), 5)`;

  /**
   * {@link CREDITED_SEGMENTS_SQL} for one runner, with each run's start date. It starts from the runner's runs and
   * materializes their matches once: filtering the all-runners union afterwards scanned every match and every twin
   * (about 3 s on /api/mobile/me at 10 runners, 0.15 s this way).
   */
  const creditedSegmentsOf = (userId: string) => sql`(
    WITH mine AS MATERIALIZED (
      SELECT matched.segment_id, matched.covered_share, activities.start_date
      FROM activities
      JOIN activity_street_segments AS matched ON matched.activity_id = activities.strava_activity_id
      WHERE activities.user_id = ${userId}
    )
    SELECT segment_id, covered_share, start_date FROM mine
    UNION ALL
    SELECT twin.twin_id, mine.covered_share, mine.start_date
    FROM mine
    JOIN street_segment_twins AS twin ON twin.segment_id = mine.segment_id
  )`;

  /** Hard-covered segment ids (touched share ≥ minCoveredShare) — map layers and strict %. */
  const segmentsHardCoveredBy = (userId: string) => sql`
    SELECT covered.segment_id
    FROM ${creditedSegmentsOf(userId)} AS covered
    WHERE covered.covered_share >= ${rules.minCoveredShare}
  `;

  // Bound params are typed unknown; ::float8 avoids Postgres 42725 on unknown - unknown.
  const softCreditSql = (shareExpr: ReturnType<typeof sql>) => sql`
    CASE
      WHEN ${shareExpr} >= ${rules.minCoveredShare}::float8 THEN 1.0
      WHEN ${shareExpr} < ${rules.softCreditFloor}::float8 THEN 0.0
      ELSE (${shareExpr} - ${rules.softCreditFloor}::float8)
           / (${rules.minCoveredShare}::float8 - ${rules.softCreditFloor}::float8)
    END
  `;

  /**
   * Covered metres per runner and city, computed from the matches: the one definition of city coverage, which
   * `runner_city_coverage` stores (ADR 0059). `runners` is a query giving the runner ids to compute.
   */
  const cityCoverageOf = (runners: SQL) => sql`
    WITH mine AS MATERIALIZED (
      SELECT activities.user_id, matched.segment_id, matched.covered_share
      FROM activities
      JOIN activity_street_segments AS matched ON matched.activity_id = activities.strava_activity_id
      WHERE activities.user_id IN (${runners})
    ),
    credited AS (
      SELECT user_id, segment_id, covered_share FROM mine
      UNION ALL
      SELECT mine.user_id, twin.twin_id, mine.covered_share
      FROM mine
      JOIN street_segment_twins AS twin ON twin.segment_id = mine.segment_id
    ),
    shares AS (
      SELECT user_id, segment_id, max(covered_share)::float8 AS covered_share
      FROM credited
      GROUP BY user_id, segment_id
    )
    SELECT shares.user_id, segment.area_id,
           sum(segment.length_meters * (${softCreditSql(sql`shares.covered_share`)}))::float8 AS covered_meters,
           coalesce(
             sum(segment.length_meters) FILTER (WHERE shares.covered_share >= ${rules.minCoveredShare}::float8), 0
           )::float8 AS strict_covered_meters
    FROM shares
    JOIN street_segments AS segment ON segment.id = shares.segment_id
    WHERE segment.counts_for_coverage
    GROUP BY shares.user_id, segment.area_id
  `;

  /** Rewrites the stored coverage of `runners`; must run inside a transaction, after their matches were written. */
  async function storeCityCoverage(transaction: Pick<Database, "execute">, runners: SQL): Promise<void> {
    // One writer per runner at a time, in a fixed order: two refreshes of the same runner would otherwise each
    // store what they saw before the other's matches were committed.
    await transaction.execute(sql`
      SELECT pg_advisory_xact_lock(hashtextextended(runner.id::text, 59))
      FROM (SELECT DISTINCT listed.id FROM (${runners}) AS listed(id) ORDER BY listed.id) AS runner
    `);
    await transaction.execute(sql`DELETE FROM runner_city_coverage WHERE user_id IN (${runners})`);
    await transaction.execute(sql`
      INSERT INTO runner_city_coverage (user_id, area_id, covered_meters, strict_covered_meters)
      ${cityCoverageOf(runners)}
    `);
  }

  return {
    async hasPendingMatch(scope) {
      const [row] = await database.execute<{ pending: boolean }>(sql`
        SELECT EXISTS (
          SELECT 1 FROM activities
          WHERE coverage_matched_at IS NULL ${scope ? sql`AND user_id = ${scope.userId}` : sql``}
        ) AS pending
      `);
      return Boolean(row?.pending);
    },

    async matchPendingActivities(scope) {
      return database.transaction(async (transaction) => {
        const pending = await transaction.execute<{ id: string }>(sql`
          SELECT strava_activity_id AS id FROM activities
          WHERE coverage_matched_at IS NULL ${scope ? sql`AND user_id = ${scope.userId}` : sql``}
          ORDER BY strava_activity_id
          FOR UPDATE SKIP LOCKED
          LIMIT ${MATCH_ACTIVITY_BATCH_SIZE}
        `);
        if (pending.length === 0) return 0;
        const activityIds = sql.join(
          pending.map(({ id }) => sql`${id}::bigint`),
          sql`, `,
        );

        await transaction.execute(sql`DELETE FROM activity_street_segments WHERE activity_id IN (${activityIds})`);
        // MATERIALIZED forces each run's buffer to be computed once instead of once per segment row scanned.
        // Soft floor stores near-miss contact; hard map filter still uses minCoveredShare (ADR 0013).
        await transaction.execute(sql`
          WITH route AS MATERIALIZED (
            SELECT strava_activity_id AS activity_id, ST_LineFromEncodedPolyline(${MATCH_TRACE_SQL}) AS path,
                   -- Only where a full trace stands beside it: the same line twice more than doubles the corridor's
                   -- cost for the same corridor (ADR 0082).
                   CASE WHEN nullif(full_polyline, '') IS NOT NULL THEN ST_LineFromEncodedPolyline(summary_polyline) END
                     AS summary_path,
                   distance_meters, moving_time_seconds
            FROM activities WHERE strava_activity_id IN (${activityIds})
          ),
          -- The longer of what was declared and what was drawn: a short declared distance cannot excuse a long trace.
          measured AS MATERIALIZED (
            SELECT activity_id, path, summary_path, moving_time_seconds,
                   greatest(distance_meters, ST_Length(path::geography)) AS meters
            FROM route WHERE ST_NPoints(path) >= 2
          ),
          -- Only a run a person could have run earns streets (ADR 0048); any other is marked matched with none.
          corridor AS MATERIALIZED (
            -- Both traces together (ADR 0052): the full one adds the hidden ends, and the streets the summary
            -- already earned stay, where the two differ by a few metres. Cut into small pieces: a street is then
            -- measured against the few corners of the corridor around it, not against the whole run's outline.
            SELECT activity_id,
                   ST_Subdivide(${metricBuffer(sql`coalesce(ST_Collect(path, summary_path), path)`, rules.matchDistanceMeters)}, ${CORRIDOR_PIECE_VERTICES}) AS piece
            FROM measured
            WHERE moving_time_seconds > 0
              AND meters <= ${PLAUSIBLE_RUN.maxMeters}::float8
              AND meters / moving_time_seconds <= ${PLAUSIBLE_RUN.maxSpeedMps}::float8
              -- No street imported around either trace yet (a new runner's first pass): no corridor to build. The margin
              -- is wider than the corridor at any latitude with streets.
              AND EXISTS (
                SELECT 1 FROM street_segments AS near
                WHERE near.path
                      && ST_Expand(coalesce(ST_Collect(path, summary_path), path), ${NO_STREET_MARGIN_DEGREES})
              )
          ),
          -- The pieces do not overlap: a street's length inside the corridor is the sum of its lengths inside them.
          inside AS (
            SELECT corridor.activity_id, segment.id AS segment_id, segment.length_meters,
                   sum(ST_Length(ST_Intersection(segment.path, corridor.piece)::geography)) AS meters
            FROM corridor
            JOIN street_segments AS segment
              ON segment.path && corridor.piece AND ST_Intersects(segment.path, corridor.piece)
            WHERE segment.counts_for_coverage
            GROUP BY corridor.activity_id, segment.id, segment.length_meters
          )
          INSERT INTO activity_street_segments (activity_id, segment_id, covered_share)
          SELECT activity_id, segment_id, least(1.0, meters / nullif(length_meters, 0))
          FROM inside
          WHERE meters >= ${rules.softCreditFloor} * length_meters
        `);
        await transaction.execute(sql`
          UPDATE activities SET coverage_matched_at = now(), street_offset_pending = true
          WHERE strava_activity_id IN (${activityIds})
        `);
        await storeCityCoverage(
          transaction,
          sql`SELECT user_id FROM activities WHERE strava_activity_id IN (${activityIds})`,
        );
        return pending.length;
      });
    },

    async backfillStreetOffsets(afterActivityId, limit) {
      const batch = await database.execute<{ id: string }>(sql`
        SELECT strava_activity_id AS id FROM activities
        WHERE strava_activity_id > ${afterActivityId}::bigint ORDER BY strava_activity_id LIMIT ${limit}
      `);
      if (batch.length === 0) return null;
      await measureStreetOffsets(
        database,
        sql.join(
          batch.map(({ id }) => sql`${id}::bigint`),
          sql`, `,
        ),
      );
      return String(batch.at(-1)!.id);
    },

    async measurePendingStreetOffsets(scope) {
      return database.transaction(async (transaction) => {
        const pending = await transaction.execute<{ id: string }>(sql`
          SELECT strava_activity_id AS id FROM activities
          WHERE street_offset_pending ${scope ? sql`AND user_id = ${scope.userId}` : sql``}
          ORDER BY strava_activity_id
          FOR UPDATE SKIP LOCKED
          LIMIT ${STREET_OFFSET_BATCH_SIZE}
        `);
        if (pending.length === 0) return 0;
        const activityIds = sql.join(
          pending.map(({ id }) => sql`${id}::bigint`),
          sql`, `,
        );
        await measureStreetOffsets(transaction, activityIds);
        await transaction.execute(
          sql`UPDATE activities SET street_offset_pending = false WHERE strava_activity_id IN (${activityIds})`,
        );
        return pending.length;
      });
    },

    async markAllActivitiesPending() {
      await database.execute(sql`UPDATE activities SET coverage_matched_at = NULL`);
    },

    async markActivitiesPendingForArea(areaId) {
      await database.execute(sql`
        UPDATE activities
        SET coverage_matched_at = NULL
        WHERE strava_activity_id IN (
          SELECT DISTINCT activity_street_segments.activity_id
          FROM activity_street_segments
          JOIN street_segments ON street_segments.id = activity_street_segments.segment_id
          WHERE street_segments.area_id = ${areaId}
        )
      `);
    },

    async markActivitiesPendingInBox(areaId, box) {
      // Widened by the matching corridor: a run just outside the box still touches streets inside it.
      const rows = await database.execute(sql`
        UPDATE activities
        SET coverage_matched_at = NULL
        WHERE coverage_matched_at IS NOT NULL
          AND user_id IN (SELECT user_id FROM user_cities WHERE osm_relation_id = ${areaId})
          AND length(summary_polyline) > 0
          AND ST_Intersects(
            ST_LineFromEncodedPolyline(${MATCH_TRACE_SQL}),
            ST_Expand(
              ST_MakeEnvelope(${box.west}::float8, ${box.south}::float8, ${box.east}::float8, ${box.north}::float8, 4326),
              0.0005
            )
          )
        RETURNING strava_activity_id
      `);
      return rows.length;
    },

    async refreshCityCoverage(scope) {
      const runners = scope ? sql`SELECT ${scope.userId}::uuid` : sql`SELECT id FROM users`;
      await database.transaction((transaction) => storeCityCoverage(transaction, runners));
    },

    async findCityCoverageDrift() {
      const rows = await database.execute<{
        user_id: string;
        area_id: string;
        stored_meters: number | null;
        live_meters: number | null;
      }>(sql`
        WITH live AS (${cityCoverageOf(sql`SELECT id FROM users`)})
        SELECT coalesce(stored.user_id, live.user_id) AS user_id,
               coalesce(stored.area_id, live.area_id) AS area_id,
               stored.covered_meters AS stored_meters, live.covered_meters AS live_meters
        FROM runner_city_coverage AS stored
        FULL JOIN live ON live.user_id = stored.user_id AND live.area_id = stored.area_id
        WHERE stored.user_id IS NULL OR live.user_id IS NULL
           OR abs(stored.covered_meters - live.covered_meters) > 0.01
           OR abs(stored.strict_covered_meters - live.strict_covered_meters) > 0.01
      `);
      return rows.map((row) => ({
        userId: row.user_id,
        areaId: Number(row.area_id),
        storedMeters: row.stored_meters,
        liveMeters: row.live_meters,
      }));
    },

    async listCityCoverage(userId) {
      const rows = await database.execute<{
        area_id: string;
        name: string;
        status: "pending" | "matching" | "ready";
        covered_meters: number;
        strict_covered_meters: number;
        total_meters: number;
        west: number | null;
        south: number | null;
        east: number | null;
        north: number | null;
        import_progress: number | null;
      }>(sql`
        -- Stored when the runner's matches last changed (ADR 0059), not counted again on each read.
        WITH covered AS (
          SELECT area_id, covered_meters, strict_covered_meters
          FROM runner_city_coverage
          WHERE user_id = ${userId}
        )
        SELECT user_cities.osm_relation_id AS area_id,
               user_cities.name,
               CASE
                 WHEN coalesce(area.street_length_meters, 0) <= 0 THEN 'pending'
                 ELSE 'ready'
               END AS status,
               coalesce(covered.covered_meters, 0)::float8 AS covered_meters,
               coalesce(covered.strict_covered_meters, 0)::float8 AS strict_covered_meters,
               coalesce(area.street_length_meters, 0)::float8 AS total_meters,
               ST_XMin(coalesce(area.boundary, catalog.boundary))::float8 AS west,
               ST_YMin(coalesce(area.boundary, catalog.boundary))::float8 AS south,
               ST_XMax(coalesce(area.boundary, catalog.boundary))::float8 AS east,
               ST_YMax(coalesce(area.boundary, catalog.boundary))::float8 AS north,
               (
                 SELECT (count(*) FILTER (WHERE tile.status = 'done'))::float8 / nullif(count(*), 0)
                 FROM city_import_tiles AS tile
                 WHERE tile.osm_relation_id = user_cities.osm_relation_id
               ) AS import_progress
        FROM user_cities
        LEFT JOIN areas AS area ON area.osm_relation_id = user_cities.osm_relation_id
        LEFT JOIN city_catalog AS catalog ON catalog.osm_relation_id = user_cities.osm_relation_id
        LEFT JOIN covered ON covered.area_id = user_cities.osm_relation_id
        WHERE user_cities.user_id = ${userId}
        ORDER BY
          CASE WHEN coalesce(area.street_length_meters, 0) <= 0 THEN 1 ELSE 0 END,
          covered.covered_meters / nullif(area.street_length_meters, 0) DESC NULLS LAST,
          user_cities.name
      `);
      return rows.map((row) => ({
        areaId: Number(row.area_id),
        name: row.name,
        status: row.status,
        coveredMeters: row.covered_meters,
        strictCoveredMeters: row.strict_covered_meters,
        totalMeters: row.total_meters,
        importProgress: row.import_progress,
        bounds:
          row.west == null || row.south == null || row.east == null || row.north == null
            ? null
            : [
                [row.west, row.south],
                [row.east, row.north],
              ],
      }));
    },

    async getCoveredStreets(userId, areaId) {
      // Adjacent hard-covered segments are merged per area to keep the payload small.
      const rows = await database.execute<{ area_id: string; geometry: string }>(sql`
        SELECT segment.area_id, ${mapGeoJson(sql`segment.path`)} AS geometry
        FROM street_segments AS segment
        WHERE segment.counts_for_coverage
          ${areaId == null ? sql`` : sql`AND segment.area_id = ${areaId}`}
          AND segment.id IN (${segmentsHardCoveredBy(userId)})
        GROUP BY segment.area_id
      `);
      return {
        type: "FeatureCollection",
        features: rows.map((row) => ({
          type: "Feature",
          geometry: JSON.parse(row.geometry) as CoveredStreets["features"][number]["geometry"],
          properties: { areaId: Number(row.area_id) },
        })),
      };
    },

    async getUncoveredFocus(userId, areaId) {
      const rows = await database.execute<{ lng: number; lat: number }>(sql`
        SELECT ST_X(focus.pt)::float8 AS lng, ST_Y(focus.pt)::float8 AS lat
        FROM (
          SELECT ST_Centroid(ST_Collect(segment.path)) AS pt
          FROM street_segments AS segment
          WHERE segment.area_id = ${areaId}
            AND segment.counts_for_coverage
            AND segment.id NOT IN (${segmentsHardCoveredBy(userId)})
        ) AS focus
        WHERE focus.pt IS NOT NULL
      `);
      const row = rows[0];
      if (!row || !Number.isFinite(row.lng) || !Number.isFinite(row.lat)) return null;
      return [row.lng, row.lat];
    },

    async listRunPartsInArea(userId, areaId) {
      const rows = await database.execute<{ id: string; polyline: string }>(sql`
        WITH city AS (
          SELECT coalesce(area.boundary, catalog.boundary) AS boundary
          FROM (SELECT ${areaId}::bigint AS osm_relation_id) AS target
          LEFT JOIN areas AS area ON area.osm_relation_id = target.osm_relation_id
          LEFT JOIN city_catalog AS catalog ON catalog.osm_relation_id = target.osm_relation_id
        ),
        -- Cut segment by segment: a run that crosses itself makes ST_Intersection split it at every crossing.
        pieces AS (
          SELECT activities.strava_activity_id AS id, segment.path[1] AS n, piece.path[1] AS k, piece.geom
          FROM activities
          CROSS JOIN city
          CROSS JOIN LATERAL ST_DumpSegments(ST_LineFromEncodedPolyline(activities.summary_polyline)) AS segment
          CROSS JOIN LATERAL ST_Dump(ST_CollectionExtract(ST_Intersection(segment.geom, city.boundary), 2)) AS piece
          WHERE activities.user_id = ${userId}
            AND city.boundary IS NOT NULL
            AND activities.summary_polyline IS NOT NULL
            AND ST_Intersects(ST_LineFromEncodedPolyline(activities.summary_polyline), city.boundary)
        ),
        -- A new part starts wherever a piece does not continue the previous one (the run left the city).
        marked AS (
          SELECT *, CASE WHEN ST_Equals(ST_StartPoint(geom), lag(ST_EndPoint(geom)) OVER run) THEN 0 ELSE 1 END AS starts_part
          FROM pieces
          WINDOW run AS (PARTITION BY id ORDER BY n, k)
        ),
        numbered AS (
          SELECT *, sum(starts_part) OVER (PARTITION BY id ORDER BY n, k) AS part FROM marked
        )
        SELECT id, ST_AsEncodedPolyline(ST_MakeLine(geom ORDER BY n, k)) AS polyline
        FROM numbered
        GROUP BY id, part
        ORDER BY id, min(n)
      `);
      const parts = new Map<string, string[]>();
      for (const row of rows) {
        const id = String(row.id);
        parts.set(id, [...(parts.get(id) ?? []), row.polyline]);
      }
      return parts;
    },

    async getUncoveredStreets(userId, areaId) {
      const rows = await database.execute<{ geometry: string }>(sql`
        SELECT ${mapGeoJson(sql`segment.path`)} AS geometry
        FROM street_segments AS segment
        WHERE segment.area_id = ${areaId}
          AND segment.counts_for_coverage
          AND segment.id NOT IN (${segmentsHardCoveredBy(userId)})
      `);
      const geometry = rows[0]?.geometry;
      if (!geometry) {
        return { type: "FeatureCollection", features: [] };
      }
      return {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: JSON.parse(geometry) as CoveredStreets["features"][number]["geometry"],
            properties: { areaId },
          },
        ],
      };
    },

    async listCityDistances(userId, point) {
      const rows = await database.execute<{ area_id: string; distance_meters: number }>(sql`
        SELECT user_cities.osm_relation_id AS area_id,
               ST_Distance(
                 coalesce(area.boundary, catalog.boundary)::geography,
                 ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography
               )::float8 AS distance_meters
        FROM user_cities
        LEFT JOIN areas AS area ON area.osm_relation_id = user_cities.osm_relation_id
        LEFT JOIN city_catalog AS catalog ON catalog.osm_relation_id = user_cities.osm_relation_id
        WHERE user_cities.user_id = ${userId}
          AND coalesce(area.boundary, catalog.boundary) IS NOT NULL
      `);
      return new Map(rows.map((row) => [Number(row.area_id), row.distance_meters]));
    },

    async getRunPlanStreets(userId, areaId, budgetMeters, { salt = 0, start, loop = true, zoneId } = {}) {
      const budget = Math.max(500, Math.min(budgetMeters, 40_000));
      const [segments, zoneStreets] = await Promise.all([
        loadPlanSegments(database, areaId, segmentsHardCoveredBy(userId), userId, start, streetFiles),
        zoneId === undefined
          ? []
          : database.execute<{ id: number }>(sql`
              SELECT id::int AS id FROM street_segments WHERE area_id = ${areaId} AND zone_id = ${zoneId}
            `),
      ]);
      const options = {
        budgetMeters: budget,
        salt,
        start: start ? ([start.lng, start.lat] as [number, number]) : undefined,
        loop,
      };
      const focused =
        zoneStreets.length > 0
          ? planFocusedOuting(segments, options, new Set(zoneStreets.map((street) => street.id)))
          : null;
      const { route, startsFromPosition } = focused ?? planOuting(segments, options);
      return {
        streets: runPlanRouteToGeoJson(route, areaId) as CoveredStreets,
        targetMeters: route.uncoveredMeters,
        pathMeters: route.pathMeters,
        jumpCount: route.jumpCount,
        jumpMeters: route.jumpMeters,
        startsFromPosition,
        coversAll: route.coversAll,
        maneuvers: route.maneuvers,
        zone: focused && { id: zoneId!, newMeters: focused.focusMeters, conquers: focused.conquersFocus },
      };
    },

    async getFinishMeters(userId, areaId, start, loop = true) {
      // Most cities are far from finishable in one run: told from one sum, without loading a street. Only a street
      // whose name has a run piece can be credited by the planner as a twin, so the rest is a floor of what is left.
      const [floor] = await database.execute<{ meters: number }>(sql`
        WITH run AS MATERIALIZED (${segmentsHardCoveredBy(userId)})
        SELECT coalesce(sum(segment.length_meters), 0)::float8 AS meters
        FROM street_segments AS segment
        WHERE segment.area_id = ${areaId}
          AND segment.counts_for_coverage
          AND segment.id NOT IN (SELECT segment_id FROM run)
          AND ${notReportedBy(userId)}
          AND (segment.name IS NULL OR segment.name NOT IN (
            SELECT named.name FROM street_segments AS named
            WHERE named.area_id = ${areaId} AND named.counts_for_coverage AND named.name IS NOT NULL
              AND named.id IN (SELECT segment_id FROM run)
          ))
      `);
      if ((floor?.meters ?? 0) > MAX_FINISH_BUDGET_METERS) return null;
      const segments = await loadPlanSegments(
        database,
        areaId,
        segmentsHardCoveredBy(userId),
        userId,
        start,
        streetFiles,
      );
      // A loop by default, as the app plans: a budget that closes the loop also finishes an open run.
      return estimateFinishMeters(segments, start ? [start.lng, start.lat] : undefined, loop);
    },

    async sumActivityDistanceInArea(userId, areaId) {
      const rows = await database.execute<{ meters: number }>(sql`
        SELECT coalesce(sum(activities.distance_meters), 0)::float8 AS meters
        FROM activities
        WHERE activities.user_id = ${userId}
          AND EXISTS (
            SELECT 1
            FROM activity_street_segments AS covered
            JOIN street_segments AS segment ON segment.id = covered.segment_id
            WHERE covered.activity_id = activities.strava_activity_id
              AND segment.area_id = ${areaId}
          )
      `);
      return rows[0]?.meters ?? 0;
    },

    async findCityOnProfile(userId, areaId) {
      const rows = await database.execute<{ name: string; total_meters: number }>(sql`
        SELECT user_cities.name, coalesce(area.street_length_meters, 0)::float8 AS total_meters
        FROM user_cities
        LEFT JOIN areas AS area ON area.osm_relation_id = user_cities.osm_relation_id
        WHERE user_cities.user_id = ${userId} AND user_cities.osm_relation_id = ${areaId}
        LIMIT 1
      `);
      const row = rows[0];
      return row ? { name: row.name, totalMeters: row.total_meters } : null;
    },

    async listProfileCities(userId) {
      const rows = await database.execute<{ area_id: string; total_meters: number }>(sql`
        SELECT user_cities.osm_relation_id AS area_id, coalesce(area.street_length_meters, 0)::float8 AS total_meters
        FROM user_cities
        LEFT JOIN areas AS area ON area.osm_relation_id = user_cities.osm_relation_id
        WHERE user_cities.user_id = ${userId}
      `);
      return rows.map((row) => ({ areaId: Number(row.area_id), totalMeters: row.total_meters }));
    },

    async listCityRankings(areaIds) {
      if (areaIds.length === 0) return [];
      const areas = sql`ARRAY[${sql.join(
        areaIds.map((id) => sql`${id}`),
        sql`, `,
      )}]::int[]`;
      const rows = await database.execute<{ area_id: number; user_id: string; covered_meters: number }>(sql`
        SELECT stored.area_id::int AS area_id, stored.user_id, stored.covered_meters
        FROM runner_city_coverage AS stored
        JOIN user_cities ON user_cities.user_id = stored.user_id AND user_cities.osm_relation_id = stored.area_id
        WHERE stored.area_id = ANY(${areas})
      `);
      return rows.map((row) => ({
        areaId: Number(row.area_id),
        userId: row.user_id,
        coveredMeters: row.covered_meters,
      }));
    },

    async listSeasonCoveredMeters(areaIds, from, to) {
      if (areaIds.length === 0) return [];
      const rows = await database.execute<{ area_id: string; user_id: string; meters: number }>(sql`
        SELECT segment.area_id, ran.user_id, sum(segment.length_meters)::float8 AS meters
        FROM ${streetsRunDuring(from, to, rules.minCoveredShare)} AS ran
        JOIN street_segments AS segment ON segment.id = ran.segment_id AND segment.counts_for_coverage
        WHERE segment.area_id IN (${sql.join(
          areaIds.map((areaId) => sql`${areaId}`),
          sql`, `,
        )})
        GROUP BY segment.area_id, ran.user_id
      `);
      return rows.map((row) => ({ areaId: Number(row.area_id), userId: row.user_id, meters: row.meters }));
    },

    async sumSeasonMeters(userId, from, to) {
      const [row] = await database.execute<{ meters: number; new_meters: number }>(sql`
        WITH run AS (
          SELECT covered.segment_id, min(covered.start_date) AS first_at
          FROM ${creditedSegmentsOf(userId)} AS covered
          WHERE covered.covered_share >= ${rules.minCoveredShare}::float8
            AND covered.start_date < ${to.toISOString()}::timestamptz
          GROUP BY covered.segment_id
          HAVING max(covered.start_date) >= ${from.toISOString()}::timestamptz
        )
        SELECT coalesce(sum(segment.length_meters), 0)::float8 AS meters,
               coalesce(
                 sum(segment.length_meters) FILTER (WHERE run.first_at >= ${from.toISOString()}::timestamptz), 0
               )::float8 AS new_meters
        FROM run
        JOIN street_segments AS segment ON segment.id = run.segment_id AND segment.counts_for_coverage
        JOIN user_cities ON user_cities.user_id = ${userId} AND user_cities.osm_relation_id = segment.area_id
      `);
      return { meters: row?.meters ?? 0, newMeters: row?.new_meters ?? 0 };
    },

    async listSeasonMeters(from, to) {
      const rows = await database.execute<{ user_id: string; meters: number }>(sql`
        SELECT ran.user_id, sum(segment.length_meters)::float8 AS meters
        FROM ${streetsRunDuring(from, to, rules.minCoveredShare)} AS ran
        JOIN street_segments AS segment ON segment.id = ran.segment_id AND segment.counts_for_coverage
        JOIN user_cities ON user_cities.user_id = ran.user_id AND user_cities.osm_relation_id = segment.area_id
        GROUP BY ran.user_id
      `);
      return rows.map((row) => ({ userId: row.user_id, meters: row.meters }));
    },
  };
}
