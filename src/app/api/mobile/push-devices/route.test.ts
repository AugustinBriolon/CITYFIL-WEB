import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

const pushDevices = { register: vi.fn() };
const requireMobileUser = vi.fn();

vi.mock("@/server/services", () => ({ getServices: () => ({ pushDevices }) }));
vi.mock("@/server/mobile/request-auth", () => ({
  requireMobileUser: (request: Request) => requireMobileUser(request),
  isNextResponse: (value: unknown) => value instanceof NextResponse,
}));

const device = { token: "a".repeat(64), topic: "run.cityfil.app", environment: "production" };

function register(body: unknown) {
  return POST(
    new Request("https://cityfil.test/api/mobile/push-devices", { method: "POST", body: JSON.stringify(body) }),
  );
}

describe("mobile push device registration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireMobileUser.mockResolvedValue({ id: "ada" });
  });

  it("stores the device with its language", async () => {
    expect((await register({ ...device, locale: "fr_FR" })).status).toBe(204);
    expect(pushDevices.register).toHaveBeenCalledWith("ada", { ...device, locale: "fr-FR" });
  });

  it("refuses a language tag longer than any real one", async () => {
    expect((await register({ ...device, locale: `fr${"-abcdefgh".repeat(10)}` })).status).toBe(400);
    expect(pushDevices.register).not.toHaveBeenCalled();
  });
});
