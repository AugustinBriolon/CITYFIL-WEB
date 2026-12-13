import {
  STREET_REPORT_PENDING_LIMIT,
  type NewStreetReport,
  type PendingStreetReport,
  type StreetReportView,
} from "@/lib/streets/street-report";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { StreetReportRepository } from "@/server/repositories/street-report-repository";

export type StreetReportResult =
  | { status: "created"; report: StreetReportView }
  | { status: "street_not_found" | "already_reported" | "too_many_reports" };

export type StreetReportService = {
  report: (userId: string, input: NewStreetReport) => Promise<StreetReportResult>;
  listForMap: (userId: string, areaId: number) => Promise<StreetReportView[]>;
  listPending: () => Promise<PendingStreetReport[]>;
  /** False for an unknown report. */
  review: (reportId: string, decision: "approved" | "rejected") => Promise<boolean>;
};

/** Batches matched right after a street counts again; what is left is matched at each runner's next sync. */
const MATCH_BATCHES_AFTER_RESTORE = 4;

type Dependencies = {
  reports: StreetReportRepository;
  coverage: Pick<CoverageRepository, "markActivitiesPendingInBox" | "matchPendingActivities">;
};

export function createStreetReportService({ reports, coverage }: Dependencies): StreetReportService {
  return {
    async report(userId, { areaId, lat, lng, comment }) {
      const way = await reports.findNearestWay(areaId, { lng, lat });
      if (!way) return { status: "street_not_found" };
      if (await reports.isAlreadyReported(userId, { areaId, osmWayId: way.osmWayId })) {
        return { status: "already_reported" };
      }
      if ((await reports.countPending(userId)) >= STREET_REPORT_PENDING_LIMIT) return { status: "too_many_reports" };

      const report = await reports.create(
        { userId, areaId, osmWayId: way.osmWayId, streetName: way.name, lng, lat, comment: comment || null },
        STREET_REPORT_PENDING_LIMIT,
      );
      if (report) return { status: "created", report };
      // Another request of this runner won meanwhile: either this very report or the last free place.
      return (await reports.countPending(userId)) >= STREET_REPORT_PENDING_LIMIT
        ? { status: "too_many_reports" }
        : { status: "already_reported" };
    },

    listForMap: (userId, areaId) => reports.listForMap(userId, areaId),
    listPending: () => reports.listPending(),

    async review(reportId, decision) {
      const reviewed = await reports.review(reportId, decision);
      if (!reviewed) return false;
      if (reviewed.restoredBox) {
        // Runs matched while the street did not count never got it: match them again around it.
        await coverage.markActivitiesPendingInBox(reviewed.areaId, reviewed.restoredBox);
        for (let batch = 0; batch < MATCH_BATCHES_AFTER_RESTORE; batch++) {
          if ((await coverage.matchPendingActivities()) === 0) break;
        }
      }
      return true;
    },
  };
}
