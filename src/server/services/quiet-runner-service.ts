import { toCoverageShare, type CityCoverage } from "@/lib/coverage/street-coverage";
import type { ApnsSender } from "@/server/push/apns";
import { notifyRunner } from "@/server/push/notify-runner";
import { quietRunnerCopy } from "@/server/push/push-copy";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { PushDeviceRepository } from "@/server/repositories/push-device-repository";
import type { UserRepository } from "@/server/repositories/user-repository";

/**
 * Days without a new run before the first reminder: most runners go out once or twice a week. Runs arrive by
 * themselves from Strava, so silence means no run.
 */
export const QUIET_DAYS = 4;
/** Days between reminders while the runner stays quiet. */
export const REMIND_EVERY_DAYS = 3;
/** Past this many quiet days no further reminder: days 4, 7, 10 and 13 at most, then silence until the next run. */
export const GIVE_UP_DAYS = 14;
/** Local hour the reminder goes out: after work, when an evening run is still possible. */
export const REMIND_HOUR = 18;
const DAY_MS = 86_400_000;
const BATCH = 50;

export type FinishGoal = { areaId: number; name: string; remainingMeters: number; share: number };

/** The city under way that is closest to finished, in metres left: the most concrete reason to go out again. */
export function nearestFinish(cities: CityCoverage[]): FinishGoal | null {
  let best: FinishGoal | null = null;
  for (const city of cities) {
    const share = toCoverageShare(city);
    if (share == null || share <= 0 || share >= 1) continue;
    const remainingMeters = city.totalMeters - city.coveredMeters;
    if (best && remainingMeters >= best.remainingMeters) continue;
    best = { areaId: city.areaId, name: city.name, remainingMeters, share };
  }
  return best;
}

// shortcut: every runner is reminded on Paris time (all testers are in France); use the device's time zone once
// runners elsewhere join.
export function isRemindHour(now: Date): boolean {
  const hour = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Paris" });
  return Number(hour.format(now)) === REMIND_HOUR;
}

type Dependencies = {
  users: Pick<UserRepository, "listQuietRunners" | "markNudged">;
  coverage: Pick<CoverageRepository, "listCityCoverage">;
  devices: Pick<PushDeviceRepository, "listForUser" | "forget">;
  apns: ApnsSender | null;
  now: () => Date;
};

export type QuietRunnerService = {
  /**
   * Reminds runners quiet for `QUIET_DAYS`, then every `REMIND_EVERY_DAYS` until `GIVE_UP_DAYS`, at the reminder hour
   * only. Returns how many.
   */
  remindQuietRunners: () => Promise<number>;
};

export function createQuietRunnerService({ users, coverage, devices, apns, now }: Dependencies): QuietRunnerService {
  return {
    async remindQuietRunners() {
      const at = now();
      if (!apns || !isRemindHour(at)) return 0;
      const daysAgo = (days: number) => new Date(at.getTime() - days * DAY_MS);
      const quiet = await users.listQuietRunners(
        {
          quietSince: daysAgo(QUIET_DAYS),
          // A few minutes of slack: the 18:00 tick never lands at exactly the same second.
          remindedBefore: new Date(daysAgo(REMIND_EVERY_DAYS).getTime() + 3_600_000),
          givenUpBefore: daysAgo(GIVE_UP_DAYS),
        },
        BATCH,
      );
      for (const { userId, lastRunAt } of quiet) {
        // Marked first: a push that fails half-way must not repeat on the next tick.
        await users.markNudged(userId, at);
        const goal = nearestFinish(await coverage.listCityCoverage(userId));
        const daysQuiet = Math.floor((at.getTime() - lastRunAt.getTime()) / DAY_MS);
        await notifyRunner({ devices, apns }, userId, (locale) => ({
          ...quietRunnerCopy(goal, daysQuiet, locale),
          link: goal ? `cityfil://city/${goal.areaId}` : "cityfil://map",
        }));
      }
      return quiet.length;
    },
  };
}
