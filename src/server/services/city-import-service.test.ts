import { describe, expect, it, vi } from "vitest";

import type { OverpassClient } from "@/server/osm/overpass-client";
import type { AreaImport, AreaRepository } from "@/server/repositories/area-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";

import { createCityImportService } from "./city-import-service";

const extent = { west: 2.2, south: 48.9, east: 2.3, north: 48.95 };
const city: AreaImport = {
  osmRelationId: 91738,
  name: "Colombes",
  adminLevel: 8,
  boundaryLines: [],
  streets: [],
};

describe("createCityImportService", () => {
  it("marks that city's runs pending before replacing streets, then rematches a batch", async () => {
    const calls: string[] = [];
    const overpass: OverpassClient = {
      fetchIdentities: async () => [],
      fetchPlaces: async () => [],
      fetchDuplicateFootwayIds: async () => [],
      fetchCommunes: async () => [],
      fetchCity: vi.fn().mockResolvedValue(city),
      fetchBoundary: vi.fn(),
      fetchStreetsInBox: vi.fn(),
      fetchAdminCitiesInRegion: vi.fn(),
    };
    const areas: AreaRepository = {
      listAll: vi.fn(async () => []),
      hasStreetsImported: vi.fn(async () => false),
      listArchivableCities: vi.fn(async () => []),
      archiveCityStreets: vi.fn(async () => false),
      listArchivedWithoutStreetCount: vi.fn(async () => []),
      storeArchivedStreetCount: vi.fn(async () => false),
      findAreasContainingPoints: vi.fn(async () => []),
      filterPointsOutsideAreas: vi.fn(async (points) => points),
      rebuildTwins: vi.fn(async () => 0),
      replaceArea: vi.fn(async () => {
        calls.push("replaceArea");
        return { segmentCount: 3000, streetLengthMeters: 110_000 };
      }),
      hasImportTiles: vi.fn(async () => false),
      startTiledImport: vi.fn(async () => 0),
      importExtent: vi.fn(async () => extent),
      listImportTiles: vi.fn(async () => []),
      importTile: vi.fn(async () => 0),
      finishTiledImport: vi.fn(async () => ({ segmentCount: 0, streetLengthMeters: 0 })),
    };
    const coverage: Pick<
      CoverageRepository,
      "markActivitiesPendingForArea" | "markActivitiesPendingInBox" | "matchPendingActivities"
    > = {
      markActivitiesPendingInBox: vi.fn(async () => {
        calls.push("markActivitiesPendingInBox");
        return 4;
      }),
      markActivitiesPendingForArea: vi.fn(async (areaId) => {
        calls.push(`markActivitiesPendingForArea:${areaId}`);
      }),
      matchPendingActivities: vi
        .fn()
        .mockImplementationOnce(async () => {
          calls.push("matchPendingActivities");
          return 116;
        })
        .mockResolvedValue(0),
    };

    const result = await createCityImportService({ overpass, areas, coverage }).importCity(91738);

    expect(overpass.fetchCity).toHaveBeenCalledWith(91738);
    expect(areas.replaceArea).toHaveBeenCalledWith(city);
    expect(coverage.markActivitiesPendingForArea).toHaveBeenCalledWith(91738);
    expect(coverage.matchPendingActivities).toHaveBeenCalledWith();
    expect(calls).toEqual([
      "markActivitiesPendingForArea:91738",
      "replaceArea",
      "markActivitiesPendingInBox",
      "matchPendingActivities",
    ]);
    expect(coverage.markActivitiesPendingInBox).toHaveBeenCalledWith(91738, extent);
    expect(result).toEqual({ name: "Colombes", segmentCount: 3000, streetLengthMeters: 110_000, matchedRuns: 116 });
  });
});
