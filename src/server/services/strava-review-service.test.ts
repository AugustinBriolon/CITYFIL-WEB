import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceHarness } from "@tests/fakes/service-harness";

import { StravaApiError } from "../strava/strava-client";

import { createStravaReviewService, EDITS_PER_REVIEW } from "./strava-review-service";

describe("createStravaReviewService", () => {
  let harness: Awaited<ReturnType<typeof createServiceHarness>>;

  beforeEach(async () => {
    harness = await createServiceHarness();
    webhook.reconcileActivity.mockClear();
  });

  const store = async (...ids: string[]) => {
    const { toActivityRecord } = await import("../strava/run-activity");
    await harness.activities.upsertMany(
      ids.map((id) => toActivityRecord(harness.buildOwnedActivity({ id }), harness.user.id)),
    );
  };
  const webhook = { reconcileActivity: vi.fn(async () => null) };
  const service = () => createStravaReviewService({ ...harness, webhook });
  const review = async () => service().review((await harness.accounts.findByUserId(harness.user.id))!);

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

  describe("reviewDue", () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const athleteId = "42";
    const daysAgo = (days: number) => new Date(harness.now().getTime() - days * DAY_MS);
    const account = () => harness.accounts.findByAthleteId(athleteId);

    it("reads edited runs again, deletes none, and keeps the date and what Strava no longer gives", async () => {
      await store("1", "2", "3");
      await harness.accounts.markSynced(athleteId, daysAgo(1));
      harness.strava.listActivities
        .mockResolvedValueOnce([
          harness.buildOwnedActivity({ id: "1" }),
          harness.buildOwnedActivity({ id: "2", distance: 1 }),
        ])
        .mockResolvedValueOnce([]);

      expect(await service().reviewDue(2, () => false)).toBe(1);

      expect(webhook.reconcileActivity.mock.calls).toEqual([[athleteId, "2"]]);
      expect([...harness.activityRows.keys()].sort()).toEqual(["1", "2", "3"]);
      expect(await account()).toMatchObject({ reviewedAt: harness.now(), unconfirmedRuns: 1 });
    });

    it("leaves alone a runner read this week, one still importing, and everyone once told to stop", async () => {
      expect(await service().reviewDue(2, () => false)).toBe(0);
      await harness.accounts.markSynced(athleteId, daysAgo(9));
      await harness.accounts.markReviewed(athleteId, daysAgo(5), 0);
      expect(await service().reviewDue(2, () => false)).toBe(0);
      await harness.accounts.markReviewed(athleteId, daysAgo(7), 0);
      expect(await service().reviewDue(2, () => true)).toBe(0);
      expect(harness.strava.listActivities).not.toHaveBeenCalled();
    });

    it("keeps a runner due when Strava fails, goes on to the next, but stops at the rate limit", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      await harness.accounts.markSynced(athleteId, daysAgo(1));
      const other = await harness.accounts.createWithUser(
        { displayName: "Grace", avatarUrl: null },
        {
          athleteId: "43",
          accessTokenEncrypted: "enc(a)",
          refreshTokenEncrypted: "enc(r)",
          tokenExpiresAt: daysAgo(-1),
        },
      );
      await harness.accounts.markSynced("43", daysAgo(1));

      harness.strava.listActivities.mockRejectedValueOnce(new StravaApiError(429, "Too many requests"));
      expect(await service().reviewDue(2, () => false)).toBe(0);
      expect(harness.strava.listActivities).toHaveBeenCalledTimes(1);

      harness.strava.listActivities.mockRejectedValueOnce(new Error("Strava is down")).mockResolvedValueOnce([]);
      expect(await service().reviewDue(2, () => false)).toBe(1);
      expect((await account())?.reviewedAt).toBeNull();
      expect((await harness.accounts.findByUserId(other.id))?.reviewedAt).toEqual(harness.now());
    });

    it("caps the edited runs read again at once", async () => {
      const ids = Array.from({ length: EDITS_PER_REVIEW + 2 }, (_, index) => String(index + 1));
      await store(...ids);
      await harness.accounts.markSynced(athleteId, daysAgo(1));
      harness.strava.listActivities
        .mockResolvedValueOnce(ids.map((id) => harness.buildOwnedActivity({ id, distance: 1 })))
        .mockResolvedValueOnce([]);

      await service().reviewDue(1, () => false);
      expect(webhook.reconcileActivity).toHaveBeenCalledTimes(EDITS_PER_REVIEW);
    });
  });
});
