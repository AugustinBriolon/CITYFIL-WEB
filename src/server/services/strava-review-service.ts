import type { ActivityRepository } from "@/server/repositories/activity-repository";
import { isMappableRun, toActivityRecord } from "@/server/strava/run-activity";
import { STRAVA_MAX_PAGE_SIZE, type StravaClient } from "@/server/strava/strava-client";
import type { StravaId } from "@/server/strava/strava-types";
import type { StravaAccount } from "@/server/db/schema";

import type { StravaTokenService } from "./strava-token-service";

/** What Cityfil holds of a run from Strava, and what Strava says of it. */
type RunFigures = {
  stravaActivityId: StravaId;
  summaryPolyline: string;
  distanceMeters: number;
  movingTimeSeconds: number;
};

export type StravaReview = {
  /** Strava still gives the run, unchanged: nothing to write. */
  confirmed: StravaId[];
  /** Strava gives it with another trace or other figures: an edit whose webhook never came. */
  edited: StravaId[];
  /** Strava no longer gives it: deleted there, hidden from Cityfil, or no longer a run. */
  missing: StravaId[];
  requests: number;
};

const isUnchanged = (one: RunFigures, other: RunFigures) =>
  one.summaryPolyline === other.summaryPolyline &&
  one.distanceMeters === other.distanceMeters &&
  one.movingTimeSeconds === other.movingTimeSeconds;

export function compareWithStrava(
  stored: readonly RunFigures[],
  listed: readonly RunFigures[],
): Omit<StravaReview, "requests"> {
  const byId = new Map(listed.map((run) => [run.stravaActivityId, run]));
  const review = { confirmed: [] as StravaId[], edited: [] as StravaId[], missing: [] as StravaId[] };
  for (const run of stored) {
    const current = byId.get(run.stravaActivityId);
    const verdict = !current ? "missing" : isUnchanged(run, current) ? "confirmed" : "edited";
    review[verdict].push(run.stravaActivityId);
  }
  return review;
}

type Dependencies = {
  activities: Pick<ActivityRepository, "listByUser">;
  strava: Pick<StravaClient, "listActivities">;
  tokens: Pick<StravaTokenService, "getValidAccessToken">;
};

export type StravaReviewService = {
  /**
   * Reads a runner's whole Strava history again, 200 activities a request, and says which of the runs Cityfil holds it
   * still confirms. Changes nothing. Throws when any page fails: a history read in part would call good runs missing.
   */
  review: (account: StravaAccount) => Promise<StravaReview>;
};

export function createStravaReviewService({ activities, strava, tokens }: Dependencies): StravaReviewService {
  return {
    async review(account) {
      // Before Strava is asked: a run that arrives meanwhile is not one it failed to confirm.
      const stored = (await activities.listByUser(account.userId)).filter((run) => run.source === "strava");
      const accessToken = await tokens.getValidAccessToken(account);
      const listed: RunFigures[] = [];
      for (let page = 1; ; page++) {
        const batch = await strava.listActivities(accessToken, { page, perPage: STRAVA_MAX_PAGE_SIZE });
        listed.push(...batch.filter(isMappableRun).map((activity) => toActivityRecord(activity, account.userId)));
        // An empty page ends the list: Strava may give a page short of a few activities in the middle of it.
        if (batch.length === 0) return { ...compareWithStrava(stored, listed), requests: page };
      }
    },
  };
}
