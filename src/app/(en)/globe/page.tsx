import type { Metadata } from "next";

import { GlobeDashboard } from "@/components/dashboard/globe-dashboard";
import { getPrimaryCountryBounds, getTracesBounds, toRunStartPoints, toRunTraces } from "@/lib/runs/run-geojson";
import { countCountries, summarizeRuns } from "@/lib/runs/run-stats";
import { locateCountry } from "@/server/runs/locate-country";
import { toRunSummary } from "@/server/runs/to-run-summary";
import { getServices } from "@/server/services";
import { requireCurrentUser } from "@/server/session";

import { deleteRoute } from "../plan/actions";

import { reconnectStrava, syncRuns } from "./actions";

export const metadata: Metadata = {
  title: "Your cities · Cityfil",
};

export default async function GlobePage() {
  const user = await requireCurrentUser();
  const { activities, accounts, coverage, savedRoutes } = getServices();
  const [activityRecords, stravaAccount, cityCoverage, coveredStreets, routes] = await Promise.all([
    activities.listByUser(user.id),
    accounts.findByUserId(user.id),
    coverage.listCityCoverage(user.id),
    coverage.getCoveredStreets(user.id),
    savedRoutes.listForUser(user.id),
  ]);

  const runs = activityRecords.map(toRunSummary);
  const traces = toRunTraces(runs);
  const startPoints = toRunStartPoints(traces);

  return (
    <GlobeDashboard
      traces={traces}
      startPoints={startPoints}
      bounds={getPrimaryCountryBounds(traces, locateCountry) ?? getTracesBounds(traces)}
      stats={summarizeRuns(runs, countCountries(startPoints, locateCountry))}
      cityCoverage={cityCoverage}
      coveredStreets={coveredStreets}
      savedRoutes={routes}
      hasNeverSynced={!stravaAccount?.lastSyncedAt}
      syncAction={syncRuns}
      reconnectAction={reconnectStrava}
      deleteRouteAction={deleteRoute}
    />
  );
}
