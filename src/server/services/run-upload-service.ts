import type { ActivityRepository } from "@/server/repositories/activity-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { cityConquests, stravaNote, type CityConquest, type StravaNoteLanguage } from "@/server/runs/city-conquests";
import { recordedRunExternalId } from "@/server/runs/recorded-run-id";
import { summarizeRecordedRun } from "@/server/runs/recorded-run-summary";
import { buildRunGpx, type RecordedRun } from "@/server/strava/gpx";
import { StravaApiError, type StravaClient } from "@/server/strava/strava-client";
import type { StravaId, StravaUpload } from "@/server/strava/strava-types";

import { storeAndAnnounceRun, type NewRunEffectsDependencies } from "./new-run-effects";
import type { StravaTokenService } from "./strava-token-service";

export type RunUploadState =
  | { status: "processing"; uploadId: number }
  | { status: "ready"; uploadId: number; activityId: StravaId; cities?: CityConquest[] }
  | { status: "failed"; uploadId: number; reason: string };

/** The athlete signed in before Cityfil asked for `activity:write`: they must reconnect Strava. */
export class StravaWritePermissionError extends Error {
  constructor() {
    super("Strava write permission missing");
    this.name = "StravaWritePermissionError";
  }
}

export class StravaAccountMissingError extends Error {
  constructor() {
    super("No Strava account linked");
    this.name = "StravaAccountMissingError";
  }
}

// Strava reports a re-sent file as "<file> duplicate of activity 123" (sometimes wrapped in a link).
const DUPLICATE_PATTERN = /duplicate of\D*(\d+)/i;

/** Maps Strava's upload object to what the app needs; a duplicate counts as the existing activity. */
export function toRunUploadState(upload: StravaUpload): RunUploadState {
  if (upload.activity_id != null) return { status: "ready", uploadId: upload.id, activityId: upload.activity_id };
  if (upload.error) {
    const duplicateOf = DUPLICATE_PATTERN.exec(upload.error)?.[1];
    if (duplicateOf) return { status: "ready", uploadId: upload.id, activityId: duplicateOf };
    return { status: "failed", uploadId: upload.id, reason: upload.error.replace(/<[^>]*>/g, "") };
  }
  return { status: "processing", uploadId: upload.id };
}

export type UploadRunInput = RecordedRun & {
  /** Generated on the device when the run starts; makes retries idempotent. */
  clientRunId: string;
  /** The runner lets Cityfil write what the run conquered on its Strava copy, in this language. */
  stravaNote?: { language: StravaNoteLanguage } | null;
};

export type RunUploadService = {
  uploadRun: (userId: string, run: UploadRunInput) => Promise<RunUploadState>;
  getUploadState: (userId: string, uploadId: number) => Promise<RunUploadState>;
};

type Dependencies = NewRunEffectsDependencies & {
  activities: Pick<ActivityRepository, "insertRecorded">;
  accounts: Pick<StravaAccountRepository, "findByUserId">;
  strava: Pick<StravaClient, "uploadActivity" | "getUpload">;
  tokens: Pick<StravaTokenService, "getValidAccessToken">;
  /** Imports a Strava upload's activity right away instead of waiting for the webhook (polling by older apps). */
  importActivity: (athleteId: StravaId, activityId: StravaId) => Promise<unknown>;
};

export function createRunUploadService({
  activities,
  accounts,
  strava,
  tokens,
  importActivity,
  ...effects
}: Dependencies): RunUploadService {
  async function withAccount<T>(userId: string, action: (athleteId: StravaId, accessToken: string) => Promise<T>) {
    const account = await accounts.findByUserId(userId);
    if (!account) throw new StravaAccountMissingError();
    const accessToken = await tokens.getValidAccessToken(account);
    try {
      return await action(account.athleteId, accessToken);
    } catch (error) {
      if (error instanceof StravaApiError && error.isMissingPermission) throw new StravaWritePermissionError();
      throw error;
    }
  }

  async function settle(athleteId: StravaId, upload: StravaUpload): Promise<RunUploadState> {
    const state = toRunUploadState(upload);
    if (state.status === "ready") await importActivity(athleteId, state.activityId);
    return state;
  }

  /**
   * Best effort: the runner keeps a copy in Strava when one is linked with write access. Its import comes back as a
   * duplicate the activity repository skips. Answers the Strava upload id, or 0 when no copy was sent.
   */
  async function copyToStrava(
    userId: string,
    run: RecordedRun,
    copy: { title: string; description?: string },
    externalId: string,
  ): Promise<number> {
    if (!(await accounts.findByUserId(userId))) return 0;
    return withAccount(userId, async (_athleteId, accessToken) => {
      const upload = await strava.uploadActivity(accessToken, {
        gpx: buildRunGpx(run),
        name: copy.title,
        description: copy.description,
        externalId,
      });
      return upload.id;
    }).catch((error: unknown) => {
      if (!(error instanceof StravaWritePermissionError)) console.error("Strava copy of a recorded run failed", error);
      return 0;
    });
  }

  return {
    async uploadRun(userId, { clientRunId, name, segments, stravaNote: note }) {
      const externalId = recordedRunExternalId(clientRunId);
      const summary = summarizeRecordedRun(segments);
      let activityId: StravaId = "";
      const change = await storeAndAnnounceRun(effects, userId, async () => {
        activityId = await activities.insertRecorded({
          userId,
          name,
          sportType: "Run",
          startDate: summary.startDate,
          distanceMeters: summary.distanceMeters,
          movingTimeSeconds: summary.movingTimeSeconds,
          elevationGainMeters: summary.elevationGainMeters,
          summaryPolyline: summary.polyline,
          // The whole trace is already here: nothing to fetch from Strava later (ADR 0052).
          fullPolyline: summary.polyline,
          manual: false,
          externalId,
          deviceName: "Cityfil",
        });
      });
      const cities = change ? cityConquests(change.before, change.after) : [];
      const copy = note ? stravaNote(name, cities, note.language) : { title: name };
      const uploadId = await copyToStrava(userId, { name, segments }, copy, externalId);
      return { status: "ready", uploadId, activityId, cities };
    },

    getUploadState(userId, uploadId) {
      return withAccount(userId, async (athleteId, accessToken) =>
        settle(athleteId, await strava.getUpload(accessToken, uploadId)),
      );
    },
  };
}
