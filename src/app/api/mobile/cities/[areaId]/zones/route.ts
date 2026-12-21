import { NextResponse } from "next/server";

import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { refuseOverUse } from "@/server/mobile/usage-gate";
import { getServices } from "@/server/services";

type RouteContext = { params: Promise<{ areaId: string }> };

/** The city's neighbourhoods with the runner's progress in each, their titles, and the runner's territory (ADR 0092). */
export async function GET(request: Request, context: RouteContext) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const areaId = Number((await context.params).areaId);
  if (!Number.isInteger(areaId) || areaId <= 0) {
    return NextResponse.json({ error: "invalid_area" }, { status: 400 });
  }
  const refusal = await refuseOverUse(userOrError.id, "cityLookup");
  if (refusal) return refusal;

  return NextResponse.json(await getServices().zones.getCityZones(userOrError.id, areaId));
}
