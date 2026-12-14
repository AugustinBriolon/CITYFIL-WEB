import type { ListedActivity } from "@/server/repositories/activity-repository";
import type { RunSummary } from "@/lib/runs/run-summary";

export function toRunSummary(activity: ListedActivity): RunSummary {
  return {
    id: activity.stravaActivityId,
    name: activity.name,
    startDate: activity.startDate.toISOString(),
    distanceMeters: activity.distanceMeters,
    movingTimeSeconds: activity.movingTimeSeconds,
    elevationGainMeters: activity.elevationGainMeters,
    polyline: activity.summaryPolyline,
  };
}
