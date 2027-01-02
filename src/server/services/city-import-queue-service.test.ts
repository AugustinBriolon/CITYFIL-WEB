import { describe, expect, it, vi } from "vitest";

import { MATCH_LANES } from "@/server/coverage/match-lanes";
import type { OverpassClient } from "@/server/osm/overpass-client";
import { tileBox, type AreaRepository, type ImportTile } from "@/server/repositories/area-repository";
import type { CityImportQueueRepository } from "@/server/repositories/city-import-queue-repository";

import { createCityImportQueueService } from "./city-import-queue-service";

const COLOMBES = { osmRelationId: 91738, name: "Colombes", adminLevel: 8, boundaryLines: [] };

const tile = (x: number, priority = 0): ImportTile => ({ x, y: 0, priority, box: tileBox(x, 0, 0.04) });

/** An in-memory city whose grid is `tiles`; `planned` says whether an earlier hop already planned it. */
function harness({
  tiles,
  planned = false,
  imported = false,
}: {
  tiles: ImportTile[];
  planned?: boolean;
  imported?: boolean;
}) {
  const pending = [...tiles];
  let hasTiles = planned;
  const importQueue: CityImportQueueRepository = {
    enqueueMissing: vi.fn(),
    claimNext: vi.fn(async () => ({
      osmRelationId: 91738,
      name: "Colombes",
      status: "importing" as const,
      attempts: 1,
    })),
    complete: vi.fn(),
    release: vi.fn(),
    fail: vi.fn(),
    hasWork: vi.fn(async () => false),
    hasWorkForUser: vi.fn(async () => false),
    countWorkForUser: vi.fn(async () => 0),
    listRunnersHeldBack: vi.fn(async () => []),
    hasImportRunning: vi.fn(async () => false),
    hasImportSlot: vi.fn(async () => true),
    reviveStalled: vi.fn(async () => false),
  };
  const areas: AreaRepository = {
    listAll: vi.fn(async () => []),
    hasStreetsImported: vi.fn(async () => imported),
    listArchivableCities: vi.fn(async () => []),
    archiveCityStreets: vi.fn(async () => false),
    listArchivedWithoutStreetCount: vi.fn(async () => []),
    storeArchivedStreetCount: vi.fn(async () => false),
    findAreasContainingPoints: vi.fn(async () => []),
    filterPointsOutsideAreas: vi.fn(async (points) => points),
    rebuildTwins: vi.fn(async () => 0),
    replaceArea: vi.fn(),
    hasImportTiles: vi.fn(async () => hasTiles),
    startTiledImport: vi.fn(async () => {
      hasTiles = true;
      return pending.length;
    }),
    importExtent: vi.fn(async () => null),
    listImportTiles: vi.fn(async () => [...pending]),
    importTile: vi.fn(async () => {
      pending.shift();
      return 1;
    }),
    finishTiledImport: vi.fn(async () => ({ segmentCount: 10, streetLengthMeters: 1000 })),
  };
  const overpass: OverpassClient = {
    fetchIdentities: async () => [],
    fetchPlaces: async () => [],
    fetchDuplicateFootwayIds: async () => [],
    fetchCommunes: async () => [],
    fetchCity: vi.fn(),
    fetchBoundary: vi.fn(async () => COLOMBES),
    fetchStreetsInBox: vi.fn(async () => []),
    fetchAdminCitiesInRegion: vi.fn(),
  };
  const coverage = {
    markActivitiesPendingInBox: vi.fn(async (_areaId: number, box: { west: number }) => (box.west === 0 ? 2 : 0)),
    matchPendingActivities: vi.fn(async () => 0),
  };
  let clock = 0;
  let lowOnCalls = false;
  const onCityImported = vi.fn<(osmRelationId: number) => Promise<void>>(async () => {});
  const service = createCityImportQueueService({
    areas,
    importQueue,
    overpass,
    coverage,
    budgetMs: 100,
    now: () => clock,
    isLowOnCalls: () => lowOnCalls,
    onCityImported,
  });
  return {
    service,
    onCityImported,
    importQueue,
    areas,
    overpass,
    coverage,
    tick: (ms: number) => (clock += ms),
    runLowOnCalls: () => (lowOnCalls = true),
  };
}

