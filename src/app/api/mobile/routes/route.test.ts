/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/mobile/request-auth", () => ({
  requireMobileUser: async () => ({ id: "user-1" }),
  isNextResponse: () => false,
}));
vi.mock("@/server/services", () => ({ getServices: () => ({ savedRoutes: { create: vi.fn() } }) }));

import { POST } from "./route";

describe("POST /api/mobile/routes", () => {
  beforeEach(() => void vi.restoreAllMocks());

  it("refuses a route it cannot keep and logs which rules it broke, not what it held", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = {
      areaId: 1,
      cityName: "Secret city",
      name: "x",
      pathMeters: 0,
      targetMeters: 0,
      shareGain: 0,
      loop: true,
    };

    const response = await POST(
      new Request("https://app.cityfil.run/api/mobile/routes", { method: "POST", body: JSON.stringify(body) }),
    );

    expect(response.status).toBe(400);
    const logged = String(warn.mock.calls[0]![1]);
    expect(logged).toContain('"path":"pathMeters"');
    expect(logged).toContain('"path":"plan"');
    expect(logged).not.toContain("Secret city");
  });
});
