import { describe, expect, it, vi } from "vitest";

import type { CityCoverage } from "@/lib/coverage/street-coverage";
import type { ApnsSender } from "@/server/push/apns";
import { formatPushDistance, formatPushShare } from "@/server/push/push-format";
import type { PushDevice } from "@/server/repositories/push-device-repository";

import { createQuietRunnerService, isRemindHour, nearestFinish, REACHABLE_METERS } from "./quiet-runner-service";

function city(areaId: number, name: string, coveredMeters: number, totalMeters = 10_000): CityCoverage {
  return {
    areaId,
    name,
    status: "ready",
    coveredMeters,
    strictCoveredMeters: coveredMeters,
    totalMeters,
    bounds: null,
  } as CityCoverage;
}

const phone: PushDevice = {
  token: "a".repeat(64),
  topic: "run.cityfil.app",
  environment: "production",
  locale: "fr-FR",
};
// 18:10 in Paris in December (UTC+1).
const evening = new Date("2026-12-17T17:10:00Z");

describe("nearestFinish", () => {
  it("picks the city with the fewest metres left, not the highest share", () => {
    const goal = nearestFinish([city(1, "Paris", 900_000, 1_000_000), city(2, "Saint-Mandé", 6_600, 8_800)]);
    expect(goal).toEqual({ areaId: 2, name: "Saint-Mandé", remainingMeters: 2_200, share: 0.75 });
  });

  it("leaves out finished cities, untouched ones and cities still importing", () => {
    expect(
      nearestFinish([
        city(1, "Done", 10_000),
        city(2, "Untouched", 0),
        { ...city(3, "Pending", 500), status: "pending" },
      ]),
    ).toBeNull();
  });

  it("leaves out a city no single run can finish, and one that counts as finished", () => {
    expect(nearestFinish([city(1, "Barely started", 500, 12_500)])).toBeNull();
    expect(nearestFinish([city(2, "Montreuil", 99_930, 100_000)])).toBeNull();
    expect(nearestFinish([city(3, "At the limit", 5_000, 5_000 + REACHABLE_METERS)])?.areaId).toBe(3);
  });
});

describe("isRemindHour", () => {
  it("is 18:00 to 18:59 in Paris, summer and winter", () => {
    expect(isRemindHour(evening)).toBe(true);
    expect(isRemindHour(new Date("2026-07-01T16:30:00Z"))).toBe(true);
    expect(isRemindHour(new Date("2026-12-17T16:30:00Z"))).toBe(false);
  });
});

describe("remindQuietRunners", () => {
  const zone = { areaId: 7, name: "Bas-Montreuil", cityName: "Montreuil", remainingMeters: 1_100, share: 0.72 };

  function setup(
    at: Date,
    { goal = null as typeof zone | null, cities = [city(2, "Saint-Mandé", 6_600, 8_800)] } = {},
  ) {
    const nearestConquest = vi.fn().mockResolvedValue(goal);
    const send = vi.fn<ApnsSender["send"]>().mockResolvedValue("sent");
    const markNudged = vi.fn().mockResolvedValue(undefined);
    const listQuietRunners = vi.fn().mockResolvedValue([{ userId: "u1", lastRunAt: new Date("2026-12-04T08:00:00Z") }]);
    const service = createQuietRunnerService({
      users: { listQuietRunners, markNudged },
      coverage: { listCityCoverage: vi.fn().mockResolvedValue(cities) },
      zones: { nearestConquest },
      devices: { listForUser: vi.fn().mockResolvedValue([phone]), forget: vi.fn() },
      apns: { send },
      now: () => at,
    });
    return { service, send, markNudged, listQuietRunners, nearestConquest };
  }

  it("reminds a runner quiet for four days of the city closest to finished, and marks them", async () => {
    const { service, send, markNudged, listQuietRunners } = setup(evening);

    expect(await service.remindQuietRunners()).toBe(1);
    expect(listQuietRunners).toHaveBeenCalledWith(
      {
        quietSince: new Date("2026-12-13T17:10:00Z"),
        remindedBefore: new Date("2026-12-14T18:10:00Z"),
        givenUpBefore: new Date("2026-12-03T17:10:00Z"),
      },
      50,
    );
    expect(markNudged).toHaveBeenCalledWith("u1", evening);
    expect(send).toHaveBeenCalledWith(phone, {
      title: `🏁 Plus que ${formatPushDistance(2_200, "fr-FR")} pour finir Saint-Mandé`,
      body: `Tu en es à ${formatPushShare(0.75, "fr-FR")}, et ça fait 13 jours. On y retourne ?`,
      link: "cityfil://city/2",
    });
  });

  it("prefers a neighbourhood one run can conquer", async () => {
    const { service, send, nearestConquest } = setup(evening, { goal: zone });

    await service.remindQuietRunners();

    expect(nearestConquest).toHaveBeenCalledWith("u1", REACHABLE_METERS);
    expect(send).toHaveBeenCalledWith(phone, {
      title: `🏁 Plus que ${formatPushDistance(1_100, "fr-FR")} pour conquérir Bas-Montreuil`,
      body: `Quartier de Montreuil : tu en es à ${formatPushShare(0.72, "fr-FR")}, et ça fait 13 jours. On y retourne ?`,
      link: "cityfil://city/7",
    });
  });

  it("does not call a small city a neighbourhood of itself", async () => {
    const { service, send } = setup(evening, { goal: { ...zone, name: "Montreuil" } });
    await service.remindQuietRunners();
    expect(send.mock.calls[0]?.[1].body).toMatch(/^Tu en es à/);
  });

  it("promises nothing when no win is within a run", async () => {
    const { service, send } = setup(evening, { cities: [city(1, "Barely started", 500, 12_500)] });
    await service.remindQuietRunners();
    expect(send.mock.calls[0]?.[1]).toMatchObject({ title: "👟 Tes rues t'attendent", link: "cityfil://map" });
  });

  it("stays silent outside the evening hour", async () => {
    const { service, send, listQuietRunners } = setup(new Date("2026-12-17T09:00:00Z"));

    expect(await service.remindQuietRunners()).toBe(0);
    expect(listQuietRunners).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
