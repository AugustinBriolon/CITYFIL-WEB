import { after, NextResponse } from "next/server";
import { z } from "zod";

import { planCityRun } from "@/server/coverage/city-run-plan";
import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { refuseOverUse } from "@/server/mobile/usage-gate";
import { loopQuery } from "@/server/mobile/route-shape";
import { getServices } from "@/server/services";

const querySchema = z
  .object({
    areaId: z.coerce.number().int().positive(),
    distanceKm: z.coerce.number().min(2).max(30),
    /** Changes the start among nearby unfinished streets on regenerate. */
    salt: z.coerce.number().int().min(0).max(1_000_000).optional().default(0),
    startLat: z.coerce.number().min(-90).max(90).optional(),
    startLng: z.coerce.number().min(-180).max(180).optional(),
    loop: loopQuery,
    /** The neighbourhood whose streets come first (ADR 0095). */
    zoneId: z.coerce.number().int().positive().optional(),
  })
  .refine((query) => (query.startLat == null) === (query.startLng == null), {
    message: "startLat and startLng go together",
  });

/**
 * Build a continuous run route for one city: unfinished streets chained into one path.
 * Distance is a soft preference (±15–20%); walkability beats matching the km exactly.
 */
export async function GET(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    areaId: url.searchParams.get("areaId"),
    distanceKm: url.searchParams.get("distanceKm"),
    salt: url.searchParams.get("salt") ?? undefined,
    startLat: url.searchParams.get("startLat") ?? undefined,
    startLng: url.searchParams.get("startLng") ?? undefined,
    loop: url.searchParams.get("loop") ?? undefined,
    zoneId: url.searchParams.get("zoneId") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  }

  const refusal = await refuseOverUse(userOrError.id, "cityPlan");
  if (refusal) return refusal;

  const services = getServices();
  const { startLat, startLng } = parsed.data;
  const start = startLat != null && startLng != null ? { lat: startLat, lng: startLng } : undefined;
  const planned = await planCityRun(services, userOrError.id, { ...parsed.data, start });
  if (!planned.ok) {
    const status = { city_not_found: 404, city_pending: 409, start_too_far: 422 }[planned.failure.error];
    return NextResponse.json(planned.failure, { status });
  }
  const { city, share, plan, estimatedShareGain } = planned;
  const remainingMeters = Math.max(0, city.totalMeters - city.coveredMeters);
  if (start && !plan.startsFromPosition) {
    // No street known from the runner to the city, so no line was drawn: fetch theirs for the next plan.
    after(() => services.queueApproachStreets(start).catch((error) => console.error("approach streets", error)));
  }
  return NextResponse.json(
    {
      city: {
        areaId: city.areaId,
        name: city.name,
        share,
        coveredMeters: city.coveredMeters,
        totalMeters: city.totalMeters,
        remainingMeters,
        bounds: city.bounds,
      },
      preference: { distanceKm: parsed.data.distanceKm },
      plan: {
        targetMeters: Math.round(plan.targetMeters),
        targetKm: Math.round((plan.targetMeters / 1000) * 10) / 10,
        pathMeters: Math.round(plan.pathMeters),
        pathKm: Math.round((plan.pathMeters / 1000) * 10) / 10,
        jumpCount: plan.jumpCount,
        jumpMeters: Math.round(plan.jumpMeters),
        estimatedShareGain,
        startsFromPosition: plan.startsFromPosition,
        coversAll: plan.coversAll,
        zone: plan.zone && { ...plan.zone, newMeters: Math.round(plan.zone.newMeters) },
        streets: plan.streets,
        maneuvers: plan.maneuvers,
        note: "Follow the gold route on unfinished streets. Gray links are walkable connectors that do not add coverage. The path stays on the street network (no shortcuts through blocks). Distance is approximate.",
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
