/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findJobQueue } = vi.hoisted(() => ({ findJobQueue: vi.fn() }));
vi.mock("@/server/cron/is-cron-call", () => ({ isCronCall: () => true }));
vi.mock("@/server/jobs/job-queue", () => ({ findJobQueue }));
vi.mock("@/server/cities/public-city-pages", () => ({
  listCityPages: async () => [{ slug: "paris", streetLengthMeters: 1, indexable: true }],
}));

import { GET } from "./route";

const tick = async () => (await GET(new Request("https://app.cityfil.run/api/internal/cron/warm-city-pages"))).json();

describe("GET /api/internal/cron/warm-city-pages", () => {
  beforeEach(() => void vi.clearAllMocks());

  it("does nothing without a job queue", async () => {
    findJobQueue.mockReturnValue(undefined);

    expect(await tick()).toEqual({ queued: 0 });
  });

  it("leaves one visit per page to the job queue", async () => {
    const add = vi.fn();
    findJobQueue.mockReturnValue({ add });

    expect(await tick()).toEqual({ queued: 4 });
    expect(add).toHaveBeenCalledExactlyOnceWith("warm-city-pages", [
      { path: "/fr/courir/paris", through: "site" },
      { path: "/fr/courir/paris/parcours-5-km", through: "site" },
      { path: "/fr/courir/paris/parcours-10-km", through: "site" },
      { path: "/fr/courir/paris/parcours-15-km", through: "site" },
    ]);
  });
});
