import { describe, expect, it } from "vitest";

import { StravaApiError } from "@/server/strava/strava-client";

import { toStravaSignInFailure } from "./strava-sign-in-failure";

describe("toStravaSignInFailure", () => {
  it("says Strava is full when it refuses one more athlete", () => {
    expect(toStravaSignInFailure(new StravaApiError(403, "Forbidden"))).toBe("strava_full");
  });

  it.each([
    ["a bad code", new StravaApiError(400, "Bad Request")],
    [
      "a deactivated application",
      new StravaApiError(403, "Forbidden", [{ resource: "Application", field: "Status", code: "Inactive" }]),
    ],
    ["an error that is not Strava's", new Error("database down")],
  ])("keeps the plain failure for %s", (_, error) => {
    expect(toStravaSignInFailure(error)).toBe("exchange_failed");
  });
});