describe("createCityImportQueueService", () => {
  it("tells of a city whose import completed, so its kept pages go, and of no other", async () => {
    const done = harness({ tiles: [] });
    await done.service.processNext();
    expect(done.onCityImported).toHaveBeenCalledWith(91738);

    const skipped = harness({ tiles: [], imported: true });
    await skipped.service.processNext();
    expect(skipped.onCityImported).not.toHaveBeenCalled();
  });

  it("skips Overpass when the shared street cache already has the city", async () => {
    const { service, importQueue, overpass } = harness({ tiles: [], imported: true });

    expect(await service.processNext()).toEqual({ imported: false, cityName: "Colombes", hasMore: false });
    expect(overpass.fetchBoundary).not.toHaveBeenCalled();
    expect(importQueue.complete).toHaveBeenCalledWith(91738);
  });

  it("plans the grid, imports every cell, then finishes the city", async () => {
    const { service, importQueue, areas, overpass, coverage } = harness({ tiles: [tile(0, 3), tile(1)] });

    expect(await service.processNext()).toEqual({ imported: true, cityName: "Colombes", hasMore: false });
    expect(areas.startTiledImport).toHaveBeenCalledWith(COLOMBES);
    expect(overpass.fetchStreetsInBox).toHaveBeenCalledTimes(2);
    expect(areas.finishTiledImport).toHaveBeenCalledWith(91738);
    expect(importQueue.complete).toHaveBeenCalledWith(91738);
    // Every cell sends its runs back to matching; they are matched once, after the last cell, in three lanes that
    // each find nothing left.
    expect(coverage.markActivitiesPendingInBox).toHaveBeenCalledTimes(2);
    expect(coverage.matchPendingActivities).toHaveBeenCalledTimes(MATCH_LANES);
  });

  it("hands a city too large for the time budget back to the queue, unfinished", async () => {
    const { service, importQueue, areas, overpass, tick } = harness({ tiles: [tile(0), tile(1), tile(2)] });
    vi.mocked(overpass.fetchStreetsInBox).mockImplementation(async () => {
      tick(60);
      return [];
    });

    expect(await service.processNext()).toEqual({ imported: false, cityName: "Colombes", hasMore: true });
    expect(areas.importTile).toHaveBeenCalledTimes(2);
    expect(areas.finishTiledImport).not.toHaveBeenCalled();
    expect(importQueue.release).toHaveBeenCalledWith(91738);
    expect(importQueue.complete).not.toHaveBeenCalled();
  });

  it("hands the city back, and drains no further, once few outgoing calls are left", async () => {
    const { service, importQueue, areas, overpass, runLowOnCalls } = harness({ tiles: [tile(0), tile(1)] });
    vi.mocked(overpass.fetchStreetsInBox).mockImplementation(async () => {
      runLowOnCalls();
      return [];
    });

    expect(await service.drain(() => false)).toMatchObject({ imported: false, hasMore: true, claimed: 1 });
    expect(areas.importTile).toHaveBeenCalledTimes(1);
    expect(importQueue.release).toHaveBeenCalledWith(91738);
    expect(importQueue.fail).not.toHaveBeenCalled();
  });

  it("drains city after city until the queue is empty", async () => {
    const { service, importQueue } = harness({ tiles: [], imported: true });
    vi.mocked(importQueue.hasWork).mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValue(false);

    expect(await service.drain(() => false)).toMatchObject({ hasMore: false, claimed: 3 });
    expect(importQueue.claimNext).toHaveBeenCalledTimes(3);
  });

  it("matches runs once for all the cities of a drain, after the last one", async () => {
    const { service, importQueue, areas, coverage } = harness({ tiles: [tile(0), tile(1)] });
    // Two cities in the queue; no run crosses a cell on its own.
    vi.mocked(importQueue.hasWork).mockResolvedValueOnce(true).mockResolvedValue(false);
    vi.mocked(coverage.markActivitiesPendingInBox).mockResolvedValue(0);
    vi.mocked(coverage.matchPendingActivities).mockResolvedValueOnce(32).mockResolvedValue(0);

    expect(await service.drain(() => false)).toMatchObject({ claimed: 2 });

    // One batch with runs, then each lane finds nothing left: matched after each city, the first lane would have
    // asked once more.
    expect(coverage.matchPendingActivities).toHaveBeenCalledTimes(1 + MATCH_LANES);
    const lastFinish = vi.mocked(areas.finishTiledImport).mock.invocationCallOrder.at(-1)!;
    const firstMatch = vi.mocked(coverage.matchPendingActivities).mock.invocationCallOrder[0]!;
    expect(areas.finishTiledImport).toHaveBeenCalledTimes(2);
    expect(firstMatch).toBeGreaterThan(lastFinish);
  });

  it("matches a city's runs right away when it is imported on its own", async () => {
    const { service, coverage } = harness({ tiles: [tile(0), tile(1)] });
    vi.mocked(coverage.markActivitiesPendingInBox).mockResolvedValue(0);

    await service.processNext();

    expect(coverage.matchPendingActivities).toHaveBeenCalled();
  });

  it("reports no claim when every waiting city is held back", async () => {
    const { service, importQueue } = harness({ tiles: [], imported: true });
    vi.mocked(importQueue.claimNext).mockResolvedValue(null);

    expect(await service.drain(() => false)).toMatchObject({ hasMore: false, claimed: 0 });
  });

  it("stops draining when the invocation is out of time", async () => {
    const { service, importQueue } = harness({ tiles: [], imported: true });
    vi.mocked(importQueue.hasWork).mockResolvedValue(true);

    expect((await service.drain(() => true)).hasMore).toBe(true);
    expect(importQueue.claimNext).toHaveBeenCalledTimes(1);
  });

  it("resumes a planned city without fetching its boundary again", async () => {
    const { service, areas, overpass } = harness({ tiles: [tile(2)], planned: true });

    expect((await service.processNext()).imported).toBe(true);
    expect(overpass.fetchBoundary).not.toHaveBeenCalled();
    expect(areas.startTiledImport).not.toHaveBeenCalled();
    expect(areas.importTile).toHaveBeenCalledTimes(1);
  });

  it("fails the job when Overpass refuses a cell, keeping the cells already imported", async () => {
    const { service, importQueue, areas, overpass } = harness({ tiles: [tile(0), tile(1)] });
    vi.mocked(overpass.fetchStreetsInBox)
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("Overpass request failed: 504"));

    expect((await service.processNext()).imported).toBe(false);
    expect(areas.importTile).toHaveBeenCalledTimes(1);
    expect(importQueue.fail).toHaveBeenCalledWith(91738, "Overpass request failed: 504");
    expect(importQueue.release).not.toHaveBeenCalled();
  });
});
