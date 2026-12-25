import { NextResponse } from "next/server";

import { DEFAULT_RANKING_SCOPE, parseRankingScope } from "@/lib/conquest/visibility";
import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { getServices } from "@/server/services";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/**
 * The global board on unique street km (ADR 0044): `board=season` (this month's streets, each once, the default: ADR 0101) or
 * `alltime`; `season=2026-11` reads a past month (the response lists those available, and `finalAt` while one still takes late runs);
 * `scope=rivals` keeps you and your rivals from any city. A line carries a `profileId` only when you may
 * open that profile. Runners who opted out of rankings are never listed.
 */
export async function GET(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const params = new URL(request.url).searchParams;
  const board = params.get("board") === "alltime" ? "alltime" : "season";
  const scope = parseRankingScope(params.get("scope")) ?? DEFAULT_RANKING_SCOPE;
  const requested = Number(params.get("limit") ?? DEFAULT_LIMIT);
  const limit = Number.isInteger(requested) ? Math.min(MAX_LIMIT, Math.max(1, requested)) : DEFAULT_LIMIT;

  const season = params.get("season") ?? undefined;

  return NextResponse.json(await getServices().runnerBoard.getBoard(userOrError.id, board, scope, limit, season));
}
