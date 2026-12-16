/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { publicApiOrigin } from "./public-api-origin";

describe("publicApiOrigin", () => {
  it("prefers AUTH_URL when set", () => {
    const request = new Request("https://test.app.cityfil.run/api/mobile/auth/strava");
    expect(publicApiOrigin(request, { AUTH_URL: "https://app.cityfil.run" })).toBe("https://app.cityfil.run");
  });

  it("uses the host the client reached otherwise", () => {
    const request = new Request("https://test.app.cityfil.run/api/mobile/auth/strava");
    expect(publicApiOrigin(request, {})).toBe("https://test.app.cityfil.run");
  });
});
