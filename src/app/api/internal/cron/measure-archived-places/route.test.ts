/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const measure = vi.fn();
const listArchivedPending = vi.fn();
const forget = vi.fn();
const add = vi.fn();
const isCronCall = vi.fn();
vi.mock("@/server/cron/is-cron-call", () => ({ isCronCall: () => isCronCall() }));
vi.mock("@/server/jobs/job-queue", () => ({ findJobQueue: () => ({ add }) }));
vi.mock("@/server/services", () => ({
  getServices: () => ({ archivedPlaces: { measure }, cityPlaces: { listArchivedPending } }),
}));
vi.mock("@/server/cities/public-city-pages", () => ({ loadCityPlaces: { forget: (id: number) => forget(id) } }));

import { GET } from "./route";

const call = (query: string) =>
  GET(new Request(`https://cityfil.test/api/internal/cron/measure-archived-places?${query}`));
const PARK = { kind: "park", name: "Jardin public", areaSquareMeters: 180_000, pathMeters: 2_400 };

describe("measuring archived cities' places", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    isCronCall.mockReturnValue(true);
    measure.mockResolvedValue([PARK]);
    listArchivedPending.mockResolvedValue([{ areaId: 7, name: "Saint-Omer" }]);
  });

  it("refuses a call without the cron secret", async () => {
    isCronCall.mockReturnValue(false);
    expect((await call("city=7&write=1")).status).toBe(403);
    expect(measure).not.toHaveBeenCalled();
  });

  it("only writes, and only drops what the page kept, with write=1", async () => {
    expect(await (await call("city=7")).json()).toMatchObject({ write: false, shown: [PARK] });
    expect(measure).toHaveBeenLastCalledWith(7, { write: false });
    expect(forget).not.toHaveBeenCalled();

    await call("city=7&write=1");
    expect(measure).toHaveBeenLastCalledWith(7, { write: true });
    expect(forget).toHaveBeenCalledWith(7);
  });

  it("queues one job per city never read, and nothing without write=1", async () => {
    expect(await (await call("limit=50")).json()).toEqual({ write: false, pending: 1, queued: 0 });
    expect(add).not.toHaveBeenCalled();

    expect(await (await call("limit=5000&write=1")).json()).toMatchObject({ queued: 1 });
    expect(listArchivedPending).toHaveBeenLastCalledWith(200);
    expect(add).toHaveBeenCalledWith("measure-archived-places", [
      { path: "/api/internal/cron/measure-archived-places?city=7&write=1" },
    ]);
  });

  it("answers a failure without hiding it, and keeps the page as it was", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    measure.mockRejectedValue(new Error("Overpass"));
    const answer = await call("city=7&write=1");
    expect(answer.status).toBe(502);
    expect(forget).not.toHaveBeenCalled();
  });
});
