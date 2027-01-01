import { beforeEach, describe, expect, it, vi } from "vitest";

const publicCities = {
  findBySlug: vi.fn(),
  routeStart: vi.fn(),
  planNewcomerLoop: vi.fn(),
  listNearestCities: vi.fn(),
};
const cityPlaces = { list: vi.fn() };

vi.mock("next/cache", () => ({ unstable_cache: <T>(load: T) => load }));
vi.mock("@/server/services", () => ({ getServices: () => ({ publicCities, cityPlaces }) }));

const { loadCityNeighbours, loadCityPlaces, loadCityRoute } = await import("./public-city-pages");

const city = (streetCount: number) => ({
  areaId: 7,
  slug: "colombes",
  name: "Colombes",
  inseeCode: "92025",
  countryCode: "FR",
  streetCount,
  streetLengthMeters: 120_000,
  updatedAt: new Date("2026-12-01T00:00:00Z"),
});

describe("loadCityRoute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    publicCities.routeStart.mockResolvedValue({ lng: 2.25, lat: 48.92 });
    publicCities.planNewcomerLoop.mockResolvedValue({ meters: 10_000 });
  });

  it("plans no loop for a city too small to index", async () => {
    publicCities.findBySlug.mockResolvedValue(city(5));

    await expect(loadCityRoute("colombes", 10)).resolves.toBeNull();
    expect(publicCities.planNewcomerLoop).not.toHaveBeenCalled();
  });

  it("plans the loop of an indexable city", async () => {
    publicCities.findBySlug.mockResolvedValue(city(400));

    const route = await loadCityRoute("colombes", 10);

    expect(route?.loop).toEqual({ meters: 10_000 });
    expect(publicCities.planNewcomerLoop).toHaveBeenCalledWith(7, 10_000, { lng: 2.25, lat: 48.92 });
  });
});

describe("loadCityNeighbours", () => {
  it("keeps the eight nearest cities worth indexing, in order", async () => {
    const near = Array.from({ length: 12 }, (_, index) => ({
      ...city(index === 1 ? 5 : 400),
      slug: `ville-${index}`,
      name: `Ville ${index}`,
    }));
    publicCities.listNearestCities.mockResolvedValue(near);

    const neighbours = await loadCityNeighbours(7);

    expect(neighbours.map(({ slug }) => slug)).toEqual([0, 2, 3, 4, 5, 6, 7, 8].map((index) => `ville-${index}`));
    expect(neighbours[0]).toEqual({ slug: "ville-0", name: "Ville 0" });
  });
});

describe("loadCityPlaces", () => {
  it("names the places worth running in, read apart from the city's figures", async () => {
    const park = { kind: "park", name: "Jardin public", areaSquareMeters: 180_000, pathMeters: 2_400 };
    cityPlaces.list.mockResolvedValue([{ ...park, name: "Square", pathMeters: 40 }, park]);

    await expect(loadCityPlaces(7)).resolves.toEqual([park]);
    expect(cityPlaces.list).toHaveBeenCalledWith(7);
  });
});
