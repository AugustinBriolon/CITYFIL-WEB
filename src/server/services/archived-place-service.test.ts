import { describe, expect, it, vi } from "vitest";

import { createArchivedPlaceService } from "./archived-place-service";

const BOX = { west: 2, south: 48, east: 2.01, north: 48.01 };
const street = (osmWayId: number, west: number) => ({
  osmWayId,
  name: null,
  highway: "footway",
  countsForCoverage: true,
  coordinates: [
    [west, 48.005],
    [west + 0.002, 48.005],
  ] as [number, number][],
});
const PARK = { kind: "park" as const, name: "Jardin public", areaSquareMeters: 180_000, pathMeters: 2_400 };

function build({ box = BOX as typeof BOX | null, streets = [street(1, 2.001), street(2, 2.05)] } = {}) {
  const cityPlaces = { archivedBox: vi.fn(async () => box), measureArchived: vi.fn(async () => [PARK]) };
  const overpass = { fetchPlaces: vi.fn(async () => []), fetchStreetsInBox: vi.fn(async () => streets) };
  return { cityPlaces, overpass, service: createArchivedPlaceService({ cityPlaces, overpass }) };
}

describe("archived place service", () => {
  it("measures on the streets that reach the city, not on the whole cells", async () => {
    const { service, cityPlaces, overpass } = build();
    await expect(service.measure(7, { write: true })).resolves.toEqual([PARK]);
    expect(overpass.fetchStreetsInBox).toHaveBeenCalledWith(BOX);
    expect(cityPlaces.measureArchived).toHaveBeenCalledWith(7, [], [street(1, 2.001)], { write: true });
  });

  it("asks nothing for a city that holds its streets", async () => {
    const { service, overpass } = build({ box: null });
    await expect(service.measure(7, { write: true })).resolves.toBeNull();
    expect(overpass.fetchPlaces).not.toHaveBeenCalled();
  });

  it("fails rather than measure on no street", async () => {
    const { service, cityPlaces } = build({ streets: [street(2, 2.05)] });
    await expect(service.measure(7, { write: true })).rejects.toThrow("No street");
    expect(cityPlaces.measureArchived).not.toHaveBeenCalled();
  });
});
