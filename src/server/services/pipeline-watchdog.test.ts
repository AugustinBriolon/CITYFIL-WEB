import { describe, expect, it, vi } from "vitest";

import { STREET_OFFSET_BATCH_SIZE } from "@/server/repositories/coverage-repository";
import type { PipelineHop } from "@/server/pipeline/pipeline-hop";

import {
  CITIES_CUT_PER_TICK,
  FULL_TRACES_PER_TICK,
  PLACE_CITIES_PER_TICK,
  runPipelineWatchdog,
} from "./pipeline-watchdog";
import { REVIEWS_PER_TICK } from "./strava-review-service";

function harness({
  pending = [] as string[],
  historyPage = null as number | null,
  lastSyncedAt = new Date("2026-12-01T00:00:00Z") as Date | null,
  activityAccessDeniedAt = null as Date | null,
  hasWork = false,
  slotsFull = false,
  runners = [] as string[],
  placeCities = [] as { areaId: number; name: string }[],
} = {}) {
  const cityImportQueue = {
    drain: vi.fn(async () => ({ imported: true, cityName: "Colombes", hasMore: false, claimed: 1 })),
    hasWork: vi.fn(async () => hasWork),
    hasImportSlot: vi.fn(async () => !slotsFull),
    reviveStalled: vi.fn(async () => false),
  };
  const runHop = vi.fn(async (hop: PipelineHop) => void hop);
  const dependencies = {
    users: { listAnalysisPendingIds: vi.fn(async () => pending) },
    accounts: {
      findByUserId: vi.fn(
        async () => ({ historySyncPage: historyPage, lastSyncedAt, activityAccessDeniedAt }) as never,
      ),
    },
    cityImportQueue,
    runHop,
    fullTraces: { fetchMissing: vi.fn(async () => ({ fetched: runners.length, runners, rateLimited: false })) },
    coverage: {
      matchPendingActivities: vi.fn(async () => runners.length),
      measurePendingStreetOffsets: vi.fn(async () => 0),
    },
    conquest: { refreshForUser: vi.fn(async () => ({ newBadges: [] })) },
    cityPlaces: { listPending: vi.fn(async () => placeCities), replace: vi.fn(async () => {}) },
    zones: { cutCitiesAhead: vi.fn(async () => 0) },
    stravaReview: { reviewDue: vi.fn(async () => 0) },
    overpass: {
      fetchPlaces: vi.fn(async (areaId: number) => [{ kind: "park" as const, name: `Park ${areaId}`, lines: [] }]),
    },
  };
  return { dependencies, cityImportQueue, runHop };
}

