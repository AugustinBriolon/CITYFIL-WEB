/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const areas = { hasStreetsImported: vi.fn(), archiveCityStreets: vi.fn() };
const freezeCityPages = vi.fn();
vi.mock("@/server/cron/is-cron-call", () => ({ isCronCall: () => true }));
vi.mock("@/server/jobs/job-queue", () => ({ findJobQueue: () => undefined }));
vi.mock("@/server/services", () => ({
  getServices: () => ({ areas, publicCities: { slugOf: async () => "nantes" } }),
}));
vi.mock("@/server/cities/public-city-pages", () => ({
  freezeCityPages: (slug: string, areaId: number) => freezeCityPages(slug, areaId),
}));

import { GET } from "./route";

const archive = async () =>
  (await GET(new Request("https://cityfil.test/api/internal/cron/archive-city-streets?city=59874"))).json();

describe("archiving one city", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
    freezeCityPages.mockResolvedValue(true);
    areas.archiveCityStreets.mockResolvedValue(true);
  });

  it("keeps its pages, then drops its streets", async () => {
    areas.hasStreetsImported.mockResolvedValue(true);
    expect(await archive()).toMatchObject({ archived: true });
    expect(freezeCityPages).toHaveBeenCalledWith("nantes", 59874);
  });

  it("leaves the pages kept alone when the job is delivered again", async () => {
    areas.hasStreetsImported.mockResolvedValue(false);
    expect(await archive()).toMatchObject({ archived: false });
    expect(freezeCityPages).not.toHaveBeenCalled();
    expect(areas.archiveCityStreets).not.toHaveBeenCalled();
  });
});
