import { beforeEach, describe, expect, it } from "vitest";

import { createServiceHarness } from "@tests/fakes/service-harness";

import { createStravaReviewService } from "./strava-review-service";

describe("createStravaReviewService", () => {
  let harness: Awaited<ReturnType<typeof createServiceHarness>>;

  beforeEach(async () => {
    harness = await createServiceHarness();
  });

  const store = async (...ids: string[]) => {
    const { toActivityRecord } = await import("../strava/run-activity");
    await harness.activities.upsertMany(
      ids.map((id) => toActivityRecord(harness.buildOwnedActivity({ id }), harness.user.id)),
    );
  };
  const review = async () =>
    createStravaReviewService(harness).review((await harness.accounts.findByUserId(harness.user.id))!);

  it("tells runs Strava confirms from those it changed or no longer gives, and changes none", async () => {
    await store("1", "2", "3");
    harness.strava.listActivities
      .mockResolvedValueOnce([
        harness.buildOwnedActivity({ id: "1" }),
        harness.buildOwnedActivity({ id: "2", distance: 1 }),
      ])
      .mockResolvedValueOnce([]);

    expect(await review()).toEqual({ confirmed: ["1"], edited: ["2"], missing: ["3"], requests: 2 });
    expect([...harness.activityRows.keys()].sort()).toEqual(["1", "2", "3"]);
  });

  it("goes past a short page, and calls a run missing when it is no longer a run", async () => {
    await store("1", "2");
    harness.strava.listActivities
      .mockResolvedValueOnce([harness.buildOwnedActivity({ id: "1", sport_type: "Ride" })])
      .mockResolvedValueOnce([harness.buildOwnedActivity({ id: "2" })])
      .mockResolvedValueOnce([]);

    expect(await review()).toMatchObject({ confirmed: ["2"], missing: ["1"], requests: 3 });
  });

  it("gives no verdict on a history read in part", async () => {
    await store("1");
    harness.strava.listActivities.mockResolvedValueOnce([]).mockReset().mockRejectedValue(new Error("Strava is down"));

    await expect(review()).rejects.toThrow("Strava is down");
  });
});
