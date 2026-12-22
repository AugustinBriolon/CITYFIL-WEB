import { NextResponse } from "next/server";

import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { refuseOverUse } from "@/server/mobile/usage-gate";
import { getServices } from "@/server/services";

/** The neighbourhoods of all the runner's cities at once, for the app to keep: opening a city then waits for nothing. */
export async function GET(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const refusal = await refuseOverUse(userOrError.id, "cityLookup");
  if (refusal) return refusal;

  return NextResponse.json(await getServices().zones.getRunnerZones(userOrError.id));
}
