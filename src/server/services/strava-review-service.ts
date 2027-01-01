import type { ActivityRepository } from "@/server/repositories/activity-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { isMappableRun, toActivityRecord } from "@/server/strava/run-activity";
import { STRAVA_MAX_PAGE_SIZE, StravaApiError, type StravaClient } from "@/server/strava/strava-client";
import type { StravaId } from "@/server/strava/strava-types";
import type { StravaAccount } from "@/server/db/schema";

import type { StravaTokenService } from "./strava-token-service";
import type { StravaWebhookService } from "./strava-webhook-service";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Strava lets its data be kept seven days: a day early, since a resting pipeline can skip hours of ticks. */
export const REVIEW_AFTER_DAYS = 6;
/** About three requests a runner: a tick has fifty calls for everything it does. */
export const REVIEWS_PER_TICK = 2;
/** Edited runs read again per runner, two to four calls each. Past it the rest waits for the next review. */
export const EDITS_PER_REVIEW = 5;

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
  accounts: Pick<StravaAccountRepository, "listReviewDue" | "markReviewed">;
  activities: Pick<ActivityRepository, "listByUser">;
  strava: Pick<StravaClient, "listActivities">;
  tokens: Pick<StravaTokenService, "getValidAccessToken">;
  webhook: Pick<StravaWebhookService, "reconcileActivity">;
  now: () => Date;
};

export type StravaReviewService = {
  /**
   * Reads a runner's whole Strava history again, 200 activities a request, and says which of the runs Cityfil holds it
   * still confirms. Changes nothing. Throws when any page fails: a history read in part would call good runs missing.
   */
  review: (account: StravaAccount) => Promise<StravaReview>;
  /**
   * Reviews the runners not read for {@link REVIEW_AFTER_DAYS} days, a few at a time. Reads edited runs again, as their
   * webhook would have; deletes nothing, and keeps the count of runs Strava no longer gives. Returns how many runners
   * were reviewed.
   */
  reviewDue: (limit: number, shouldStop: () => boolean) => Promise<number>;
};

export function createStravaReviewService({
  accounts,
  activities,
  strava,
  tokens,
  webhook,
  now,
}: Dependencies): StravaReviewService {
  const service: StravaReviewService = {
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

    async reviewDue(limit, shouldStop) {
      let reviewed = 0;
      for (const account of await accounts.listReviewDue(new Date(now().getTime() - REVIEW_AFTER_DAYS * DAY_MS))) {
        if (reviewed >= limit || shouldStop()) break;
        try {
          const { edited, missing } = await service.review(account);
          for (const runId of edited.slice(0, EDITS_PER_REVIEW)) {
            await webhook.reconcileActivity(account.athleteId, runId);
          }
          await accounts.markReviewed(account.athleteId, now(), missing.length);
          reviewed += 1;
        } catch (error) {
          // One runner's refused grant must not hold up the others; a used-up quota stops them all.
          console.error("Strava review failed", error);
          if (error instanceof StravaApiError && error.isRateLimited) break;
        }
      }
      return reviewed;
    },
  };
  return service;
}
