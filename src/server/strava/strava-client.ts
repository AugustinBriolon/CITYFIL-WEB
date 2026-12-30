import { z } from "zod";

import {
  parseStravaJson,
  stravaActivitySchema,
  stravaAuthorizationTokenResponseSchema,
  stravaTokenResponseSchema,
  stravaUploadSchema,
  type StravaActivity,
  type StravaId,
  type StravaAuthorizationTokenResponse,
  type StravaTokenResponse,
  type StravaUpload,
} from "./strava-types";

const API_BASE_URL = "https://www.strava.com/api/v3";
const TOKEN_URL = "https://www.strava.com/oauth/token";
const DEAUTHORIZE_URL = "https://www.strava.com/oauth/deauthorize";

export const STRAVA_MAX_PAGE_SIZE = 200;

export type StravaErrorDetail = { resource: string; field: string; code: string };

const stravaErrorBodySchema = z.object({
  errors: z.array(z.object({ resource: z.string(), field: z.string(), code: z.string() })),
});

export class StravaApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: StravaErrorDetail[] = [],
  ) {
    super(message);
    this.name = "StravaApiError";
  }

  /** The athlete consented without sharing activities: only a new consent with activity access fixes it. */
  get isActivityAccessMissing() {
    return this.details.some((detail) => detail.field.startsWith("activity:read") && detail.code === "missing");
  }

  get isRateLimited() {
    return this.status === 429;
  }

  /** Strava deactivated the API application itself: no athlete action can fix it. */
  get isApplicationInactive() {
    return this.details.some((detail) => detail.resource === "Application" && detail.code === "Inactive");
  }

  /**
   * Strava refuses this athlete's own grant: they left. An error naming the application (deactivated, wrong secret)
   * hits every athlete at once and says nothing about any of them.
   */
  get isAthleteGrantInvalid() {
    return (
      (this.status === 400 || this.status === 401) &&
      this.details.some((detail) => detail.code === "invalid") &&
      !this.details.some((detail) => detail.resource === "Application")
    );
  }

  /** Strava refuses the application, for every athlete: deactivated or a wrong secret, not the rate limit. */
  get isApplicationRefused() {
    return !this.isRateLimited && this.details.some((detail) => detail.resource === "Application");
  }

  get isMissingPermission() {
    return (this.status === 401 || this.status === 403) && !this.isApplicationInactive;
  }

  get isNotFound() {
    return this.status === 404;
  }
}

export type ListActivitiesOptions = {
  afterEpochSeconds?: number;
  page: number;
  perPage: number;
};

export type UploadActivityInput = {
  gpx: string;
  name: string;
  description?: string;
  /** Stable per recorded run so a retried upload is reported as a duplicate, not a second activity. */
  externalId: string;
};

export type StravaClient = {
  listActivities: (accessToken: string, options: ListActivitiesOptions) => Promise<StravaActivity[]>;
  getActivity: (accessToken: string, activityId: StravaId) => Promise<StravaActivity>;
  /** Requires the `activity:write` scope. */
  uploadActivity: (accessToken: string, input: UploadActivityInput) => Promise<StravaUpload>;
  getUpload: (accessToken: string, uploadId: number) => Promise<StravaUpload>;
  /** Exchanges a mobile/web authorization code for tokens (+ embedded athlete). */
  exchangeAuthorizationCode: (code: string) => Promise<StravaAuthorizationTokenResponse>;
  refreshAccessToken: (refreshToken: string) => Promise<StravaTokenResponse>;
  /** Revokes the application's access for the athlete owning the token. */
  deauthorize: (accessToken: string) => Promise<void>;
};

type StravaClientConfig = {
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
};

export function createStravaClient({
  clientId,
  clientSecret,
  fetch: fetchImpl = fetch,
}: StravaClientConfig): StravaClient {
  async function request<T>(url: string, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
    const response = await fetchImpl(url, init);
    if (!response.ok) {
      const errorBody = stravaErrorBodySchema.safeParse(await response.json().catch(() => null));
      const details = errorBody.success ? errorBody.data.errors : [];
      throw new StravaApiError(response.status, `Strava request failed: ${response.status} ${url}`, details);
    }
    // Not response.json(): 64-bit ids must not be rounded to the nearest double.
    return schema.parse(parseStravaJson(await response.text()));
  }

  const authorized = (accessToken: string): RequestInit => ({
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  return {
    listActivities(accessToken, { afterEpochSeconds, page, perPage }) {
      const query = new URLSearchParams({ page: String(page), per_page: String(perPage) });
      if (afterEpochSeconds !== undefined) query.set("after", String(afterEpochSeconds));
      return request(
        `${API_BASE_URL}/athlete/activities?${query}`,
        authorized(accessToken),
        z.array(stravaActivitySchema),
      );
    },

    getActivity(accessToken, activityId) {
      return request(`${API_BASE_URL}/activities/${activityId}`, authorized(accessToken), stravaActivitySchema);
    },

    uploadActivity(accessToken, { gpx, name, description, externalId }) {
      const body = new FormData();
      body.set("file", new Blob([gpx], { type: "application/gpx+xml" }), `${externalId}.gpx`);
      body.set("data_type", "gpx");
      body.set("sport_type", "Run");
      body.set("name", name);
      if (description) body.set("description", description);
      body.set("external_id", externalId);
      return request(
        `${API_BASE_URL}/uploads`,
        { method: "POST", body, ...authorized(accessToken) },
        stravaUploadSchema,
      );
    },

    getUpload(accessToken, uploadId) {
      return request(`${API_BASE_URL}/uploads/${uploadId}`, authorized(accessToken), stravaUploadSchema);
    },

    exchangeAuthorizationCode(code) {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
      });
      return request(TOKEN_URL, { method: "POST", body }, stravaAuthorizationTokenResponseSchema);
    },

    refreshAccessToken(refreshToken) {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      });
      return request(TOKEN_URL, { method: "POST", body }, stravaTokenResponseSchema);
    },

    async deauthorize(accessToken) {
      await request(
        DEAUTHORIZE_URL,
        { method: "POST", body: new URLSearchParams({ access_token: accessToken }) },
        z.unknown(),
      );
    },
  };
}
