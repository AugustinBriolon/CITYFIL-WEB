import type { LngLat } from "@/lib/coverage/plan-start";
import type { NominatimClient } from "@/server/osm/nominatim-client";
import type { AreaRepository } from "@/server/repositories/area-repository";
import type { CityCatalogRepository } from "@/server/repositories/city-catalog-repository";
import type { CityImportQueueRepository } from "@/server/repositories/city-import-queue-repository";
import type { UserCityRepository } from "@/server/repositories/user-city-repository";

import { APPROACH_IMPORT_PRIORITY } from "./approach-streets";
import { MAX_QUEUED_IMPORTS_PER_RUNNER } from "./city-detection-service";

export type CityHereOutcome =
  | { kind: "linked"; osmRelationId: number; name: string; queued: boolean }
  /** No commune here (sea, forest, countryside abroad). */
  | { kind: "none" }
  /** Nominatim is unreachable or throttling: ask again later. */
  | { kind: "retry" };

type CityLookup = {
  areas: Pick<AreaRepository, "findAreasContainingPoints">;
  catalog: Pick<CityCatalogRepository, "findContainingPoints">;
  nominatim: NominatimClient;
};

export type CityAt =
  /** `imported`: its streets are already in the shared tables. */
  | { kind: "found"; osmRelationId: number; name: string; imported: boolean }
  | Extract<CityHereOutcome, { kind: "none" } | { kind: "retry" }>;

/**
 * The city at a position, without touching the runner's cities. Cheapest lookup first: streets already
 * imported by someone, then catalog boundaries, then Nominatim.
 */
export async function findCityAt(deps: CityLookup, position: LngLat): Promise<CityAt> {
  const point = { lat: position.lat, lon: position.lng };
  const imported = (await deps.areas.findAreasContainingPoints([point])).at(0);
  const known = imported ?? (await deps.catalog.findContainingPoints([point])).at(0);
  const city = known ?? (await geocode(deps.nominatim, point));
  if (city === "retry") return { kind: "retry" };
  if (!city) return { kind: "none" };
  return { kind: "found", osmRelationId: city.osmRelationId, name: city.name, imported: imported != null };
}

/**
 * Adds the city the runner stands in to their cities, so they can plan a run where they have never run.
 * Its streets are queued like the runner's own discoveries, within the same per-runner budget (ADR 0030).
 */
export async function linkCityHere(
  deps: CityLookup & {
    userCities: Pick<UserCityRepository, "upsertMany">;
    importQueue: Pick<CityImportQueueRepository, "enqueueMissing" | "countWorkForUser">;
  },
  userId: string,
  position: LngLat,
): Promise<CityHereOutcome> {
  const city = await findCityAt(deps, position);
  if (city.kind !== "found") return city;

  const linked = { osmRelationId: city.osmRelationId, name: city.name };
  await deps.userCities.upsertMany(userId, [linked]);
  if (city.imported) return { kind: "linked", ...linked, queued: false };

  const budget = Math.max(0, MAX_QUEUED_IMPORTS_PER_RUNNER - (await deps.importQueue.countWorkForUser(userId)));
  const queued = await deps.importQueue.enqueueMissing([{ ...linked, priority: APPROACH_IMPORT_PRIORITY }], budget);
  return { kind: "linked", ...linked, queued: queued > 0 };
}

async function geocode(nominatim: NominatimClient, point: { lat: number; lon: number }) {
  const outcome = await nominatim.reverseGeocode(point.lat, point.lon);
  if (outcome.kind === "retryable") return "retry" as const;
  return outcome.kind === "hit" ? outcome.result : null;
}
