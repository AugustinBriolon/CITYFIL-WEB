import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceHarness, HARNESS_ATHLETE_ID } from "@tests/fakes/service-harness";

import { StravaApiError } from "../strava/strava-client";

import {
  createRunUploadService,
  StravaAccountMissingError,
  StravaWritePermissionError,
  toRunUploadState,
} from "./run-upload-service";

const START = Date.UTC(2026, 9, 2, 7, 0, 0);
const RUN = {
  clientRunId: "3f1c9a2b-0d4e",
  name: "Rennes conquest",
  segments: [
    [
      { lat: 48.11, lng: -1.68, time: START },
      { lat: 48.111, lng: -1.681, time: START + 4_000 },
    ],
  ],
};

describe("toRunUploadState", () => {
  it("is processing until Strava created the activity", () => {
    expect(toRunUploadState({ id: 1, error: null, status: "processing", activity_id: null })).toEqual({
      status: "processing",
      uploadId: 1,
    });
  });

  it("is ready once the activity exists", () => {
    expect(toRunUploadState({ id: 1, error: null, status: "ready", activity_id: "99" })).toEqual({
      status: "ready",
      uploadId: 1,
      activityId: "99",
    });
  });

  it("treats a duplicate of an existing activity as ready, even inside a link", () => {
    const error = "x.gpx duplicate of <a href='/activities/21234316' target='_blank'>activity 21234316</a>";
    expect(toRunUploadState({ id: 1, error, status: "error", activity_id: null })).toMatchObject({
      status: "ready",
      activityId: "21234316",
    });
  });

  it("reports other processing errors without HTML", () => {
    expect(
      toRunUploadState({ id: 1, error: "<b>Bad</b> file", status: "There was an error.", activity_id: null }),
    ).toEqual({ status: "failed", uploadId: 1, reason: "Bad file" });
  });
});

describe("createRunUploadService", () => {
  let harness: Awaited<ReturnType<typeof createServiceHarness>>;
  let importActivity: ReturnType<typeof vi.fn<(athleteId: string, activityId: string) => Promise<void>>>;
  let service: ReturnType<typeof createRunUploadService>;

  beforeEach(async () => {
    harness = await createServiceHarness();
    importActivity = vi.fn<(athleteId: string, activityId: string) => Promise<void>>().mockResolvedValue(undefined);
    service = createRunUploadService({ ...harness, importActivity });
  });

  it("stores the run in Cityfil, then copies it to Strava under an idempotent external id", async () => {
    await expect(service.uploadRun(harness.user.id, RUN)).resolves.toEqual({
      status: "ready",
      uploadId: 500,
      activityId: "-1",
      cities: [],
    });

    expect(harness.activityRows.get("-1")).toMatchObject({
      source: "cityfil",
      userId: harness.user.id,
      externalId: "planet-run-3f1c9a2b-0d4e",
      sportType: "Run",
      movingTimeSeconds: 4,
    });
    expect(harness.activityRows.get("-1")?.fullPolyline).toBe(harness.activityRows.get("-1")?.summaryPolyline);
    const [accessToken, input] = harness.strava.uploadActivity.mock.calls[0]!;
    expect(accessToken).toBe("access");
    expect(input.externalId).toBe("planet-run-3f1c9a2b-0d4e");
    expect(input.gpx).toContain("<trkseg>");
  });

  describe("what the run conquered", () => {
    const colombes = {
      areaId: 1,
      name: "Colombes",
      status: "ready" as const,
      coveredMeters: 34_000,
      strictCoveredMeters: 0,
      totalMeters: 100_000,
      bounds: null,
    };

    beforeEach(() => {
      vi.spyOn(harness.coverage, "listCityCoverage")
        .mockResolvedValueOnce([colombes])
        .mockResolvedValueOnce([{ ...colombes, coveredMeters: 34_500 }]);
    });

    it("is answered to the app, and written on Strava when the runner lets it", async () => {
      const state = await service.uploadRun(harness.user.id, { ...RUN, stravaNote: { language: "en" } });

      expect(state).toMatchObject({ cities: [{ areaId: 1, name: "Colombes", share: 0.345, gain: 0.005 }] });
      expect(harness.strava.uploadActivity.mock.calls[0]![1]).toMatchObject({
        name: "👑 Cityfil · Colombes +0.50%",
        description:
          "👑 Colombes: 34.5% of its streets conquered (+0.50%)\n👑 Conquered with Cityfil: https://cityfil.run/app",
      });
      expect(harness.activityRows.get("-1")?.name).toBe(RUN.name);
    });

    it("stays off Strava when the runner did not, as for older apps", async () => {
      await service.uploadRun(harness.user.id, RUN);
      expect(harness.strava.uploadActivity.mock.calls[0]![1]).toMatchObject({ name: RUN.name, description: undefined });
    });
  });

  it("answers the same run when the app sends it again", async () => {
    await service.uploadRun(harness.user.id, RUN);
    await expect(service.uploadRun(harness.user.id, RUN)).resolves.toMatchObject({ activityId: "-1" });
    expect([...harness.activityRows.values()].filter((row) => row.source === "cityfil")).toHaveLength(1);
  });

  it("skips the Strava copy when it comes back, so the run counts once", async () => {
    await service.uploadRun(harness.user.id, RUN);
    await harness.activities.upsertMany([
      {
        ...harness.activityRows.get("-1")!,
        stravaActivityId: "1234",
        source: "strava",
        externalId: "planet-run-3f1c9a2b-0d4e.gpx",
      },
    ]);
    expect(harness.activityRows.has("1234")).toBe(false);
  });

  it("stores the run of a runner without Strava, and sends no copy", async () => {
    await expect(service.uploadRun("someone-else", RUN)).resolves.toEqual({
      status: "ready",
      uploadId: 0,
      activityId: "-1",
      cities: [],
    });
    expect(harness.strava.uploadActivity).not.toHaveBeenCalled();
  });

  it("keeps the run when Strava refuses the copy for lack of write access", async () => {
    harness.strava.uploadActivity.mockRejectedValueOnce(new StravaApiError(401, "Authorization Error"));

    await expect(service.uploadRun(harness.user.id, RUN)).resolves.toMatchObject({ uploadId: 0, activityId: "-1" });
  });

  it("imports the activity as soon as Strava finished processing, for apps still polling", async () => {
    harness.strava.getUpload.mockResolvedValueOnce({ id: 500, error: null, status: "ready", activity_id: "1234" });

    await expect(service.getUploadState(harness.user.id, 500)).resolves.toMatchObject({ activityId: "1234" });
    expect(importActivity).toHaveBeenCalledWith(HARNESS_ATHLETE_ID, "1234");
  });

  it("asks older apps polling an upload to reconnect Strava when the write scope is missing", async () => {
    harness.strava.getUpload.mockRejectedValueOnce(new StravaApiError(401, "Authorization Error"));

    await expect(service.getUploadState(harness.user.id, 500)).rejects.toBeInstanceOf(StravaWritePermissionError);
  });

  it("refuses to poll an upload for a user without Strava", async () => {
    await expect(service.getUploadState("someone-else", 500)).rejects.toBeInstanceOf(StravaAccountMissingError);
  });
});