describe("runPipelineWatchdog", () => {
  it("reads a few full traces each tick, matches them and refreshes those runners' figures", async () => {
    const got = harness({ runners: ["a", "b"] });
    await runPipelineWatchdog(got.dependencies, () => false);
    expect(got.dependencies.fullTraces.fetchMissing).toHaveBeenCalledWith(FULL_TRACES_PER_TICK);
    expect(got.dependencies.coverage.matchPendingActivities).toHaveBeenCalledTimes(1);
    expect(got.dependencies.conquest.refreshForUser.mock.calls).toEqual([["a"], ["b"]]);

    const none = harness();
    await runPipelineWatchdog(none.dependencies, () => false);
    expect(none.dependencies.coverage.matchPendingActivities).not.toHaveBeenCalled();
    expect(none.dependencies.conquest.refreshForUser).not.toHaveBeenCalled();
  });

  it("cuts runners' cities ahead, and says there is more while a tick comes back full", async () => {
    const quiet = harness();
    expect(await runPipelineWatchdog(quiet.dependencies, () => false)).toBe(false);
    expect(quiet.dependencies.zones.cutCitiesAhead).toHaveBeenCalledWith(CITIES_CUT_PER_TICK, expect.any(Function));

    const full = harness();
    full.dependencies.zones.cutCitiesAhead.mockResolvedValueOnce(CITIES_CUT_PER_TICK);
    expect(await runPipelineWatchdog(full.dependencies, () => false)).toBe(true);
  });

  it("reads a few runners' Strava runs again, comes back while more may be due, and outlives a failure", async () => {
    const quiet = harness();
    expect(await runPipelineWatchdog(quiet.dependencies, () => false)).toBe(false);
    expect(quiet.dependencies.stravaReview.reviewDue).toHaveBeenCalledWith(REVIEWS_PER_TICK, expect.any(Function));

    const full = harness();
    full.dependencies.stravaReview.reviewDue.mockResolvedValueOnce(REVIEWS_PER_TICK);
    expect(await runPipelineWatchdog(full.dependencies, () => false)).toBe(true);

    const broken = harness();
    broken.dependencies.stravaReview.reviewDue.mockRejectedValueOnce(new Error("Database down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runPipelineWatchdog(broken.dependencies, () => false)).toBe(false);
  });

  it("measures the street offsets matching left, and says there is more while a batch comes back full", async () => {
    const quiet = harness();
    await runPipelineWatchdog(quiet.dependencies, () => false);
    expect(quiet.dependencies.coverage.measurePendingStreetOffsets).toHaveBeenCalledWith();

    const busy = harness();
    busy.dependencies.coverage.measurePendingStreetOffsets.mockResolvedValue(STREET_OFFSET_BATCH_SIZE);
    expect(await runPipelineWatchdog(busy.dependencies, () => false)).toBe(true);
  });

  it("still drains the street queue when Strava fails", async () => {
    const { dependencies, cityImportQueue } = harness({ hasWork: true });
    dependencies.fullTraces.fetchMissing.mockRejectedValue(new Error("Strava down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await runPipelineWatchdog(dependencies, () => false);

    expect(cityImportQueue.drain).toHaveBeenCalledTimes(1);
  });

  it("gives every runner still waiting a cities hop and drains an idle queue", async () => {
    const { dependencies, cityImportQueue, runHop } = harness({ pending: ["a", "b"], hasWork: true });

    await runPipelineWatchdog(dependencies, () => false);

    expect(runHop.mock.calls.map(([hop]) => hop)).toEqual([
      { kind: "cities", userId: "a", hop: 0 },
      { kind: "cities", userId: "b", hop: 0 },
    ]);
    expect(cityImportQueue.drain).toHaveBeenCalledTimes(1);
  });

  it("resumes a history import left mid-way", async () => {
    const { dependencies, runHop } = harness({ pending: ["a"], historyPage: 3 });

    await runPipelineWatchdog(dependencies, () => false);

    expect(runHop).toHaveBeenCalledWith({ kind: "history", userId: "a", hop: 0 });
  });

  it("starts again a first import that failed before its first page", async () => {
    const { dependencies, runHop } = harness({ pending: ["a"], lastSyncedAt: null });

    await runPipelineWatchdog(dependencies, () => false);

    expect(runHop).toHaveBeenCalledWith({ kind: "history", userId: "a", hop: 0 });
  });

  it("does not ask Strava again for a runner who refused access to their activities", async () => {
    const { dependencies, runHop } = harness({
      pending: ["a"],
      lastSyncedAt: null,
      activityAccessDeniedAt: new Date("2026-12-01T00:00:00Z"),
    });

    await runPipelineWatchdog(dependencies, () => false);

    expect(runHop).toHaveBeenCalledWith({ kind: "cities", userId: "a", hop: 0 });
  });

  it("puts every runner's stalled imports back in line before draining", async () => {
    const { dependencies, cityImportQueue } = harness();

    await runPipelineWatchdog(dependencies, () => false);

    expect(cityImportQueue.reviveStalled).toHaveBeenCalledWith();
  });

  it("leaves the queue alone when it is empty or every import slot is taken", async () => {
    const empty = harness();
    await runPipelineWatchdog(empty.dependencies, () => false);
    expect(empty.cityImportQueue.drain).not.toHaveBeenCalled();

    const busy = harness({ hasWork: true, slotsFull: true });
    await runPipelineWatchdog(busy.dependencies, () => false);
    expect(busy.cityImportQueue.drain).not.toHaveBeenCalled();
  });

  it("reads the places of a few cities that have none, and keeps going past one Overpass refuses", async () => {
    const { dependencies } = harness({
      placeCities: [
        { areaId: 1, name: "A" },
        { areaId: 2, name: "B" },
      ],
    });
    dependencies.overpass.fetchPlaces.mockRejectedValueOnce(new Error("502"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await runPipelineWatchdog(dependencies, () => false);

    expect(dependencies.cityPlaces.listPending).toHaveBeenCalledWith(PLACE_CITIES_PER_TICK);
    expect(dependencies.cityPlaces.replace.mock.calls).toEqual([[2, [{ kind: "park", name: "Park 2", lines: [] }]]]);
  });

  it("starts no street import when time or outgoing calls are used up", async () => {
    const { dependencies, cityImportQueue } = harness({ hasWork: true });

    await runPipelineWatchdog(dependencies, () => true);

    expect(cityImportQueue.reviveStalled).toHaveBeenCalled();
    expect(cityImportQueue.drain).not.toHaveBeenCalled();
  });

  it("leaves places for the next tick when time is up", async () => {
    const { dependencies } = harness({ placeCities: [{ areaId: 1, name: "A" }] });

    await runPipelineWatchdog(dependencies, () => true);

    expect(dependencies.overpass.fetchPlaces).not.toHaveBeenCalled();
  });

  it("reports no work left when the queues are empty, so the next ticks can rest", async () => {
    const { dependencies } = harness();
    await expect(runPipelineWatchdog(dependencies, () => false)).resolves.toBe(false);
  });

  it("reports work left for a waiting runner, a full batch of traces, a busy street queue or places to read", async () => {
    await expect(runPipelineWatchdog(harness({ pending: ["a"] }).dependencies, () => false)).resolves.toBe(true);
    const traces = Array.from({ length: FULL_TRACES_PER_TICK }, (_, index) => `r${index}`);
    await expect(runPipelineWatchdog(harness({ runners: traces }).dependencies, () => false)).resolves.toBe(true);
    await expect(runPipelineWatchdog(harness({ hasWork: true }).dependencies, () => false)).resolves.toBe(true);
    const places = Array.from({ length: PLACE_CITIES_PER_TICK }, (_, index) => ({ areaId: index, name: `C${index}` }));
    await expect(runPipelineWatchdog(harness({ placeCities: places }).dependencies, () => false)).resolves.toBe(true);
  });
});
