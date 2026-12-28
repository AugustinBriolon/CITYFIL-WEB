import { z } from "zod";

/** ~11 h at one fix per second: far beyond any run, small enough for a serverless body. */
export const MAX_UPLOAD_POINTS = 40_000;

/**
 * GPS timestamps from iOS often arrive as non-integers; altitudes may be NaN.
 * Floor time and drop non-finite altitude so a finished run is not rejected as unreadable.
 */
export const runUploadPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  time: z
    .number()
    .positive()
    .transform((value) => Math.trunc(value)),
  altitude: z.preprocess(
    (value) => (typeof value === "number" && Number.isFinite(value) ? value : null),
    z.number().finite().nullable(),
  ),
});

/** A sensor's odd reading is dropped, never the run it belongs to. */
const recordedPointSchema = runUploadPointSchema.extend({
  heartRate: z.preprocess(
    (value) => (typeof value === "number" && value >= 25 && value <= 250 ? Math.round(value) : null),
    z.number().nullable(),
  ),
});

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A run cannot end tomorrow nor last two days. Kept this loose on purpose: the app drops a run the server
 * answers 400 to, so only times no phone clock would produce are refused.
 */
function hasBelievableTimes(segments: { time: number }[][], nowMs = Date.now()): boolean {
  const times = segments.flat().map((point) => point.time);
  const first = times.reduce((earliest, time) => Math.min(earliest, time), Infinity);
  const last = times.reduce((latest, time) => Math.max(latest, time), -Infinity);
  return last <= nowMs + DAY_MS && last - first <= 2 * DAY_MS;
}

export const runUploadBodySchema = z
  .object({
    clientRunId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
    name: z.string().trim().min(1).max(120),
    segments: z.array(z.array(recordedPointSchema)).min(1),
    /** Sent when the runner lets Cityfil write what the run conquered in the Strava copy's description. */
    stravaNote: z
      .object({ language: z.enum(["en", "fr"]) })
      .nullish()
      .catch(null),
  })
  .refine(({ segments }) => {
    const count = segments.reduce((total, segment) => total + segment.length, 0);
    return count >= 2 && count <= MAX_UPLOAD_POINTS;
  }, "segments must hold between 2 and 40000 points")
  .refine(({ segments }) => hasBelievableTimes(segments), "times must not be in the future nor span days");

/** Runs of one Apple Health batch: with the point cap, a request stays near a megabyte. */
export const MAX_HEALTH_RUNS = 20;

export const healthImportBodySchema = z
  .object({
    kind: z.enum(["new", "history", "history-end"]),
    runs: z
      .array(
        z
          .object({
            workoutId: z.uuid(),
            name: z.string().trim().min(1).max(120),
            device: z
              .string()
              .trim()
              .max(80)
              .nullish()
              .transform((device) => device || null),
            segments: z.array(z.array(runUploadPointSchema)).min(1),
          })
          .refine(({ segments }) => segments.flat().length >= 2, "a run holds at least 2 points")
          .refine(({ segments }) => hasBelievableTimes(segments), "times must not be in the future nor span days"),
      )
      .max(MAX_HEALTH_RUNS),
  })
  .refine(
    ({ runs }) => runs.reduce((total, { segments }) => total + segments.flat().length, 0) <= MAX_UPLOAD_POINTS,
    "a batch holds at most 40000 points",
  );
