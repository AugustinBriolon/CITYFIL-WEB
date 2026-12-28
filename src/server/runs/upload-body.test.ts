import { describe, expect, it } from "vitest";

import { healthImportBodySchema, MAX_HEALTH_RUNS, runUploadBodySchema } from "./upload-body";

const validPoint = { lat: 48.9, lng: 2.25, time: 1_700_000_000_000, altitude: 40 };

describe("runUploadBodySchema", () => {
  it("accepts fractional GPS timestamps by truncating them", () => {
    const parsed = runUploadBodySchema.safeParse({
      clientRunId: "run-abcd-12",
      name: "Cityfil · Colombes",
      segments: [
        [
          { ...validPoint, time: 1_700_000_000_000.7 },
          { ...validPoint, lat: 48.901, time: 1_700_000_001_234.2, altitude: null },
        ],
      ],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.segments[0]?.[0]?.time).toBe(1_700_000_000_000);
    expect(parsed.data.segments[0]?.[1]?.time).toBe(1_700_000_001_234);
  });

  it("keeps a believable heart rate and drops an odd one, never the run", () => {
    const body = { clientRunId: "run-abcd-12", name: "Cityfil" };
    const rates = [151.6, 0, 900, "fast", undefined];
    const parsed = runUploadBodySchema.parse({
      ...body,
      segments: [rates.map((heartRate) => ({ ...validPoint, heartRate }))],
    });

    expect(parsed.segments[0]!.map((point) => point.heartRate)).toEqual([152, null, null, null, null]);
  });

  it("reads the Strava note's language, and ignores one it does not know", () => {
    const run = { clientRunId: "run-abcd-12", name: "Cityfil", segments: [[validPoint, validPoint]] };

    expect(runUploadBodySchema.parse({ ...run, stravaNote: { language: "fr" } }).stravaNote).toEqual({
      language: "fr",
    });
    expect(runUploadBodySchema.parse({ ...run, stravaNote: { language: "de" } }).stravaNote).toBeNull();
    expect(runUploadBodySchema.parse(run).stravaNote).toBeUndefined();
  });

  it("turns non-finite altitude into null instead of rejecting the run", () => {
    const parsed = runUploadBodySchema.safeParse({
      clientRunId: "run-abcd-12",
      name: "Cityfil",
      segments: [
        [
          { ...validPoint, altitude: Number.NaN },
          { ...validPoint, lat: 48.901, altitude: Number.POSITIVE_INFINITY },
        ],
      ],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.segments[0]?.[0]?.altitude).toBeNull();
    expect(parsed.data.segments[0]?.[1]?.altitude).toBeNull();
  });

  it("still rejects a body with too few points", () => {
    const parsed = runUploadBodySchema.safeParse({
      clientRunId: "run-abcd-12",
      name: "Cityfil",
      segments: [[{ ...validPoint }]],
    });
    expect(parsed.success).toBe(false);
  });

  it("refuses a run dated in the future or lasting days, which no phone records", () => {
    const body = (first: number, last: number) => ({
      clientRunId: "run-abcd-12",
      name: "Cityfil",
      segments: [
        [
          { ...validPoint, time: first },
          { ...validPoint, lat: 48.901, time: last },
        ],
      ],
    });
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;

    expect(runUploadBodySchema.safeParse(body(now - 3_600_000, now)).success).toBe(true);
    // A phone clock a few hours ahead must not cost the runner their run.
    expect(runUploadBodySchema.safeParse(body(now + 2 * 3_600_000, now + 3 * 3_600_000)).success).toBe(true);
    expect(runUploadBodySchema.safeParse(body(now + 2 * day, now + 2 * day + 3_600_000)).success).toBe(false);
    expect(runUploadBodySchema.safeParse(body(now - 3 * day, now)).success).toBe(false);
  });
});

describe("healthImportBodySchema", () => {
  const time = Date.now() - 86_400_000;
  const workout = (points = 2) => ({
    workoutId: crypto.randomUUID().toUpperCase(),
    name: "Running",
    device: null,
    segments: [Array.from({ length: points }, (_, index) => ({ lat: 48.9, lng: 2.25, time: time + index * 1000 }))],
  });
  const accepts = (runs: unknown[], kind = "history") => healthImportBodySchema.safeParse({ kind, runs }).success;

  it("takes a batch, and an empty one that only closes the history", () => {
    expect(accepts([workout(), workout()])).toBe(true);
    expect(accepts([], "history-end")).toBe(true);
  });

  it("refuses too many runs or points, a run of one point and an unknown kind", () => {
    expect(accepts(Array.from({ length: MAX_HEALTH_RUNS + 1 }, () => workout()))).toBe(false);
    expect(accepts([workout(20_001), workout(20_000)])).toBe(false);
    expect(accepts([workout(1)])).toBe(false);
    expect(accepts([workout()], "other")).toBe(false);
  });
});
