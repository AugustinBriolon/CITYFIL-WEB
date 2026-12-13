import { and, count, desc, eq, sql } from "drizzle-orm";

import {
  STREET_REPORT_MAX_METERS,
  type PendingStreetReport,
  type StreetReportStatus,
  type StreetReportView,
} from "@/lib/streets/street-report";
import { RUNNABLE_HIGHWAY_TYPES } from "@/server/coverage/coverage-rules";
import type { Database } from "@/server/db/client";
import { areas, streetReports, users } from "@/server/db/schema";
import { storeStreetLengthSql, type TileBox } from "@/server/repositories/area-repository";

export type ReportedWay = { areaId: number; osmWayId: number };
export type NewStreetReportRow = ReportedWay & {
  userId: string;
  streetName: string | null;
  lng: number;
  lat: number;
  comment: string | null;
};

export type StreetReportRepository = {
  /** The street of the city nearest to the point, within {@link STREET_REPORT_MAX_METERS}. */
  findNearestWay: (
    areaId: number,
    point: { lng: number; lat: number },
  ) => Promise<{ osmWayId: number; name: string | null } | undefined>;
  /** True when this runner already reported the street (whatever became of it) or anyone's report was approved. */
  isAlreadyReported: (userId: string, way: ReportedWay) => Promise<boolean>;
  countPending: (userId: string) => Promise<number>;
  /** Null when this runner already has a report on that street, or `maxPending` pending ones. */
  create: (report: NewStreetReportRow, maxPending: number) => Promise<StreetReportView | null>;
  /** The runner's pending reports in the city and every approved one, one entry per street. */
  listForMap: (userId: string, areaId: number) => Promise<StreetReportView[]>;
  /** Every report waiting for a decision, newest first. */
  listPending: () => Promise<PendingStreetReport[]>;
  /**
   * Stores the decision and makes the street count, or stop counting, accordingly: its segments and the city
   * total, atomically. Null for an unknown report. `restoredBox` is the extent of a street that counts again:
   * runs matched while it did not must be matched again there.
   */
  review: (
    reportId: string,
    status: StreetReportStatus,
  ) => Promise<{ areaId: number; restoredBox: TileBox | null } | null>;
};

const pointSql = ({ lng, lat }: { lng: number; lat: number }) =>
  sql`ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)`;

const runnableHighways = sql`ARRAY[${sql.join(
  RUNNABLE_HIGHWAY_TYPES.map((highway) => sql`${highway}`),
  sql`, `,
)}]::text[]`;

