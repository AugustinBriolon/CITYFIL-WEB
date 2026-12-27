import { writeFile } from "node:fs/promises";

import { sql } from "drizzle-orm";

import { DISTRICT_MAX_METERS } from "../src/lib/conquest/districts";
import { createDatabase } from "../src/server/db/client";
import { createZoneRepository } from "../src/server/repositories/zone-repository";

/**
 * Cuts the neighbourhoods made before ADR 0104 that are too large for one win. Writes what it is about to replace to
 * <backup.json> first; counts and stops there without --apply. Safe to run again.
 * Usage: tsx --env-file=<env file> scripts/split-large-zones.ts <backup.json> [--apply]
 */
async function main() {
  const [backupPath, flag] = process.argv.slice(2);
  if (!backupPath) throw new Error("Usage: split-large-zones.ts <backup.json> [--apply]");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const database = createDatabase(process.env.DATABASE_URL);
  try {
    const large = sql`
      SELECT id FROM city_zones
      WHERE street_length_meters > ${DISTRICT_MAX_METERS}::float8
        AND NOT EXISTS (SELECT 1 FROM zone_conquests WHERE zone_conquests.zone_id = city_zones.id)
    `;
    const zones = await database.execute<{ area_id: string }>(sql`
      SELECT id, area_id, name, ST_AsText(center) AS center, ST_AsText(boundary) AS boundary, street_length_meters,
             created_at, (SELECT jsonb_agg(street.id) FROM street_segments AS street WHERE street.area_id = city_zones.area_id AND street.zone_id = city_zones.id) AS streets
      FROM city_zones WHERE id IN (${large}) ORDER BY id
    `);
    const champions = await database.execute(sql`SELECT * FROM zone_season_champions WHERE zone_id IN (${large})`);
    await writeFile(backupPath, JSON.stringify({ zones: [...zones], champions: [...champions] }), { flag: "wx" });
    const areaIds = [...new Set(zones.map((zone) => Number(zone.area_id)))];
    console.log(
      `${zones.length} neighbourhoods in ${areaIds.length} cities, ${champions.length} champions, saved to ${backupPath}`,
    );
    // A champion's crown would go with its neighbourhood.
    if (champions.length > 0) throw new Error("Some hold past champions: decide what becomes of them first");
    if (flag !== "--apply") return;
    const repository = createZoneRepository(database);
    let cut = 0;
    for (const areaId of areaIds) cut += await repository.splitLargeZones(areaId);
    console.log(`${cut} neighbourhoods cut`);
  } finally {
    await database.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
