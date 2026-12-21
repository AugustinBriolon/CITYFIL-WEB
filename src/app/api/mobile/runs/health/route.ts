import { NextResponse } from "next/server";

import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { refuseOverUse } from "@/server/mobile/usage-gate";
import { healthImportBodySchema } from "@/server/runs/upload-body";
import { scheduleCityPipeline } from "@/server/services/city-pipeline";
import { getServices } from "@/server/services";

/**
 * Stores runs the app read from Apple Health with the runner's permission, a batch at a time. They are Cityfil's own,
 * like runs recorded in the app: nothing is sent to Strava. POST → 200 `{ stored }`, the runs not known yet.
 */
export async function POST(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const parsed = healthImportBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const refusal = await refuseOverUse(userOrError.id, "healthImport");
  if (refusal) return refusal;

  const { runs, kind } = parsed.data;
  const stored = await getServices().healthImport.importRuns(userOrError.id, runs, kind);
  // Also after a last batch with nothing new: the runner still waits to hear that their map is ready.
  if (stored > 0 || kind === "history-end") scheduleCityPipeline(userOrError.id);
  return NextResponse.json({ stored }, { headers: { "Cache-Control": "no-store" } });
}
