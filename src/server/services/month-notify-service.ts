import { finalFrom, keeperSeason, previousSeason } from "@/lib/conquest/city-titles";
import { rankByMeters } from "@/lib/conquest/runner-score";
import { hiddenFrom, withoutHidden } from "@/lib/conquest/visibility";
import type { ApnsSender } from "@/server/push/apns";
import { notifyRunner } from "@/server/push/notify-runner";
import { monthFinishedCopy, monthStartedCopy, type PushCopy } from "@/server/push/push-copy";
import type { PushDeviceRepository } from "@/server/repositories/push-device-repository";
import type { RunnerStatsRepository } from "@/server/repositories/runner-stats-repository";
import type { UserRepository } from "@/server/repositories/user-repository";

/** The cron also runs just after midnight UTC: nobody is woken up for a ranking. */
const FIRST_HOUR_UTC = 8;

type Dependencies = {
  devices: Pick<PushDeviceRepository, "listForUser" | "forget" | "listRunnerIds" | "claimAnnouncement">;
  apns: ApnsSender | null;
  users: Pick<UserRepository, "listRankingAbsences">;
  runnerStats: Pick<RunnerStatsRepository, "listSeasonResults">;
  now: () => Date;
};

export type MonthNotifyService = {
  /**
   * On the 1st, tells everyone in the rankings that the boards start again; once the month before is final, tells each
   * runner ranked in it where they finished. Each once a month, by day. Returns how many runners were told.
   */
  announceMonth: () => Promise<number>;
};

export function createMonthNotifyService({ devices, apns, users, runnerStats, now }: Dependencies): MonthNotifyService {
  /** Claimed first: a push that fails half-way must not repeat at the next run. */
  async function announce(id: string, copyFor: ReadonlyMap<string, (locale: string) => PushCopy>): Promise<number> {
    if (copyFor.size === 0 || !(await devices.claimAnnouncement(id))) return 0;
    for (const [userId, copy] of copyFor)
      await notifyRunner({ devices, apns }, userId, (locale) => ({ ...copy(locale), link: "cityfil://runners" }));
    return copyFor.size;
  }

  return {
    async announceMonth() {
      const at = now();
      if (!apns || at.getUTCHours() < FIRST_HOUR_UTC) return 0;
      const [reachable, absences] = await Promise.all([devices.listRunnerIds(), users.listRankingAbsences()]);
      const told = reachable.filter((userId) => !absences.optedOut.has(userId));

      if (at.getUTCDate() === 1) {
        const { id } = keeperSeason(at);
        return announce(`start:${id}`, new Map(told.map((userId) => [userId, (l: string) => monthStartedCopy(id, l)])));
      }

      const ended = previousSeason(at);
      const results = await runnerStats.listSeasonResults(ended.id);
      if (!results[0] || results[0].frozenAt < finalFrom(ended)) return 0;
      const visible = withoutHidden(results, hiddenFrom(absences));
      const everyone = rankByMeters(visible);
      // An anonymous runner is told the place they would hold: theirs alone is added to the board.
      const boardOf = (userId: string) =>
        absences.anonymous.has(userId)
          ? rankByMeters([...visible, ...results.filter((result) => result.userId === userId)])
          : everyone;
      return announce(
        `final:${ended.id}`,
        new Map(
          told.flatMap((userId) => {
            const board = boardOf(userId);
            const place = board.find((runner) => runner.userId === userId);
            // Alone on the board, "1st of 1" is no news.
            if (!place || board.length < 2) return [];
            const { rank, meters } = place;
            const copy = (l: string) => monthFinishedCopy({ seasonId: ended.id, rank, total: board.length, meters }, l);
            return [[userId, copy] as const];
          }),
        ),
      );
    },
  };
}
