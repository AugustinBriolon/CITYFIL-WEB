import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { sql } from "drizzle-orm";

import { createDatabase } from "../src/server/db/client";

/**
 * A fingerprint of every run's covered streets, told by the street itself rather than by a row id, so it survives
 * moving the streets elsewhere (ADR 0068): written once, then compared after a change that must not move coverage.
 * Usage: tsx --env-file=.env.local scripts/coverage-reference.ts <file>   (writes the file, or compares with it)
 * The file names runs: keep it out of git.
 */
async function main() {
  const [file] = process.argv.slice(2);
  const connectionUrl = process.env.DATABASE_URL;
  if (!file || !connectionUrl) throw new Error("Usage: coverage-reference.ts <file> (with DATABASE_URL set)");

  const database = createDatabase(connectionUrl);
  try {
    const rows = await database.execute<{ activity_id: string; digest: string }>(sql`
      SELECT covered.activity_id::text AS activity_id,
             md5(string_agg(
               segment.osm_way_id::text || ':' || md5(ST_AsBinary(segment.path)) || ':' || round(covered.covered_share::numeric, 4)::text,
               ',' ORDER BY segment.osm_way_id, md5(ST_AsBinary(segment.path))
             )) AS digest
      FROM activity_street_segments AS covered
      JOIN street_segments AS segment ON segment.id = covered.segment_id
      GROUP BY covered.activity_id
    `);
    const now = Object.fromEntries(rows.map((row) => [row.activity_id, row.digest]));
    if (!existsSync(file)) {
      writeFileSync(file, JSON.stringify(now));
      console.log(`Reference written: ${rows.length} runs`);
      return;
    }
    const reference = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
    const ids = new Set([...Object.keys(reference), ...Object.keys(now)]);
    const moved = [...ids].filter((id) => reference[id] !== now[id]);
    console.log(
      `${ids.size} runs compared, ${moved.length} differ${moved.length ? `: ${moved.slice(0, 20).join(", ")}` : ""}`,
    );
    if (moved.length > 0) process.exitCode = 1;
  } finally {
    await database.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
