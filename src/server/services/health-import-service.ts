import type { ActivityRepository } from "@/server/repositories/activity-repository";
import type { UserRepository } from "@/server/repositories/user-repository";
import { healthRunExternalId } from "@/server/runs/recorded-run-id";
import { summarizeRecordedRun } from "@/server/runs/recorded-run-summary";
import type { RecordedRun } from "@/server/strava/gpx";

import { storeAndAnnounceRun, type NewRunEffectsDependencies } from "./new-run-effects";

export type HealthRun = RecordedRun & {
  /** The workout's UUID in Apple Health: a workout sent twice is stored once. */
  workoutId: string;
  /** What recorded it, e.g. "Apple Watch". */
  device: string | null;
};

/**
 * `new`: runs just made, matched at once and announced. `history`: old runs, matched in the background in silence.
 * `history-end`: likewise, and the last of them: the runner is told once their map is ready.
 */
export type HealthImportKind = "new" | "history" | "history-end";

export type HealthImportService = {
  /** Returns how many runs were new. */
  importRuns: (userId: string, runs: readonly HealthRun[], kind: HealthImportKind) => Promise<number>;
};

type Dependencies = NewRunEffectsDependencies & {
  activities: Pick<ActivityRepository, "insertFromHealth">;
  users: Pick<UserRepository, "setAnalysisNotifyPending">;
};

export function createHealthImportService({ activities, users, ...effects }: Dependencies): HealthImportService {
  return {
    async importRuns(userId, runs, kind) {
      const records = runs.map(({ workoutId, name, device, segments }) => {
        const summary = summarizeRecordedRun(segments);
        return {
          userId,
          name,
          sportType: "Run",
          startDate: summary.startDate,
          distanceMeters: summary.distanceMeters,
          movingTimeSeconds: summary.movingTimeSeconds,
          elevationGainMeters: summary.elevationGainMeters,
          summaryPolyline: summary.polyline,
          fullPolyline: summary.polyline,
          manual: false,
          externalId: healthRunExternalId(workoutId),
          deviceName: device,
        };
      });
      let stored = 0;
      const store = async () => {
        stored = await activities.insertFromHealth(userId, records);
      };
      if (kind === "new") await storeAndAnnounceRun(effects, userId, store);
      else await store();
      if (kind === "history-end") await users.setAnalysisNotifyPending(userId, true);
      return stored;
    },
  };
}
