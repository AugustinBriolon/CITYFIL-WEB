import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceHarness, HARNESS_ATHLETE_ID } from "@tests/fakes/service-harness";

import { toActivityRecord } from "../strava/run-activity";
import { StravaApiError } from "../strava/strava-client";

import { createStravaDisconnectService } from "./strava-disconnect-service";

describe("createStravaDisconnectService", () => {
  let harness: Awaited<ReturnType<typeof createServiceHarness>>;
  let service: ReturnType<typeof createStravaDisconnectService>;
  const reportError = vi.fn();

  beforeEach(async () => {
    reportError.mockReset();
    harness = await createServiceHarness();
    service = createStravaDisconnectService({ ...harness, reportError });
    await harness.activities.upsertMany([toActivityRecord(harness.buildOwnedActivity({ id: "1" }), harness.user.id)]);
    const imported = harness.activityRows.get("1")!;
    harness.activityRows.set("-1", { ...imported, stravaActivityId: "-1", source: "cityfil" });
  });

  const addApple = () =>
    harness.appleAccounts.link(harness.user.id, { subject: "apple-1", refreshTokenEncrypted: null });

  it("revokes Strava, and forgets the athlete and their runs but not Cityfil's own", async () => {
    await addApple();

    expect(await service.disconnect(harness.user.id)).toBe("disconnected");

    expect(harness.strava.deauthorize).toHaveBeenCalledWith("access");
    expect(await harness.accounts.findByAthleteId(HARNESS_ATHLETE_ID)).toBeUndefined();
    expect([...harness.activityRows.keys()]).toEqual(["-1"]);
    expect(await harness.users.findById(harness.user.id)).toBeDefined();
  });

  it("refuses when Strava is the only way into the account, and touches nothing", async () => {
    expect(await service.disconnect(harness.user.id)).toBe("only_sign_in");

    expect(harness.strava.deauthorize).not.toHaveBeenCalled();
    expect(await harness.accounts.findByAthleteId(HARNESS_ATHLETE_ID)).toBeDefined();
    expect(harness.activityRows.size).toBe(2);
  });

  it("still disconnects when Strava cannot be reached", async () => {
    await addApple();
    harness.strava.deauthorize.mockRejectedValueOnce(new StravaApiError(503, "Unavailable"));

    expect(await service.disconnect(harness.user.id)).toBe("disconnected");

    expect(await harness.accounts.findByAthleteId(HARNESS_ATHLETE_ID)).toBeUndefined();
    expect(reportError).toHaveBeenCalledOnce();
  });

  it("has nothing to do the second time", async () => {
    await addApple();
    await service.disconnect(harness.user.id);

    expect(await service.disconnect(harness.user.id)).toBe("disconnected");
    expect(harness.strava.deauthorize).toHaveBeenCalledOnce();
  });
});
