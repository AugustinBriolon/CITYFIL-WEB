/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const areas = { listArchivedWithoutStreetCount: vi.fn(), storeArchivedStreetCount: vi.fn() };
const frozen = vi.fn();
const forgetList = vi.fn();
const forgetRankings = vi.fn();
vi.mock("@/server/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/server/services", () => ({ getServices: () => ({ areas }) }));
vi.mock("@/server/cities/public-city-pages", () => ({
  loadCityFigures: { frozen: (slug: string) => frozen(slug) },
  listCityPages: { forget: () => forgetList() },
  loadCityRankings: { forget: () => forgetRankings() },
}));

import { GET } from "./route";

const call = async (query: string, secret = "secret") => {
  const response = await GET(
    new Request(`https://cityfil.test/api/internal/cron/backfill-archived-street-counts${query}`, {
      headers: { authorization: `Bearer ${secret}` },
    }),
  );
  return { status: response.status, body: await response.json() };
};
const page = (areaId: number, streetCount: number) => ({ city: { areaId, streetCount } });

describe("backfill of archived street counts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    areas.listArchivedWithoutStreetCount.mockResolvedValue([
      { osmRelationId: 1, slug: "nantes" },
      { osmRelationId: 2, slug: "lille" },
      { osmRelationId: 3, slug: "vide" },
      { osmRelationId: 4, slug: null },
    ]);
    areas.storeArchivedStreetCount.mockResolvedValue(true);
    const pages = new Map([
      ["nantes", page(1, 2760)],
      ["vide", page(3, 0)],
    ]);
    frozen.mockImplementation(async (slug: string) => pages.get(slug));
  });

  it("is refused without the cron secret", async () => {
    expect((await call("?write=1", "wrong")).status).toBe(403);
    expect(areas.listArchivedWithoutStreetCount).not.toHaveBeenCalled();
  });

  it("writes nothing unless told to, and says what it would do", async () => {
    expect((await call("?after=5&limit=4")).body).toEqual({
      write: false,
      read: 4,
      counted: 1,
      stored: 0,
      unknown: [2, 3, 4],
      next: 4,
    });
    expect(areas.listArchivedWithoutStreetCount).toHaveBeenCalledWith({ after: 5, limit: 4 });
    expect(areas.storeArchivedStreetCount).not.toHaveBeenCalled();
    expect(forgetList).not.toHaveBeenCalled();
  });

  it("stores the counts found, leaves the others, and drops the lists kept for the day", async () => {
    expect((await call("?write=1")).body).toMatchObject({ stored: 1, unknown: [2, 3, 4], next: null });
    expect(areas.storeArchivedStreetCount.mock.calls).toEqual([[1, 2760]]);
    expect(forgetList).toHaveBeenCalledOnce();
    expect(forgetRankings).toHaveBeenCalledOnce();
  });
});