export function createStreetReportRepository(database: Database): StreetReportRepository {
  async function selectViews(where: ReturnType<typeof sql>): Promise<StreetReportView[]> {
    // One entry per street: when a runner's pending report and an approved one meet, the approved one wins.
    const rows = await database.execute<{ id: string; status: StreetReportStatus; name: string | null; paths: string }>(
      sql`
        SELECT DISTINCT ON (report.osm_way_id)
               report.id, report.status, report.street_name AS name,
               coalesce((
                 SELECT json_agg(ST_AsGeoJSON(segment.path, 6)::json -> 'coordinates' ORDER BY segment.id)
                 FROM street_segments AS segment
                 WHERE segment.area_id = report.area_id AND segment.osm_way_id = report.osm_way_id
               ), '[]'::json)::text AS paths
        FROM street_reports AS report
        WHERE ${where}
        ORDER BY report.osm_way_id, (report.status = 'approved') DESC, report.created_at
      `,
    );
    return rows.map((row) => ({ ...row, paths: JSON.parse(row.paths) as number[][][] }));
  }

  return {
    async findNearestWay(areaId, point) {
      // A street taken out by an approved report still resolves, so reporting it again answers "already reported".
      // The box (0.001° is over 30 m up to 74° of latitude) lets the spatial index do the first cut.
      const [row] = await database.execute<{ osm_way_id: string; name: string | null }>(sql`
        SELECT segment.osm_way_id, segment.name
        FROM street_segments AS segment
        WHERE segment.area_id = ${areaId}
          AND segment.path && ST_Expand(${pointSql(point)}, 0.001)
          AND ST_DWithin(segment.path::geography, ${pointSql(point)}::geography, ${STREET_REPORT_MAX_METERS})
          AND (
            segment.counts_for_coverage
            OR EXISTS (
              SELECT 1 FROM street_reports AS report
              WHERE report.area_id = segment.area_id AND report.osm_way_id = segment.osm_way_id
                AND report.status = 'approved'
            )
          )
        ORDER BY ST_Distance(segment.path::geography, ${pointSql(point)}::geography)
        LIMIT 1
      `);
      return row ? { osmWayId: Number(row.osm_way_id), name: row.name } : undefined;
    },

    async isAlreadyReported(userId, { areaId, osmWayId }) {
      const [row] = await database.execute<{ reported: boolean }>(sql`
        SELECT EXISTS (
          SELECT 1 FROM street_reports
          WHERE area_id = ${areaId} AND osm_way_id = ${osmWayId} AND (user_id = ${userId} OR status = 'approved')
        ) AS reported
      `);
      return Boolean(row?.reported);
    },

    async countPending(userId) {
      const [row] = await database
        .select({ total: count() })
        .from(streetReports)
        .where(and(eq(streetReports.userId, userId), eq(streetReports.status, "pending")));
      return row?.total ?? 0;
    },

    async create({ lng, lat, ...report }, maxPending) {
      // One runner's reports wait for each other, so reports sent together cannot all pass the count.
      const created = await database.transaction(async (transaction) => {
        await transaction.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`street_reports:${report.userId}`}))`);
        const [pending] = await transaction
          .select({ total: count() })
          .from(streetReports)
          .where(and(eq(streetReports.userId, report.userId), eq(streetReports.status, "pending")));
        if ((pending?.total ?? 0) >= maxPending) return undefined;
        const [row] = await transaction
          .insert(streetReports)
          .values({ ...report, point: pointSql({ lng, lat }) })
          .onConflictDoNothing()
          .returning({ id: streetReports.id });
        return row;
      });
      if (!created) return null;
      const [view] = await selectViews(sql`report.id = ${created.id}`);
      return view ?? null;
    },

    listForMap(userId, areaId) {
      return selectViews(sql`
        report.area_id = ${areaId}
        AND (report.status = 'approved' OR (report.status = 'pending' AND report.user_id = ${userId}))
      `);
    },

    listPending() {
      return database
        .select({
          id: streetReports.id,
          cityName: areas.name,
          streetName: streetReports.streetName,
          comment: streetReports.comment,
          reporterId: streetReports.userId,
          reporterName: users.displayName,
          osmWayId: streetReports.osmWayId,
          createdAt: streetReports.createdAt,
          lat: sql<number>`ST_Y(${streetReports.point})::float8`,
          lng: sql<number>`ST_X(${streetReports.point})::float8`,
        })
        .from(streetReports)
        .innerJoin(users, eq(users.id, streetReports.userId))
        .leftJoin(areas, eq(areas.osmRelationId, streetReports.areaId))
        .where(eq(streetReports.status, "pending"))
        .orderBy(desc(streetReports.createdAt));
    },

    async review(reportId, status) {
      return database.transaction(async (transaction) => {
        const [report] = await transaction
          .update(streetReports)
          .set({ status, reviewedAt: status === "pending" ? null : new Date() })
          .where(eq(streetReports.id, reportId))
          .returning({ areaId: streetReports.areaId, osmWayId: streetReports.osmWayId });
        if (!report) return null;

        // Derived from the reports left standing, not from this decision alone: a street two runners reported
        // stays out until both approvals are gone. The highway rule is the import's, so only a street that
        // counted in the first place can count again.
        const changed = await transaction.execute<{ counts_for_coverage: boolean }>(sql`
          WITH decision AS (
            SELECT NOT EXISTS (
              SELECT 1 FROM street_reports
              WHERE area_id = ${report.areaId} AND osm_way_id = ${report.osmWayId} AND status = 'approved'
            ) AS street_runs
          )
          UPDATE street_segments AS segment
          SET counts_for_coverage = (decision.street_runs AND segment.highway = ANY(${runnableHighways}))
          FROM decision
          WHERE segment.area_id = ${report.areaId} AND segment.osm_way_id = ${report.osmWayId}
            AND segment.counts_for_coverage <> (decision.street_runs AND segment.highway = ANY(${runnableHighways}))
          RETURNING segment.counts_for_coverage
        `);
        if (changed.length === 0) return { areaId: report.areaId, restoredBox: null };

        // A city whose streets are still being imported keeps its zero total: that is what marks it pending.
        await transaction.execute(storeStreetLengthSql(report.areaId, sql`AND areas.street_length_meters > 0`));
        if (!changed[0]!.counts_for_coverage) return { areaId: report.areaId, restoredBox: null };

        const [box] = await transaction.execute<TileBox>(sql`
          SELECT ST_XMin(extent)::float8 AS west, ST_YMin(extent)::float8 AS south,
                 ST_XMax(extent)::float8 AS east, ST_YMax(extent)::float8 AS north
          FROM (
            SELECT ST_Extent(path) AS extent FROM street_segments
            WHERE area_id = ${report.areaId} AND osm_way_id = ${report.osmWayId}
          ) AS street
        `);
        return { areaId: report.areaId, restoredBox: box ?? null };
      });
    },
  };
}
