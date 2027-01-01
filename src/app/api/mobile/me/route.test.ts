import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH } from "./route";

const users = { updatePushToken: vi.fn(), findById: vi.fn(), updateRankingPreferences: vi.fn() };
const runnerStats = { wearBadge: vi.fn() };
const conquest = { setVisibility: vi.fn() };
const requireMobileUser = vi.fn();

vi.mock("@/server/services", () => ({ getServices: () => ({ users, runnerStats, conquest }) }));
vi.mock("@/server/mobile/request-auth", () => ({
  requireMobileUser: (request: Request) => requireMobileUser(request),
  isNextResponse: (value: unknown) => value instanceof NextResponse,
}));

function patch(body: unknown) {
  return PATCH(new Request("https://cityfil.test/api/mobile/me", { method: "PATCH", body: JSON.stringify(body) }));
}

describe("mobile profile update", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireMobileUser.mockResolvedValue({ id: "ada", profileVisibility: "public" });
    users.findById.mockResolvedValue({ expoPushToken: "ExponentPushToken[abc123]" });
  });

  it("stores an Expo push token", async () => {
    const response = await patch({ expoPushToken: "ExponentPushToken[abc123]" });

    expect(response.status).toBe(200);
    expect(users.updatePushToken).toHaveBeenCalledWith("ada", "ExponentPushToken[abc123]");
  });

  it("puts a badge on, and takes it off with null", async () => {
    runnerStats.wearBadge.mockResolvedValue(true);

    expect((await patch({ wornBadgeId: "explorer:250" })).status).toBe(200);
    expect((await patch({ wornBadgeId: null })).status).toBe(200);
    expect(runnerStats.wearBadge.mock.calls).toEqual([
      ["ada", "explorer:250"],
      ["ada", null],
    ]);
  });

  it("refuses a badge the runner does not hold, and saves nothing else sent with it", async () => {
    runnerStats.wearBadge.mockResolvedValue(false);

    const response = await patch({ wornBadgeId: "explorer:2500", appearInRankings: false });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "badge_not_held" });
    expect(users.updateRankingPreferences).not.toHaveBeenCalled();
  });

  it("records an agreement only when the app asked for it", async () => {
    await patch({ profileVisibility: "public", sharesResults: true });
    await patch({ profileVisibility: "public" });

    expect(conquest.setVisibility.mock.calls).toEqual([
      ["ada", "public", true],
      ["ada", "public", undefined],
    ]);
  });

  it("refuses a push token longer than any real one", async () => {
    expect((await patch({ expoPushToken: "x".repeat(201) })).status).toBe(400);
    expect(users.updatePushToken).not.toHaveBeenCalled();
  });
});
