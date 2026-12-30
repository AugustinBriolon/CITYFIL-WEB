import { vi } from "vitest";

import { StravaApiError, type StravaClient } from "@/server/strava/strava-client";

/** What Strava answers to the refresh token of an athlete who revoked the application. */
export function refusedGrant() {
  return new StravaApiError(400, "Bad Request", [
    { resource: "RefreshToken", field: "refresh_token", code: "invalid" },
  ]);
}

export function createFakeStravaClient() {
  return {
    listActivities: vi.fn<StravaClient["listActivities"]>().mockResolvedValue([]),
    getActivity: vi.fn<StravaClient["getActivity"]>().mockRejectedValue(new StravaApiError(404, "Not Found")),
    uploadActivity: vi.fn<StravaClient["uploadActivity"]>().mockResolvedValue({
      id: 500,
      error: null,
      status: "Your activity is still being processed.",
      activity_id: null,
    }),
    getUpload: vi.fn<StravaClient["getUpload"]>().mockResolvedValue({
      id: 500,
      error: null,
      status: "Your activity is still being processed.",
      activity_id: null,
    }),
    exchangeAuthorizationCode: vi.fn<StravaClient["exchangeAuthorizationCode"]>().mockResolvedValue({
      access_token: "exchanged-access",
      refresh_token: "exchanged-refresh",
      expires_at: 2_000_000_000,
      athlete: { id: 42, firstname: "Ada", lastname: "Lovelace" },
    }),
    refreshAccessToken: vi.fn<StravaClient["refreshAccessToken"]>().mockResolvedValue({
      access_token: "refreshed-access",
      refresh_token: "refreshed-refresh",
      expires_at: 2_000_000_000,
    }),
    deauthorize: vi.fn<StravaClient["deauthorize"]>().mockResolvedValue(undefined),
  } satisfies StravaClient;
}
