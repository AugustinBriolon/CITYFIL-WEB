import { beforeEach, describe, expect, it, vi } from "vitest";

import { refusedGrant } from "@tests/fakes/fake-strava-client";
import { createServiceHarness, HARNESS_ATHLETE_ID, HARNESS_NOW } from "@tests/fakes/service-harness";

import { StravaApiError } from "../strava/strava-client";
import type { StravaWebhookEvent } from "../strava/strava-types";

import { createStravaWebhookService } from "./strava-webhook-service";

function activityEvent(overrides: Partial<StravaWebhookEvent> = {}): StravaWebhookEvent {
  return {
    object_type: "activity",
    object_id: "1001",
    aspect_type: "create",
    owner_id: HARNESS_ATHLETE_ID,
    subscription_id: 1,
    event_time: 1_758_000_000,
    ...overrides,
  };
}

describe("createStravaWebhookService", () => {
  let harness: Awaited<ReturnType<typeof createServiceHarness>>;
  let service: ReturnType<typeof createStravaWebhookService>;

  beforeEach(async () => {
    harness = await createServiceHarness();
    service = createStravaWebhookService(harness);
  });

  it("imports a newly created run", async () => {
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));

    expect(await service.handleEvent(activityEvent())).toBe(harness.user.id);

    expect(harness.activityRows.get("1001")).toMatchObject({ userId: harness.user.id, name: "Morning Run" });
  });

  it("names no runner to look for new cities when a run is only edited", async () => {
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));

    expect(await service.handleEvent(activityEvent({ aspect_type: "update" }))).toBeNull();
  });

  it("matches the imported run against street coverage", async () => {
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));

    await service.handleEvent(activityEvent());

    expect(harness.activityRows.get("1001")?.coverageMatchedAt).toEqual(HARNESS_NOW);
  });

  it("does not fail the webhook when coverage matching errors", async () => {
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));
    vi.spyOn(harness.coverage, "matchPendingActivities").mockRejectedValueOnce(new Error("postgis down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(service.handleEvent(activityEvent())).resolves.toBe(harness.user.id);
  });

  it("tells the runner what a new run conquered, comparing coverage before and after matching it", async () => {
    const announceRun = vi.fn(async () => ({ gain: null, passes: [] }));
    service = createStravaWebhookService({
      ...harness,
      runNotify: { announceRun, announceBadges: vi.fn(async () => null), announceZones: vi.fn(async () => {}) },
    });
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));

    await service.handleEvent(activityEvent());

    expect(announceRun).toHaveBeenCalledWith(harness.user.id, expect.any(Array), expect.any(Array));
  });

  it("refreshes badges after a matched run and announces the ones it unlocked", async () => {
    const announceRun = vi.fn(async () => ({ gain: null, passes: [] }));
    const announceBadges = vi.fn(async () => null);
    const announceZones = vi.fn(async () => {});
    const newBadges = [{ id: "explorer:10", cityName: null }];
    const refreshForUser = vi.fn(async () => ({ newBadges }));
    service = createStravaWebhookService({
      ...harness,
      runNotify: { announceRun, announceBadges, announceZones },
      conquest: { refreshForUser },
    });
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));

    await service.handleEvent(activityEvent());

    expect(refreshForUser).toHaveBeenCalledWith(harness.user.id);
    expect(announceBadges).toHaveBeenCalledWith(harness.user.id, newBadges);
  });

  it("stays quiet when the run could not be matched", async () => {
    const announceRun = vi.fn(async () => ({ gain: null, passes: [] }));
    service = createStravaWebhookService({
      ...harness,
      runNotify: { announceRun, announceBadges: vi.fn(async () => null), announceZones: vi.fn(async () => {}) },
    });
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));
    vi.spyOn(harness.coverage, "matchPendingActivities").mockRejectedValueOnce(new Error("postgis down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await service.handleEvent(activityEvent());

    expect(announceRun).not.toHaveBeenCalled();
  });

  it("removes a run that Strava no longer returns, and recounts what its runner covers", async () => {
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));
    await service.handleEvent(activityEvent());
    const recount = vi.spyOn(harness.coverage, "refreshCityCoverage");

    await service.handleEvent(activityEvent({ aspect_type: "delete" }));

    expect(harness.activityRows.has("1001")).toBe(false);
    expect(recount).toHaveBeenCalledExactlyOnceWith({ userId: expect.any(String) });
  });

  it("keeps a run when a forged delete event targets an activity that still exists", async () => {
    harness.strava.getActivity.mockResolvedValue(harness.buildOwnedActivity({ id: "1001" }));
    await service.handleEvent(activityEvent());

    await service.handleEvent(activityEvent({ aspect_type: "delete" }));

    expect(harness.activityRows.has("1001")).toBe(true);
  });

  it("removes a run whose sport type changed to something else", async () => {
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));
    await service.handleEvent(activityEvent());
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001", sport_type: "Ride" }));

    await service.handleEvent(activityEvent({ aspect_type: "update" }));

    expect(harness.activityRows.has("1001")).toBe(false);
  });

  it("never imports another athlete's public activity", async () => {
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ athlete: { id: "999" } }));

    await service.handleEvent(activityEvent());

    expect(harness.activityRows.size).toBe(0);
  });

  it("ignores events for athletes that are not linked", async () => {
    await service.handleEvent(activityEvent({ owner_id: "12345" }));
    expect(harness.strava.getActivity).not.toHaveBeenCalled();
  });

  it("deletes the user when Strava confirms the deauthorization", async () => {
    harness.strava.refreshAccessToken.mockRejectedValueOnce(refusedGrant());

    await service.handleEvent(
      activityEvent({ object_type: "athlete", aspect_type: "update", updates: { authorized: "false" } }),
    );

    expect(await harness.users.findById(harness.user.id)).toBeUndefined();
    expect(await harness.accounts.findByAthleteId(HARNESS_ATHLETE_ID)).toBeUndefined();
  });

  it("keeps every user when Strava refuses the application itself", async () => {
    harness.strava.refreshAccessToken.mockRejectedValueOnce(
      new StravaApiError(403, "Forbidden", [{ resource: "Application", field: "Status", code: "Inactive" }]),
    );

    await expect(
      service.handleEvent(
        activityEvent({ object_type: "athlete", aspect_type: "update", updates: { authorized: "false" } }),
      ),
    ).rejects.toThrow(StravaApiError);

    expect(await harness.users.findById(harness.user.id)).toBeDefined();
    expect(await harness.accounts.findByAthleteId(HARNESS_ATHLETE_ID)).toBeDefined();
  });

  it("keeps a runner who also signs in with Apple, and only forgets what came from Strava", async () => {
    await harness.appleAccounts.link(harness.user.id, { subject: "apple-1", refreshTokenEncrypted: null });
    harness.strava.getActivity.mockResolvedValueOnce(harness.buildOwnedActivity({ id: "1001" }));
    await service.handleEvent(activityEvent());
    const imported = harness.activityRows.get("1001")!;
    harness.activityRows.set("-1", { ...imported, stravaActivityId: "-1", source: "cityfil" });
    harness.strava.refreshAccessToken.mockRejectedValueOnce(refusedGrant());

    await service.handleEvent(
      activityEvent({ object_type: "athlete", aspect_type: "update", updates: { authorized: "false" } }),
    );

    expect(await harness.users.findById(harness.user.id)).toBeDefined();
    expect(await harness.accounts.findByAthleteId(HARNESS_ATHLETE_ID)).toBeUndefined();
    expect([...harness.activityRows.keys()]).toEqual(["-1"]);
  });

  it("keeps the user when concurrent forged deauthorizations race the refresh-token rotation", async () => {
    // Strava-like rotation: each refresh token works once, then is rejected.
    const spent = new Set<string>();
    let generation = 0;
    harness.strava.refreshAccessToken.mockImplementation(async (refreshToken) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (spent.has(refreshToken)) throw refusedGrant();
      spent.add(refreshToken);
      generation += 1;
      return {
        access_token: `access-${generation}`,
        refresh_token: `refresh-${generation}`,
        expires_at: 2_000_000_000,
      };
    });
    const deauthorization = activityEvent({
      object_type: "athlete",
      aspect_type: "update",
      updates: { authorized: "false" },
    });

    await Promise.all([service.handleEvent(deauthorization), service.handleEvent(deauthorization)]);

    expect(await harness.users.findById(harness.user.id)).toBeDefined();
    expect(harness.strava.refreshAccessToken.mock.calls.map(([token]) => token)).toEqual(["refresh", "refresh-1"]);
  });

  it("keeps the user when a forged deauthorization is contradicted by Strava", async () => {
    await service.handleEvent(
      activityEvent({ object_type: "athlete", aspect_type: "update", updates: { authorized: "false" } }),
    );

    expect(await harness.users.findById(harness.user.id)).toBeDefined();
  });
});
