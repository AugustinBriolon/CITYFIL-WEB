import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceHarness } from "@tests/fakes/service-harness";

import { createHealthImportService, type HealthRun } from "./health-import-service";

const start = Date.parse("2026-09-16T07:00:00Z");
const workout = (workoutId: string, startMs = start): HealthRun => ({
  workoutId,
  name: "Running",
  device: "Apple Watch",
  segments: [
    [
      { lat: 48.9, lng: 2.25, time: startMs, altitude: 40 },
      { lat: 48.91, lng: 2.25, time: startMs + 400_000, altitude: 40 },
    ],
  ],
});

describe("createHealthImportService", () => {
  let harness: Awaited<ReturnType<typeof createServiceHarness>>;
  let service: ReturnType<typeof createHealthImportService>;
  const announceRun = vi.fn(async () => ({ gain: null, passes: [] }));

  beforeEach(async () => {
    announceRun.mockClear();
    harness = await createServiceHarness();
    service = createHealthImportService({
      ...harness,
      runNotify: { announceRun, announceBadges: vi.fn(async () => null), announceZones: vi.fn(async () => {}) },
    });
  });

  it("stores a new run as Cityfil's own, matches it at once and announces it", async () => {
    expect(await service.importRuns(harness.user.id, [workout("A1")], "new")).toBe(1);

    expect([...harness.activityRows.values()]).toMatchObject([
      { source: "cityfil", externalId: "health-a1", deviceName: "Apple Watch", movingTimeSeconds: 400 },
    ]);
    expect([...harness.activityRows.values()][0]?.coverageMatchedAt).not.toBeNull();
    expect(announceRun).toHaveBeenCalledOnce();
    expect(harness.strava.uploadActivity).not.toHaveBeenCalled();
  });

  it("stores old runs in silence, and only the last batch promises the map", async () => {
    await service.importRuns(harness.user.id, [workout("A1")], "history");
    expect((await harness.users.findById(harness.user.id))?.analysisNotifyPending).toBe(false);

    await service.importRuns(harness.user.id, [workout("A2", start + 86_400_000)], "history-end");
    expect((await harness.users.findById(harness.user.id))?.analysisNotifyPending).toBe(true);
    expect(harness.activityRows.size).toBe(2);
    expect(announceRun).not.toHaveBeenCalled();
  });
});
