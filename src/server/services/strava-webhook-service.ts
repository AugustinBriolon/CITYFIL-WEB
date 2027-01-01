import type { AppleAccountRepository } from "@/server/repositories/apple-account-repository";
import type { ActivityRepository } from "@/server/repositories/activity-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { UserRepository } from "@/server/repositories/user-repository";
import { StravaApiError, type StravaClient } from "@/server/strava/strava-client";
import { isMappableRun, toActivityRecord } from "@/server/strava/run-activity";
import type { StravaId, StravaWebhookEvent } from "@/server/strava/strava-types";

import type { ConquestService } from "./conquest-service";
import { storeAndAnnounceRun } from "./new-run-effects";
import type { RunNotifyService } from "./run-notify-service";
import { forgetStrava } from "./strava-disconnect-service";
import type { StravaTokenService } from "./strava-token-service";
import type { ZoneService } from "./zone-service";

export type StravaWebhookService = {
  /** Returns the runner whose new run was stored: it may have opened a city nobody looked for yet. */
  handleEvent: (event: StravaWebhookEvent) => Promise<string | null>;
  /** Re-reads one activity from Strava and imports, updates or removes it. Returns its runner once it is stored. */
  reconcileActivity: (athleteId: StravaId, activityId: StravaId) => Promise<string | null>;
};

type Dependencies = {
  users: UserRepository;
  accounts: StravaAccountRepository;
  appleAccounts: Pick<AppleAccountRepository, "findByUserId">;
  activities: ActivityRepository;
  strava: StravaClient;
  tokens: StravaTokenService;
  coverage: Pick<CoverageRepository, "matchPendingActivities" | "listCityCoverage" | "refreshCityCoverage">;
  /** Absent: runs are imported without telling the runner what they conquered. */
  runNotify?: Pick<RunNotifyService, "announceRun" | "announceBadges" | "announceZones">;
  /**
   * Absent: badges wait for the next pipeline run. A run from a watch only arrives here, so without it a badge it
   * earned would stay unannounced until the runner next syncs by hand.
   */
  conquest?: Pick<ConquestService, "refreshForUser">;
  /** Absent: neighbourhoods wait for the next pipeline run. */
  zones?: Pick<ZoneService, "refreshForUser">;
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
  appleAccounts,
  activities,
  strava,
  tokens,
  coverage,
  runNotify,
  conquest,
  zones,
}: Dependencies): StravaWebhookService {
  async function handleDeauthorization(athleteId: StravaId) {
    const account = await accounts.findByAthleteId(athleteId);
    if (!account) return;
    if (!(await tokens.isAuthorizationRevoked(account))) return;
    if (!(await appleAccounts.findByUserId(account.userId))) return users.delete(account.userId);
    // Still a runner through Apple: only what came from Strava goes.
    await forgetStrava({ accounts, coverage, conquest, zones }, account);
  }

  /** Deletes a run, then recounts what its runner covers: its matched streets went with it. */
  async function forgetActivity(userId: string, activityId: StravaId) {
    await activities.deleteForUser(userId, activityId);
    await coverage.refreshCityCoverage({ userId }).catch((error: unknown) => console.error(error));
  }

  async function reconcileActivity(athleteId: StravaId, activityId: StravaId): Promise<string | null> {
    const account = await accounts.findByAthleteId(athleteId);
    if (!account) return null;

    const accessToken = await tokens.getValidAccessToken(account);
    try {
      const activity = await strava.getActivity(accessToken, activityId);
      // Public activities of other athletes are readable too: never import them.
      if (activity.athlete.id !== athleteId) return null;
      if (isMappableRun(activity)) {
        await storeAndAnnounceRun({ coverage, runNotify, conquest, zones }, account.userId, () =>
          activities.upsertMany([toActivityRecord(activity, account.userId)]),
        );
        return account.userId;
      }
      await forgetActivity(account.userId, activityId);
    } catch (error) {
      if (!(error instanceof StravaApiError && error.isNotFound)) throw error;
      await forgetActivity(account.userId, activityId);
    }
    return null;
  }

  return {
    reconcileActivity,

    async handleEvent(event) {
      if (event.object_type === "athlete") {
        if (event.updates?.authorized === "false") await handleDeauthorization(event.owner_id);
        return null;
      }
      const runnerId = await reconcileActivity(event.owner_id, event.object_id);
      return event.aspect_type === "create" ? runnerId : null;
    },
  };
}
