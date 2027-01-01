import type { ApnsSender } from "@/server/push/apns";
import { notifyRunner } from "@/server/push/notify-runner";
import { ownerAlertCopy, type OwnerAlert, type SignUpWay } from "@/server/push/push-copy";
import type { PushDeviceRepository } from "@/server/repositories/push-device-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { StravaHealthRepository } from "@/server/repositories/strava-health-repository";
import { StravaApiError, type StravaClient } from "@/server/strava/strava-client";

import type { StravaTokenService } from "./strava-token-service";

const HOUR_MS = 3_600_000;
/** A first page takes seconds, and the watchdog has tried again by then. */
export const STUCK_IMPORT_HOURS = 1;
/** All runners together never went over 49 hours without a run in the year before (ADR 0108). */
export const SILENT_SYNC_HOURS = 72;
/** Paris hours an alert may go out: nobody can fix anything at night. */
const FIRST_HOUR = 8;
const LAST_HOUR = 21;

type Dependencies = {
  /** The account of whoever runs Cityfil; absent, nothing is checked. */
  ownerId: string | undefined;
  health: StravaHealthRepository;
  accounts: Pick<StravaAccountRepository, "findByUserId">;
  strava: Pick<StravaClient, "listActivities">;
  tokens: Pick<StravaTokenService, "getValidAccessToken">;
  devices: Pick<PushDeviceRepository, "listForUser" | "forget" | "claimAnnouncement">;
  apns: ApnsSender | null;
  now: () => Date;
};

export type OwnerAlertService = {
  /** Tells the owner what is broken, each kind once a day while it lasts. Returns the kinds sent. */
  checkAndAlert: () => Promise<OwnerAlert["kind"][]>;
  /** Tells the owner someone signed up: once per runner, at any hour. Never throws, a sign-up must not fail for it. */
  announceNewRunner: (userId: string, way: SignUpWay) => Promise<void>;
};

function isAwake(at: Date) {
  const format = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Paris" });
  const hour = Number(format.format(at));
  return hour >= FIRST_HOUR && hour <= LAST_HOUR;
}

export function createOwnerAlertService(dependencies: Dependencies): OwnerAlertService {
  const { ownerId, health, accounts, strava, tokens, devices, apns, now } = dependencies;

  /** Asks Strava for one activity. Only a refusal of the application itself counts: the rest passes, or is one runner's. */
  async function isApplicationRefused(runnerId: string | null): Promise<boolean> {
    const account = runnerId ? await accounts.findByUserId(runnerId) : undefined;
    if (!account) return false;
    try {
      await strava.listActivities(await tokens.getValidAccessToken(account), { page: 1, perPage: 1 });
      return false;
    } catch (error) {
      return error instanceof StravaApiError && error.isApplicationRefused;
    }
  }

  async function findAlerts(at: Date): Promise<OwnerAlert[]> {
    const hoursAgo = (hours: number) => new Date(at.getTime() - hours * HOUR_MS);
    const { lastPromptRunAt, firstLinkedAt, stuckImports, latestRunnerId } = await health.read(
      hoursAgo(STUCK_IMPORT_HOURS),
    );
    const alerts: OwnerAlert[] = [];
    if (stuckImports > 0) alerts.push({ kind: "stuck-import", runners: stuckImports });
    // Sync that never worked counts from the first runner: that is how November's fault looked.
    const quietSince = lastPromptRunAt ?? firstLinkedAt;
    if (await isApplicationRefused(latestRunnerId)) alerts.push({ kind: "strava-refused" });
    else if (quietSince && quietSince < hoursAgo(SILENT_SYNC_HOURS)) {
      alerts.push({ kind: "silent-sync", days: Math.floor((at.getTime() - quietSince.getTime()) / (24 * HOUR_MS)) });
    }
    return alerts;
  }

  async function deliver(alert: OwnerAlert, toUserId: string): Promise<boolean> {
    const reached = await notifyRunner({ devices, apns }, toUserId, (locale) => ({
      ...ownerAlertCopy(alert, locale),
      link: "cityfil://map",
    }));
    if (!reached) console.error("Owner alert reached no device", alert.kind);
    return reached;
  }

  return {
    async announceNewRunner(userId, way) {
      if (!ownerId || !apns) return;
      try {
        // Two first sign-ins at once with one Apple account are one runner.
        if (await devices.claimAnnouncement(`new-runner:${userId}`))
          await deliver({ kind: "new-runner", way }, ownerId);
      } catch (error) {
        console.error("New runner announcement failed", error);
      }
    },
    async checkAndAlert() {
      const at = now();
      if (!ownerId || !apns || !isAwake(at)) return [];
      const sent: OwnerAlert["kind"][] = [];
      for (const alert of await findAlerts(at)) {
        // Claimed first, like every announcement: a push that fails half-way must not repeat at the next tick.
        if (!(await devices.claimAnnouncement(`alert:${alert.kind}:${at.toISOString().slice(0, 10)}`))) continue;
        console.error("Owner alert", JSON.stringify(alert));
        if (await deliver(alert, ownerId)) sent.push(alert.kind);
      }
      return sent;
    },
  };
}
