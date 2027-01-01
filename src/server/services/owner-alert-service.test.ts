import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceHarness, HARNESS_NOW } from "@tests/fakes/service-harness";

import type { ApnsAlert } from "@/server/push/apns";
import type { PushDevice } from "@/server/repositories/push-device-repository";
import type { StravaHealth } from "@/server/repositories/strava-health-repository";
import { StravaApiError } from "@/server/strava/strava-client";

import { createOwnerAlertService } from "./owner-alert-service";

const hoursBefore = (hours: number) => new Date(HARNESS_NOW.getTime() - hours * 3_600_000);
const phone: PushDevice = { token: "t", topic: "run.cityfil.app", environment: "production", locale: "fr-FR" };

describe("createOwnerAlertService", () => {
  let harness: Awaited<ReturnType<typeof createServiceHarness>>;
  let health: StravaHealth;
  let at: Date;
  let claimed: Set<string>;
  const send = vi.fn(async (device: PushDevice, alert: ApnsAlert) => {
    void [device, alert];
    return "sent" as const;
  });

  const build = (ownerId: string | undefined = "owner") =>
    createOwnerAlertService({
      ...harness,
      ownerId,
      health: { read: async () => health },
      devices: {
        listForUser: async (userId) => (userId === "owner" ? [phone] : []),
        forget: async () => {},
        claimAnnouncement: async (id) => !claimed.has(id) && Boolean(claimed.add(id)),
      },
      apns: { send },
      now: () => at,
    });

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    send.mockClear();
    harness = await createServiceHarness();
    at = HARNESS_NOW;
    claimed = new Set();
    health = {
      lastPromptRunAt: hoursBefore(39),
      firstLinkedAt: hoursBefore(900),
      stuckImports: 0,
      latestRunnerId: harness.user.id,
    };
  });

  it("says nothing on an ordinary day, the longest quiet spell seen included", async () => {
    expect(await build().checkAndAlert()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("tells the owner about a first import that never ended", async () => {
    health.stuckImports = 2;
    expect(await build().checkAndAlert()).toEqual(["stuck-import"]);
    expect(send.mock.calls[0]?.[1]).toMatchObject({ title: "🛠️ Import bloqué", link: "cityfil://map" });
  });

  it("tells the owner when no run has come from Strava for days", async () => {
    health.lastPromptRunAt = hoursBefore(75);
    expect(await build().checkAndAlert()).toEqual(["silent-sync"]);
    expect(send.mock.calls[0]?.[1].body).toContain("3 jours");
  });

  it("counts from the first runner when sync never worked, as in November", async () => {
    health = { ...health, lastPromptRunAt: null, firstLinkedAt: hoursBefore(73) };
    expect(await build().checkAndAlert()).toEqual(["silent-sync"]);
    health = { ...health, firstLinkedAt: hoursBefore(71) };
    claimed.clear();
    expect(await build().checkAndAlert()).toEqual([]);
  });

  it("names Strava's refusal of the application rather than the silence it causes", async () => {
    health.lastPromptRunAt = hoursBefore(100);
    harness.strava.listActivities.mockRejectedValue(
      new StravaApiError(403, "Forbidden", [{ resource: "Application", field: "Status", code: "Inactive" }]),
    );
    expect(await build().checkAndAlert()).toEqual(["strava-refused"]);
  });

  it.each([
    ["a passing outage", new StravaApiError(503, "Unavailable")],
    [
      "the rate limit",
      new StravaApiError(429, "Rate Limit Exceeded", [
        { resource: "Application", field: "overall rate limit", code: "exceeded" },
      ]),
    ],
    [
      "one runner who left",
      new StravaApiError(401, "Authorization Error", [{ resource: "Athlete", field: "access_token", code: "invalid" }]),
    ],
  ])("does not take %s for a refusal of the application", async (_, error) => {
    harness.strava.listActivities.mockRejectedValue(error);
    expect(await build().checkAndAlert()).toEqual([]);
  });

  it("repeats once a day while it lasts, not at every tick", async () => {
    health.stuckImports = 1;
    expect(await build().checkAndAlert()).toEqual(["stuck-import"]);
    expect(await build().checkAndAlert()).toEqual([]);
    at = new Date(HARNESS_NOW.getTime() + 24 * 3_600_000);
    expect(await build().checkAndAlert()).toEqual(["stuck-import"]);
  });

  it("waits for the morning", async () => {
    health.stuckImports = 1;
    at = new Date("2026-09-16T02:00:00Z");
    expect(await build().checkAndAlert()).toEqual([]);
    expect(claimed.size).toBe(0);
  });

  it("announces a new runner once, even at night", async () => {
    at = new Date("2026-09-16T02:00:00Z");
    await build().announceNewRunner("ada", "apple");
    await build().announceNewRunner("ada", "apple");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      title: "🎉 Nouveau coureur",
      body: expect.stringContaining("Apple"),
    });
  });

  it("lets a sign-up through when the announcement fails", async () => {
    vi.spyOn(claimed, "has").mockImplementation(() => {
      throw new Error("database down");
    });
    await expect(build().announceNewRunner("ada", "strava")).resolves.toBeUndefined();
  });

  it("checks nothing without an owner", async () => {
    health.stuckImports = 1;
    const service = createOwnerAlertService({
      ...harness,
      ownerId: undefined,
      health: { read: vi.fn().mockRejectedValue(new Error("must not be read")) },
      devices: { listForUser: vi.fn(), forget: vi.fn(), claimAnnouncement: vi.fn() },
      apns: { send },
      now: () => at,
    });
    expect(await service.checkAndAlert()).toEqual([]);
    expect(harness.strava.listActivities).not.toHaveBeenCalled();
  });
});
