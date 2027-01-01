import { describe, expect, it, vi } from "vitest";

import type { CityCoverage } from "@/lib/coverage/street-coverage";
import type { ApnsSender } from "@/server/push/apns";
import type { User } from "@/server/db/schema";
import type { PushDevice } from "@/server/repositories/push-device-repository";

import { biggestGain, createRunNotifyService, findPasses, headlineBadge } from "./run-notify-service";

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

describe("biggestGain", () => {
  it("names the city the run added the most streets to, with its share after the run", () => {
    const before = [city(1, "Trappes", 1_000), city(2, "Élancourt", 500)];
    const after = [city(1, "Trappes", 1_400), city(2, "Élancourt", 1_700)];

    expect(biggestGain(before, after)).toEqual({ areaId: 2, name: "Élancourt", gainedMeters: 1_200, share: 0.17 });
  });

  it("counts a city new since the last sync from zero", () => {
    expect(biggestGain([], [city(3, "Bayonne", 300)])?.gainedMeters).toBe(300);
  });

  it("says nothing for a run that only grazed a street, or a city still importing", () => {
    expect(biggestGain([city(1, "Trappes", 1_000)], [city(1, "Trappes", 1_030)])).toBeNull();
    expect(biggestGain([], [{ ...city(4, "Paris", 900), status: "pending" }])).toBeNull();
  });
});

describe("findPasses", () => {
  it("finds the runners who were ahead before the run and are behind after it, with the place they drop to", () => {
    const rankings = [
      { areaId: 1, userId: "author", coveredMeters: 3_000 },
      { areaId: 1, userId: "thomas", coveredMeters: 2_500 },
      { areaId: 1, userId: "lea", coveredMeters: 4_000 },
      { areaId: 1, userId: "far-behind", coveredMeters: 500 },
    ];

    expect(findPasses("author", [city(1, "Trappes", 2_000)], [city(1, "Trappes", 3_000)], rankings)).toEqual([
      { areaId: 1, city: "Trappes", userId: "thomas", rank: 3 },
    ]);
  });

  it("passes nobody when the run conquered nothing", () => {
    const rankings = [{ areaId: 1, userId: "thomas", coveredMeters: 2_500 }];
    expect(findPasses("author", [city(1, "Trappes", 3_000)], [city(1, "Trappes", 3_000)], rankings)).toEqual([]);
  });
});

describe("headlineBadge", () => {
  it("leads with a finished city, whatever else came with it", () => {
    expect(
      headlineBadge([
        { id: "explorer:2500", cityName: null },
        { id: "conquest:7", cityName: "Trappes" },
      ]),
    ).toEqual({ family: "conquest", cityName: "Trappes" });
  });

  it("otherwise leads with the badge highest up its family's ladder", () => {
    expect(
      headlineBadge([
        { id: "explorer:10", cityName: null },
        { id: "season:2026-12:30", cityName: null },
      ]),
    ).toEqual({ family: "season", figure: 30 });
  });

  it("ignores ids it does not know", () => {
    expect(headlineBadge([{ id: "mystery:1", cityName: null }])).toBeNull();
  });
});

function harness({
  visibility = "public",
  rivalIds = [] as string[],
  hidden = [] as string[],
  importing = false,
} = {}) {
  const send = vi.fn<ApnsSender["send"]>(async () => "sent");
  const devicesByUser: Record<string, PushDevice[]> = {
    author: [phone],
    thomas: [{ ...phone, token: "b".repeat(64) }],
  };
  const service = createRunNotifyService({
    devices: { listForUser: vi.fn(async (userId: string) => devicesByUser[userId] ?? []), forget: vi.fn() },
    apns: { send },
    coverage: {
      listCityRankings: vi.fn(async () => [
        { areaId: 1, userId: "author", coveredMeters: 1_434 },
        { areaId: 1, userId: "thomas", coveredMeters: 1_000 },
      ]),
    },
    conquests: { listRivalIds: vi.fn(async () => rivalIds) },
    users: {
      findById: vi.fn(
        async () =>
          ({
            id: "author",
            displayName: "Ada",
            profileVisibility: visibility,
            analysisNotifyPending: importing,
          }) as User,
      ),
      listRankingAbsences: vi.fn(async () => ({
        optedOut: new Set(hidden),
        anonymous: new Set(visibility === "private" ? ["author"] : []),
      })),
    },
  });
  return { service, send };
}

describe("createRunNotifyService", () => {
  it("tells the author what the run conquered and opens the city on tap", async () => {
    const { service, send } = harness();

    await service.announceRun("author", [city(1, "Trappes", 200)], [city(1, "Trappes", 1_434)]);

    const [device, alert] = send.mock.calls[0]!;
    expect(device).toBe(phone);
    expect(alert.title.replace(/[\u00a0\u202f]/g, " ")).toBe("🔥 +1,2 km conquis à Trappes");
    expect(alert.link).toBe("cityfil://city/1");
  });

  it("tells a passed runner who passed them, and opens that city's ranking", async () => {
    const { service, send } = harness();

    await service.announceRun("author", [city(1, "Trappes", 200)], [city(1, "Trappes", 1_434)]);

    const [, alert] = send.mock.calls[1]!;
    expect(alert).toEqual({
      title: "😱 Ada t'a doublé à Trappes",
      body: "Tu tombes à la 2e place. Tu vas laisser passer ça ? 👊",
      link: "cityfil://ranking/1",
    });
  });

  it("tells nobody but a rival they were passed by an anonymous runner", async () => {
    const stranger = harness({ visibility: "private" });
    await stranger.service.announceRun("author", [city(1, "Trappes", 200)], [city(1, "Trappes", 1_434)]);
    expect(stranger.send).toHaveBeenCalledTimes(1);

    const rival = harness({ visibility: "private", rivalIds: ["author"] });
    await rival.service.announceRun("author", [city(1, "Trappes", 200)], [city(1, "Trappes", 1_434)]);
    expect(rival.send.mock.calls[1]![1].title).toBe("😱 Ada t'a doublé à Trappes");
  });

  it("tells an opted-out author about their run but passes nobody", async () => {
    const { service, send } = harness({ hidden: ["author"] });

    const { passes } = await service.announceRun("author", [city(1, "Trappes", 200)], [city(1, "Trappes", 1_434)]);

    expect(passes).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1].link).toBe("cityfil://city/1");
  });

  it("never tells an opted-out runner they were passed", async () => {
    const { service, send } = harness({ hidden: ["thomas"] });

    const { passes } = await service.announceRun("author", [city(1, "Trappes", 200)], [city(1, "Trappes", 1_434)]);

    expect(passes).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the run conquered nothing", async () => {
    const { service, send } = harness();

    await service.announceRun("author", [city(1, "Trappes", 200)], [city(1, "Trappes", 200)]);

    expect(send).not.toHaveBeenCalled();
  });

  it("announces a batch of new badges in one push, led by the best, opening the profile", async () => {
    const { service, send } = harness();

    await service.announceBadges("author", [
      { id: "explorer:10", cityName: null },
      { id: "conquest:1", cityName: "Trappes" },
      { id: "communes:5", cityName: null },
    ]);

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]).toEqual({
      title: "🏆 Trappes conquise à 100 %",
      body: "Chaque rue est à toi. Ta médaille t'attend. +2 autres badges débloqués.",
      link: "cityfil://profile",
    });
  });

  it("stays silent about badges during a first history import", async () => {
    const { service, send } = harness({ importing: true });

    await service.announceBadges("author", [{ id: "explorer:10", cityName: null }]);

    expect(send).not.toHaveBeenCalled();
  });
});
