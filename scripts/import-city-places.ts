import { createDatabase } from "../src/server/db/client";
import { createOverpassClient } from "../src/server/osm/overpass-client";
import { createCityPlaceRepository } from "../src/server/repositories/city-place-repository";

/** Between two cities: the public Overpass instances are shared. */
const POLITE_DELAY_MS = 2_000;

/**
 * Reads the parks, woods and waterways of every city page that has none yet, the largest city first (ADR 0062).
 * One Overpass request per city; writes only `city_places` and `areas.places_imported_at`; safe to stop and run
 * again, and to run again later for cities imported since.
 * Usage: pnpm osm:import-places [max cities]
 */
async function main() {
  const limit = Number(process.argv[2] ?? 10_000);
  const connectionUrl = process.env.DATABASE_URL;
  if (!connectionUrl || !Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("Usage: pnpm osm:import-places [max cities] (with DATABASE_URL set)");
  }

  const database = createDatabase(connectionUrl);
  const places = createCityPlaceRepository(database);
  const overpass = createOverpassClient();
  try {
    const cities = await places.listPending(limit);
    console.log(`${cities.length} cities without places`);
    for (const city of cities) {
      try {
        const shapes = await overpass.fetchPlaces(city.areaId);
        await places.replace(city.areaId, shapes);
        console.log(`${city.name}: ${(await places.list(city.areaId)).length} places`);
      } catch (error) {
        // One city Overpass refuses must not stop the others: it stays pending for the next run.
        console.error(`${city.name}: failed`, error instanceof Error ? error.message : error);
      }
      await new Promise((resolve) => setTimeout(resolve, POLITE_DELAY_MS));
    }
  } finally {
    await database.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
