import { NextResponse } from "next/server";

import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { refuseOverUse } from "@/server/mobile/usage-gate";
import { respondWithUpload } from "@/server/runs/upload-response";
import { runUploadBodySchema } from "@/server/runs/upload-body";
import { getServices } from "@/server/services";

/**
 * Stores a run recorded in the app (ADR 0066), then sends a copy to the runner's Strava account when one with
 * `activity:write` is linked. POST /api/mobile/runs/upload → 200 `{ upload }`, ready with the stored run's id.
 */
export async function POST(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const parsed = runUploadBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body", reason: "This run could not be read." }, { status: 400 });
  }

  const refusal = await refuseOverUse(userOrError.id, "runUpload");
  if (refusal) return refusal;

  return respondWithUpload(userOrError.id, () => getServices().runUpload.uploadRun(userOrError.id, parsed.data));
}
