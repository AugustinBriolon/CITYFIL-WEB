import polyline from "@mapbox/polyline";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Activity } from "@/server/db/schema";
import type { NominatimClient } from "@/server/osm/nominatim-client";
import type { ActivityRepository } from "@/server/repositories/activity-repository";
import type { AreaRepository } from "@/server/repositories/area-repository";
import type { CityCatalogRepository } from "@/server/repositories/city-catalog-repository";
import type { CityImportQueueRepository } from "@/server/repositories/city-import-queue-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { UserCityRepository } from "@/server/repositories/user-city-repository";

import {
  createCityDetectionService,
  extractDiscoveryPoints,
  isPlausibleRun,
  MAX_NOMINATIM_LOOKUPS_PER_CHUNK,
  MAX_QUEUED_IMPORTS_PER_RUNNER,
} from "./city-detection-service";

function encodeStart(lat: number, lon: number) {
  return polyline.encode([
    [lat, lon],
    [lat + 0.001, lon + 0.001],
  ]);
}

function encodeRoute(points: Array<[number, number]>) {
  return polyline.encode(points);
}

function buildActivity(id: number, lat: number, lon: number): Activity {
  const now = new Date("2026-09-16T12:00:00Z");
  return {
    stravaActivityId: String(id),
    source: "strava",
    userId: "user-1",
    name: `Run ${id}`,
    sportType: "Run",
    distanceMeters: 5000,
    movingTimeSeconds: 1800,
    elevationGainMeters: 10,
    startDate: now,
    summaryPolyline: encodeStart(lat, lon),
    fullPolyline: null,
    manual: null,
    flagged: null,
    externalId: null,
    uploadId: null,
    deviceName: null,
    coverageMatchedAt: null,
    streetOffsetMeters: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe("extractDiscoveryPoints", () => {
  it("samples start, mid, and end of each polyline", () => {
    const polylineEncoded = encodeRoute([
      [48.9, 2.2],
      [48.91, 2.21],
      [48.92, 2.22],
      [48.93, 2.23],
      [48.94, 2.24],
    ]);
    expect(extractDiscoveryPoints([{ summaryPolyline: polylineEncoded }])).toEqual([
      { lat: 48.9, lon: 2.2 },
      { lat: 48.92, lon: 2.22 },
      { lat: 48.94, lon: 2.24 },
    ]);
  });

  it("dedupes indices on short polylines", () => {
    expect(extractDiscoveryPoints([{ summaryPolyline: encodeStart(48.92, 2.25) }])).toEqual([
      { lat: 48.92, lon: 2.25 },
      { lat: 48.921, lon: 2.251 },
    ]);
  });
});

describe("createCityDetectionService", () => {
  let activities: ActivityRepository;
  let areas: AreaRepository;
  let catalog: CityCatalogRepository;
  let userCities: UserCityRepository;
  let importQueue: CityImportQueueRepository;
  let coverage: Pick<CoverageRepository, "matchPendingActivities">;
  let nominatim: NominatimClient;
  let activityRows: Activity[];
  let linked: Array<{ osmRelationId: number; name: string }>;

  beforeEach(() => {
    activityRows = [];
    linked = [];
    activities = {
      listByUser: vi.fn(async () => activityRows),
      countForUser: vi.fn(async () => activityRows.length),
      upsertMany: vi.fn(),
      insertRecorded: vi.fn(),
      deleteForUser: vi.fn(),
      listWithoutFullTrace: vi.fn(),
      setFullTrace: vi.fn(),
    };
    areas = {
      listAll: vi.fn(async () => []),
      hasStreetsImported: vi.fn(async () => false),
      findAreasContainingPoints: vi.fn(async () => []),
      filterPointsOutsideAreas: vi.fn(async (points) => points),
      rebuildTwins: vi.fn(async () => 0),
      replaceArea: vi.fn(),
      hasImportTiles: vi.fn(async () => false),
      startTiledImport: vi.fn(async () => 0),
      importExtent: vi.fn(async () => null),
      nextImportTile: vi.fn(async () => null),
      importTile: vi.fn(async () => 0),
      finishTiledImport: vi.fn(async () => ({ segmentCount: 0, streetLengthMeters: 0 })),
    };
    catalog = {
      listAll: vi.fn(async () => []),
      upsertBoundaries: vi.fn(async () => 0),
      findContainingPoints: vi.fn(async () => []),
      filterPointsOutside: vi.fn(async (points) => points),
    };
    userCities = {
      upsertMany: vi.fn(async (_userId, cities) => {
        linked = [...linked, ...cities];
      }),
      listByUser: vi.fn(async () => linked),
      listGeocodeCells: vi.fn(async (): Promise<Set<string>> => new Set()),
      markGeocodeCells: vi.fn(async () => {}),
    };
    importQueue = {
      enqueueMissing: vi.fn(async () => 0),
      claimNext: vi.fn(async () => null),
      complete: vi.fn(),
      fail: vi.fn(),
      hasWork: vi.fn(async () => false),
      hasWorkForUser: vi.fn(async () => false),
      countWorkForUser: vi.fn(async () => 0),
      hasImportRunning: vi.fn(async () => false),
      hasImportSlot: vi.fn(async () => true),
      release: vi.fn(),
      reviveStalled: vi.fn(async () => false),
    };
    coverage = {
      matchPendingActivities: vi.fn(async () => 0),
    };
    nominatim = {
      reverseGeocode: vi.fn(async () => ({ kind: "miss" as const })),
    };
  });

  it("links cities already present in the shared street cache without Nominatim", async () => {
    activityRows = [buildActivity(1, 48.922, 2.252)];
    vi.mocked(areas.findAreasContainingPoints).mockResolvedValue([
      { osmRelationId: 91738, name: "Colombes", pointCount: 2 },
    ]);
    vi.mocked(areas.filterPointsOutsideAreas).mockResolvedValue([]);
    vi.mocked(catalog.filterPointsOutside).mockResolvedValue([]);

    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    await expect(service.discoverCitiesForUser("user-1")).resolves.toEqual({
      linkedCities: 1,
      queuedImports: 0,
      continues: false,
    });

    expect(nominatim.reverseGeocode).not.toHaveBeenCalled();
    expect(userCities.upsertMany).toHaveBeenCalledWith("user-1", [{ osmRelationId: 91738, name: "Colombes" }]);
    expect(importQueue.enqueueMissing).toHaveBeenCalledWith(
      [{ osmRelationId: 91738, name: "Colombes", priority: 2 }],
      MAX_QUEUED_IMPORTS_PER_RUNNER,
    );
    expect(coverage.matchPendingActivities).toHaveBeenCalledWith({ userId: "user-1" });
  });

  it("links cities from the boundary catalog without Nominatim", async () => {
    activityRows = [buildActivity(1, 48.85, 2.35)];
    vi.mocked(catalog.findContainingPoints).mockResolvedValue([{ osmRelationId: 7444, name: "Paris", pointCount: 3 }]);
    vi.mocked(areas.filterPointsOutsideAreas).mockResolvedValue([{ lat: 48.85, lon: 2.35 }]);
    vi.mocked(catalog.filterPointsOutside).mockResolvedValue([]);

    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    await expect(service.discoverCitiesForUser("user-1")).resolves.toMatchObject({ linkedCities: 1 });
    expect(nominatim.reverseGeocode).not.toHaveBeenCalled();
    expect(userCities.upsertMany).toHaveBeenCalledWith("user-1", [{ osmRelationId: 7444, name: "Paris" }]);
    expect(importQueue.enqueueMissing).toHaveBeenCalledWith(
      [{ osmRelationId: 7444, name: "Paris", priority: 3 }],
      MAX_QUEUED_IMPORTS_PER_RUNNER,
    );
  });

  it("geocodes unknown clusters in chunks and enqueues missing street imports", async () => {
    activityRows = Array.from({ length: MAX_NOMINATIM_LOOKUPS_PER_CHUNK + 2 }, (_, index) =>
      buildActivity(index + 1, 48.9 + index * 0.05, 2.2 + index * 0.05),
    );
    vi.mocked(nominatim.reverseGeocode).mockImplementation(async (lat) => ({
      kind: "hit" as const,
      result: {
        name: `City ${lat}`,
        osmRelationId: Math.round(lat * 1000),
        adminLevel: 8,
      },
    }));
    vi.mocked(importQueue.enqueueMissing).mockResolvedValue(2);

    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    await expect(service.discoverCitiesForUser("user-1")).resolves.toMatchObject({
      continues: true,
      queuedImports: 2,
    });

    expect(nominatim.reverseGeocode).toHaveBeenCalledTimes(MAX_NOMINATIM_LOOKUPS_PER_CHUNK);
    expect(importQueue.enqueueMissing).toHaveBeenCalled();
  });

  it("asks Nominatim once for a commune, keeps its outline, and skips the points inside it", async () => {
    // Six runs in six cells: the first four lie in the commune Nominatim names first.
    activityRows = Array.from({ length: 6 }, (_, index) => buildActivity(index + 1, 48.9 + index * 0.05, 2.2));
    const outline = [
      [
        [2.1, 48.85],
        [2.3, 48.85],
        [2.3, 49.07],
        [2.1, 49.07],
        [2.1, 48.85],
      ],
    ];
    vi.mocked(nominatim.reverseGeocode).mockImplementation(async (lat) =>
      lat < 49.07
        ? { kind: "hit" as const, result: { name: "Grande", osmRelationId: 1, adminLevel: 8, boundaryLines: outline } }
        : {
            kind: "hit" as const,
            result: { name: `Petite ${lat}`, osmRelationId: Math.round(lat * 100), adminLevel: 8 },
          },
    );
    vi.mocked(catalog.upsertBoundaries).mockResolvedValue(1);
    // The catalog answers for what it was just given: the points north of the outline are still outside.
    vi.mocked(catalog.filterPointsOutside).mockImplementation(async (points) =>
      vi.mocked(catalog.upsertBoundaries).mock.calls.length > 0 ? points.filter((point) => point.lat >= 49.07) : points,
    );

    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });
    const result = await service.discoverCitiesForUser("user-1");

    // One lookup for the four cells of the first commune, one for each of the two others.
    expect(nominatim.reverseGeocode).toHaveBeenCalledTimes(3);
    expect(catalog.upsertBoundaries).toHaveBeenCalledWith([
      { osmRelationId: 1, name: "Grande", adminLevel: 8, boundaryLines: outline },
    ]);
    expect(result).toMatchObject({ linkedCities: 3, continues: false });
    // The commune's import priority counts every cell found inside it, not only the one looked up.
    const queued = vi.mocked(importQueue.enqueueMissing).mock.calls.at(-1)![0];
    const grande = queued.find((city) => city.osmRelationId === 1)!;
    const petite = queued.find((city) => city.osmRelationId !== 1)!;
    expect(grande.priority).toBeGreaterThan(petite.priority!);
  });

  it("does not mark geocode cells when Nominatim is retryable", async () => {
    activityRows = [buildActivity(1, 48.9, 2.2)];
    vi.mocked(nominatim.reverseGeocode).mockResolvedValue({ kind: "retryable" });

    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    await service.discoverCitiesForUser("user-1");

    expect(userCities.markGeocodeCells).toHaveBeenCalledWith("user-1", []);
  });

  it("marks cells on miss so permanent non-communes are not retried every chunk", async () => {
    activityRows = [buildActivity(1, 48.9, 2.2)];
    vi.mocked(nominatim.reverseGeocode).mockResolvedValue({ kind: "miss" });

    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    await service.discoverCitiesForUser("user-1");

    expect(userCities.markGeocodeCells).toHaveBeenCalledWith("user-1", expect.arrayContaining([expect.any(String)]));
  });

  it("sets import priority from per-city discovery density, not global run count", async () => {
    activityRows = [buildActivity(1, 48.922, 2.252), buildActivity(2, 48.922, 2.252), buildActivity(3, 48.85, 2.35)];
    vi.mocked(areas.findAreasContainingPoints).mockResolvedValue([
      { osmRelationId: 91738, name: "Colombes", pointCount: 4 },
      { osmRelationId: 7444, name: "Paris", pointCount: 1 },
    ]);
    vi.mocked(areas.filterPointsOutsideAreas).mockResolvedValue([]);
    vi.mocked(catalog.filterPointsOutside).mockResolvedValue([]);

    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    await service.discoverCitiesForUser("user-1");

    expect(importQueue.enqueueMissing).toHaveBeenCalledWith(
      expect.arrayContaining([
        { osmRelationId: 91738, name: "Colombes", priority: 4 },
        { osmRelationId: 7444, name: "Paris", priority: 1 },
      ]),
      MAX_QUEUED_IMPORTS_PER_RUNNER,
    );
  });

  it("keeps a runner to a few queued street imports at a time", async () => {
    activityRows = [buildActivity(1, 48.92, 2.25)];
    vi.mocked(areas.findAreasContainingPoints).mockResolvedValue([
      { osmRelationId: 91738, name: "Colombes", pointCount: 2 },
    ]);
    vi.mocked(areas.filterPointsOutsideAreas).mockResolvedValue([]);
    vi.mocked(catalog.filterPointsOutside).mockResolvedValue([]);
    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    vi.mocked(importQueue.countWorkForUser).mockResolvedValue(MAX_QUEUED_IMPORTS_PER_RUNNER - 1);
    await service.discoverCitiesForUser("user-1");
    expect(importQueue.enqueueMissing).toHaveBeenLastCalledWith(expect.any(Array), 1);

    vi.mocked(importQueue.countWorkForUser).mockResolvedValue(MAX_QUEUED_IMPORTS_PER_RUNNER + 4);
    await service.discoverCitiesForUser("user-1");
    expect(importQueue.enqueueMissing).toHaveBeenLastCalledWith(expect.any(Array), 0);
  });

  it("still queues a city that an earlier pass linked but held back for the budget", async () => {
    activityRows = [buildActivity(1, 48.92, 2.25)];
    linked = [{ osmRelationId: 555, name: "Held back" }];
    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    await service.discoverCitiesForUser("user-1");

    expect(importQueue.enqueueMissing).toHaveBeenCalledWith(
      expect.arrayContaining([{ osmRelationId: 555, name: "Held back", priority: 1 }]),
      MAX_QUEUED_IMPORTS_PER_RUNNER,
    );
  });

  it("opens no city from activities nobody could have run", async () => {
    activityRows = [{ ...buildActivity(1, 35.68, 139.76), distanceMeters: 40_000, movingTimeSeconds: 3_600 }];
    const service = createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      coverage,
      nominatim,
    });

    await expect(service.discoverCitiesForUser("user-1")).resolves.toEqual({
      linkedCities: 0,
      queuedImports: 0,
      continues: false,
    });
    expect(importQueue.enqueueMissing).not.toHaveBeenCalled();
  });
});

describe("isPlausibleRun", () => {
  it("accepts runs and refuses rides, teleports and impossible distances", () => {
    expect(isPlausibleRun({ distanceMeters: 5_000, movingTimeSeconds: 1_800 })).toBe(true);
    expect(isPlausibleRun({ distanceMeters: 42_195, movingTimeSeconds: 7_235 })).toBe(true);
    expect(isPlausibleRun({ distanceMeters: 40_000, movingTimeSeconds: 3_600 })).toBe(false);
    expect(isPlausibleRun({ distanceMeters: 5_000, movingTimeSeconds: 0 })).toBe(false);
    expect(isPlausibleRun({ distanceMeters: 250_000, movingTimeSeconds: 100_000 })).toBe(false);
  });
});
