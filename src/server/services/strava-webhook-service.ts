import type { ActivityRepository } from "@/server/repositories/activity-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { UserRepository } from "@/server/repositories/user-repository";
import { StravaApiError, type StravaClient } from "@/server/strava/strava-client";
import { isMappableRun, toActivityRecord } from "@/server/strava/run-activity";
import type { StravaId, StravaWebhookEvent } from "@/server/strava/strava-types";

import type { ConquestService } from "./conquest-service";
import type { RunNotifyService } from "./run-notify-service";
import type { StravaTokenService } from "./strava-token-service";

export type StravaWebhookService = {
  handleEvent: (event: StravaWebhookEvent) => Promise<void>;
  /** Re-reads one activity from Strava and imports, updates or removes it. */
  reconcileActivity: (athleteId: StravaId, activityId: StravaId) => Promise<void>;
};

type Dependencies = {
  users: UserRepository;
  accounts: StravaAccountRepository;
  activities: ActivityRepository;
  strava: StravaClient;
  tokens: StravaTokenService;
  coverage: Pick<CoverageRepository, "matchPendingActivities" | "listCityCoverage" | "refreshCityCoverage">;
  /** Absent: runs are imported without telling the runner what they conquered. */
  runNotify?: Pick<RunNotifyService, "announceRun" | "announceBadges">;
  /**
   * Absent: badges wait for the next pipeline run. A run from a watch only arrives here, so without it a badge it
   * earned would stay unannounced until the runner next syncs by hand.
   */
  conquest?: Pick<ConquestService, "refreshForUser">;
};

/**
 * Whether an event names our push subscription. The id is the only part of an unsigned payload a stranger does
 * not know; without one configured, every event is taken.
 */
export function isFromSubscription(event: Pick<StravaWebhookEvent, "subscription_id">, subscriptionId?: number) {
  return subscriptionId === undefined || event.subscription_id === subscriptionId;
}

/**
 * Strava webhook payloads are not signed, so they are treated as hints only:
 * the actual state is always re-read from the Strava API before changing data.
 */
export function createStravaWebhookService({
  users,
  accounts,
  activities,
  strava,
  tokens,
  coverage,
  runNotify,
  conquest,
}: Dependencies): StravaWebhookService {
  async function handleDeauthorization(athleteId: StravaId) {
    const account = await accounts.findByAthleteId(athleteId);
    if (!account) return;
    if (await tokens.isAuthorizationRevoked(account)) {
      await users.delete(account.userId);
    }
  }

  /** Deletes a run, then recounts what its runner covers: its matched streets went with it. */
  async function forgetActivity(userId: string, activityId: StravaId) {
    await activities.deleteForUser(userId, activityId);
    await coverage.refreshCityCoverage({ userId }).catch((error: unknown) => console.error(error));
  }

  async function reconcileActivity(athleteId: StravaId, activityId: StravaId) {
    const account = await accounts.findByAthleteId(athleteId);
    if (!account) return;

    const accessToken = await tokens.getValidAccessToken(account);
    try {
      const activity = await strava.getActivity(accessToken, activityId);
      // Public activities of other athletes are readable too: never import them.
      if (activity.athlete.id !== athleteId) return;
      if (isMappableRun(activity)) {
        // What the runner owned before this run: the difference after matching is what it conquered. A webhook
        // Strava delivers twice finds nothing new the second time, so it never notifies twice.
        const before = runNotify ? await coverage.listCityCoverage(account.userId) : [];
        await activities.upsertMany([toActivityRecord(activity, account.userId)]);
        // Best effort: street coverage is a supplementary feature, a failure here must not fail the webhook.
        const matched = await coverage
          .matchPendingActivities({ userId: account.userId })
          .then(() => true)
          .catch((error: unknown) => {
            console.error(error);
            return false;
          });
        if (runNotify && matched) {
          await coverage
            .listCityCoverage(account.userId)
            .then((after) => runNotify.announceRun(account.userId, before, after))
            .catch((error: unknown) => console.error("Run notification failed", error));
        }
        if (conquest && matched) {
          await conquest
            .refreshForUser(account.userId)
            .then(({ newBadges }) => (newBadges.length ? runNotify?.announceBadges(account.userId, newBadges) : null))
            .catch((error: unknown) => console.error("Badge refresh failed", error));
        }
      } else {
        await forgetActivity(account.userId, activityId);
      }
    } catch (error) {
      if (!(error instanceof StravaApiError && error.isNotFound)) throw error;
      await forgetActivity(account.userId, activityId);
    }
  }

  return {
    reconcileActivity,

    async handleEvent(event) {
      if (event.object_type === "athlete") {
        if (event.updates?.authorized === "false") await handleDeauthorization(event.owner_id);
        return;
      }
      await reconcileActivity(event.owner_id, event.object_id);
    },
  };
}
