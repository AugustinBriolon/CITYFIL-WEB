import { describe, expect, it, vi } from "vitest";

import type { ApnsSender } from "@/server/push/apns";

import { createMonthNotifyService } from "./month-notify-service";

const FINAL = new Date("2027-01-08T12:05:00Z");

function setup(at: string, frozenAt = FINAL, anonymous: string[] = []) {
  const claimed = new Set<string>();
  const send = vi.fn<ApnsSender["send"]>().mockResolvedValue("sent");
  const result = (userId: string, meters: number) => ({ seasonId: "2026-12", userId, meters, frozenAt });
  const service = createMonthNotifyService({
    devices: {
      listRunnerIds: async () => ["ada", "bob", "hidden", "newcomer"],
      listForUser: async (userId) => [
        {
          token: userId,
          topic: "run.cityfil.app",
          environment: "production",
          locale: userId === "bob" ? "en-GB" : "fr",
        },
      ],
      forget: vi.fn(),
      claimAnnouncement: async (id) => !claimed.has(id) && Boolean(claimed.add(id)),
    },
    apns: { send },
    users: { listRankingAbsences: async () => ({ optedOut: new Set(["hidden"]), anonymous: new Set(anonymous) }) },
    runnerStats: {
      listSeasonResults: async () => [
        result("ada", 31_000),
        result("bob", 12_000),
        result("hidden", 90_000),
        result("without-phone", 20_000),
      ],
    },
    now: () => new Date(at),
  });
  const told = () => send.mock.calls.map(([device, alert]) => [device.token, alert.title]);
  return { service, send, told };
}

describe("announceMonth", () => {
  it("tells everyone in the rankings on the 1st, once, in their language", async () => {
    const { service, send, told } = setup("2027-01-01T12:05:00Z");

    expect(await service.announceMonth()).toBe(3);
    expect(await service.announceMonth()).toBe(0);
    expect(told()).toEqual([
      ["ada", "🏁 Nouveau mois, tout le monde à 0"],
      ["bob", "🏁 New month, everyone's at 0"],
      ["newcomer", "🏁 Nouveau mois, tout le monde à 0"],
    ]);
    expect(send.mock.calls[0]![1]).toMatchObject({
      body: "Janvier commence. Cours une rue et prends la tête.",
      link: "cityfil://runners",
    });
  });

  it("tells each ranked runner where they finished once the month is final, once", async () => {
    const { service, told } = setup("2027-01-08T12:06:00Z");

    expect(await service.announceMonth()).toBe(2);
    expect(await service.announceMonth()).toBe(0);
    expect(told()).toEqual([
      ["ada", "👑 Décembre : 1re place sur 3"],
      ["bob", "🏆 December: 3rd of 3"],
    ]);
  });

  it("tells an anonymous runner the place they would hold, and nobody else counts them", async () => {
    const { service, told } = setup("2027-01-08T12:06:00Z", FINAL, ["ada"]);

    await service.announceMonth();
    expect(told()).toEqual([
      ["ada", "👑 Décembre : 1re place sur 3"],
      ["bob", "🏆 December: 2nd of 2"],
    ]);
  });

  it.each([
    ["at night", "2027-01-01T00:05:00Z", FINAL],
    ["while the month still takes late runs", "2027-01-05T12:05:00Z", new Date("2027-01-05T12:05:00Z")],
  ])("says nothing %s", async (_when, at, frozenAt) => {
    const { service, send } = setup(at, frozenAt);

    expect(await service.announceMonth()).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});
