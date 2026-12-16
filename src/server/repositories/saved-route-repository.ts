import { and, count, desc, eq, sql } from "drizzle-orm";

import { SAVED_ROUTE_LIMIT, SAVED_ROUTE_SCHEMA_VERSION } from "@/lib/routes/saved-route";
import type {
  NewSavedRoute,
  SavedRoute,
  SavedRouteOutline,
  SavedRoutePlan,
  SavedRouteSummary,
} from "@/lib/routes/saved-route";
import type { Database } from "@/server/db/client";
import { savedRoutes } from "@/server/db/schema";

export type SavedRouteRepository = {
  /** Null when the runner already keeps as many routes as allowed. */
  create: (userId: string, route: NewSavedRoute) => Promise<SavedRouteSummary | null>;
  /** Newest first, with their outlines instead of their streets. */
  listForUser: (userId: string) => Promise<SavedRouteSummary[]>;
  /** Undefined for a route that does not exist or belongs to someone else. */
  find: (userId: string, routeId: string) => Promise<SavedRoute | undefined>;
  /** False when there was nothing of this runner's to delete. */
  delete: (userId: string, routeId: string) => Promise<boolean>;
};

/** About 3 m: invisible on a map, and a fraction of the points. */
const OUTLINE_TOLERANCE_DEGREES = 0.00003;

/** The stored streets as one light shape. Made by the database, so fifty full plans never cross the network. */
const outline = sql<SavedRouteOutline>`(
  SELECT ST_AsGeoJSON(
    ST_Simplify(ST_Collect(part.geom ORDER BY street.position, part.path), ${OUTLINE_TOLERANCE_DEGREES}::float8, true), 5
  )::json
  FROM jsonb_array_elements(${savedRoutes.plan} -> 'streets' -> 'features') WITH ORDINALITY AS street(feature, position),
    ST_Dump(ST_GeomFromGeoJSON(street.feature -> 'geometry')) AS part
)`;

const summaryColumns = {
  id: savedRoutes.id,
  schemaVersion: savedRoutes.schemaVersion,
  createdAt: savedRoutes.createdAt,
  areaId: savedRoutes.areaId,
  cityName: savedRoutes.cityName,
  name: savedRoutes.name,
  pathMeters: savedRoutes.pathMeters,
  targetMeters: savedRoutes.targetMeters,
  shareGain: savedRoutes.shareGain,
  loop: savedRoutes.loop,
  outline,
};

function toSummary<Row extends { createdAt: Date }>(row: Row): Omit<Row, "createdAt"> & { createdAt: string } {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export function createSavedRouteRepository(database: Database): SavedRouteRepository {
  return {
    async create(userId, route) {
      // One runner's saves wait for each other, so saves sent together cannot all pass the count.
      return database.transaction(async (transaction) => {
        await transaction.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`saved_routes:${userId}`}))`);
        const [kept] = await transaction
          .select({ total: count() })
          .from(savedRoutes)
          .where(eq(savedRoutes.userId, userId));
        if ((kept?.total ?? 0) >= SAVED_ROUTE_LIMIT) return null;
        const [row] = await transaction
          .insert(savedRoutes)
          .values({ ...route, userId, schemaVersion: SAVED_ROUTE_SCHEMA_VERSION })
          .returning(summaryColumns);
        return row ? toSummary(row) : null;
      });
    },
    async listForUser(userId) {
      const rows = await database
        .select(summaryColumns)
        .from(savedRoutes)
        .where(eq(savedRoutes.userId, userId))
        .orderBy(desc(savedRoutes.createdAt));
      return rows.map(toSummary);
    },
    async find(userId, routeId) {
      const [row] = await database
        .select({ ...summaryColumns, plan: savedRoutes.plan })
        .from(savedRoutes)
        .where(and(eq(savedRoutes.id, routeId), eq(savedRoutes.userId, userId)));
      // Written through `newSavedRouteSchema` only, so the stored plan already has this shape.
      return row ? { ...toSummary(row), plan: row.plan as SavedRoutePlan } : undefined;
    },
    async delete(userId, routeId) {
      const deleted = await database
        .delete(savedRoutes)
        .where(and(eq(savedRoutes.id, routeId), eq(savedRoutes.userId, userId)))
        .returning({ id: savedRoutes.id });
      return deleted.length > 0;
    },
  };
}
