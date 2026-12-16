import { z } from "zod";

/** The shape of a stored plan. Bump it when `savedRoutePlanSchema` changes in a way an older app cannot read. */
export const SAVED_ROUTE_SCHEMA_VERSION = 1;
/** A runner keeps a handful of routes, not an archive: the list stays one screen long. */
export const SAVED_ROUTE_LIMIT = 50;
/** About ten times the points of a 30 km plan: stops a hand-made request from storing megabytes. */
const MAX_PLAN_POINTS = 20_000;
/** A plan at the point cap with every turn named is about 1.3 MB: this also bounds what a street carries beyond its kind. */
const MAX_PLAN_CHARACTERS = 2_000_000;

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const line = z.array(position).min(2);

const streetFeature = z.object({
  type: z.literal("Feature"),
  // "route" is what the planner answers today: the whole walk as one line (`runPlanRouteToGeoJson`).
  properties: z.object({ kind: z.enum(["route", "conquest", "bridge", "connector", "jump"]) }).loose(),
  geometry: z.discriminatedUnion("type", [
    z.object({ type: z.literal("LineString"), coordinates: line }),
    z.object({ type: z.literal("MultiLineString"), coordinates: z.array(line).min(1) }),
  ]),
});

const maneuver = z.object({
  type: z.enum(["left", "right", "slight-left", "slight-right", "u-turn", "arrive"]),
  // The phone leaves out a missing name instead of sending null (Swift encodes `nil` by omission).
  name: z.string().max(200).nullable().default(null),
  index: z.number().int().min(0),
});

/** What the planner returns and the phone runs: the streets in route order, and the turns along them. */
export const savedRoutePlanSchema = z
  .object({
    streets: z.object({ type: z.literal("FeatureCollection"), features: z.array(streetFeature).min(1) }),
    maneuvers: z.array(maneuver).max(2_000).optional(),
  })
  .refine((plan) => countPoints(plan.streets.features) <= MAX_PLAN_POINTS, { message: "plan_too_large" })
  .refine((plan) => JSON.stringify(plan).length <= MAX_PLAN_CHARACTERS, { message: "plan_too_large" });

export const newSavedRouteSchema = z.object({
  areaId: z.number().int().positive(),
  cityName: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(80),
  pathMeters: z.number().int().min(1).max(100_000),
  targetMeters: z.number().int().min(0).max(100_000),
  shareGain: z.number().min(0).max(1),
  loop: z.boolean(),
  plan: savedRoutePlanSchema,
});

export type SavedRoutePlan = z.infer<typeof savedRoutePlanSchema>;
export type NewSavedRoute = z.infer<typeof newSavedRouteSchema>;

/** The shape of a route, to recognise it and draw it on a map: not the streets to follow when running it. */
export type SavedRouteOutline = { type: "MultiLineString"; coordinates: [number, number][][] };

/** A saved route as a list shows it: its outline instead of its streets and turns. */
export type SavedRouteSummary = Omit<NewSavedRoute, "plan"> & {
  id: string;
  schemaVersion: number;
  outline: SavedRouteOutline;
  /** ISO 8601. */
  createdAt: string;
};

export type SavedRoute = SavedRouteSummary & { plan: SavedRoutePlan };

function countPoints(features: z.infer<typeof streetFeature>[]): number {
  return features.reduce((total, { geometry }) => {
    if (geometry.type === "LineString") return total + geometry.coordinates.length;
    return total + geometry.coordinates.reduce((sum, part) => sum + part.length, 0);
  }, 0);
}
