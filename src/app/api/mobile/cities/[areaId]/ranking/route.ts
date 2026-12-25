import { NextResponse } from "next/server";

import { DEFAULT_RANKING_SCOPE, parseRankingScope } from "@/lib/conquest/visibility";
import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { getServices } from "@/server/services";

type RouteContext = { params: Promise<{ areaId: string }> };

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/**
 * Everyone ranked on one city by share covered, since their first run or, with `board=season`, on this month's distinct
 * streets (ADR 0101) (`scope=rivals`: only you and your rivals there); only public
 * profiles and your rivals carry a name. Runners who opted out of rankings are never listed.
 */
export async function GET(request: Request, context: RouteContext) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const areaId = Number((await context.params).areaId);
  if (!Number.isInteger(areaId) || areaId <= 0) {
    return NextResponse.json({ error: "invalid_area" }, { status: 400 });
  }
  const params = new URL(request.url).searchParams;
  const requested = Number(params.get("limit") ?? DEFAULT_LIMIT);
  const scope = parseRankingScope(params.get("scope")) ?? DEFAULT_RANKING_SCOPE;
  const limit = Number.isInteger(requested) ? Math.min(MAX_LIMIT, Math.max(1, requested)) : DEFAULT_LIMIT;

  const ranking = await getServices().conquest.getCityRanking(
    userOrError.id,
    areaId,
    limit,
    scope,
    params.get("board") === "season" ? "season" : "alltime",
  );
  if (!ranking) return NextResponse.json({ error: "city_not_on_profile" }, { status: 404 });
  return NextResponse.json(ranking);
}
