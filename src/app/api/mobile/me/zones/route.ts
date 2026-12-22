import { NextResponse } from "next/server";

import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { refuseOverUse } from "@/server/mobile/usage-gate";
import { getServices } from "@/server/services";

/**
 * Time given to cut the runner's cities that are not yet, before answering: the app asks in the background, nobody
 * waits. Under its 60 s timeout, the largest city included; the pipeline cuts what is left.
 */
const CUT_BUDGET_MS = 25_000;
const CITIES_PER_REQUEST = 100;

/** The neighbourhoods of all the runner's cities at once, for the app to keep: opening a city then waits for nothing. */
export async function GET(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const refusal = await refuseOverUse(userOrError.id, "cityLookup");
  if (refusal) return refusal;

  const deadline = Date.now() + CUT_BUDGET_MS;
  await getServices().zones.cutCitiesAhead(CITIES_PER_REQUEST, () => Date.now() >= deadline, userOrError.id);
  return NextResponse.json(await getServices().zones.getRunnerZones(userOrError.id));
}
