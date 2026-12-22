import type { Geometry } from "geojson";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { createDatabase } from "../src/server/db/client";
import { forEachInLanes } from "../src/lib/in-lanes";

const ENDPOINT = "https://data.geopf.fr/wfs/ows";
const USER_AGENT = "Cityfil/0.1 (+https://cityfil.run)";
const PAGE = 1_000;
const LANES = 3;
const ATTEMPTS = 4;
/** About 3 m: streets are placed by their middle, and nobody sees finer on a phone. */
const SIMPLIFY_DEGREES = 0.00003;

const pageSchema = z.object({
  totalFeatures: z.number(),
  features: z.array(
    z.object({
      properties: z.object({ code_iris: z.string(), code_insee: z.string(), nom_iris: z.string() }),
      geometry: z.custom<Geometry>((value) => typeof value === "object" && value !== null),
    }),
  ),
});

/**
 * Stores INSEE's districts (IRIS, by IGN, Licence Ouverte) of every French commune cut into some: about 16,400, read
 * once and again when INSEE redraws them. Rows are replaced in place, so it is safe to stop and run again (ADR 0094).
 * Usage: tsx --env-file=<env file> scripts/import-districts.ts
 */
async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const database = createDatabase(process.env.DATABASE_URL);

  async function readPage(start: number) {
    const query = new URLSearchParams({
      SERVICE: "WFS",
      VERSION: "2.0.0",
      REQUEST: "GetFeature",
      TYPENAMES: "STATISTICALUNITS.IRIS:contours_iris",
      OUTPUTFORMAT: "application/json",
      // Z: a commune in one piece.
      CQL_FILTER: "type_iris <> 'Z'",
      SORTBY: "code_iris",
      COUNT: String(PAGE),
      STARTINDEX: String(start),
    });
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(`${ENDPOINT}?${query}`, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(90_000),
        });
        if (!response.ok) throw new Error(`IGN answered ${response.status}`);
        return pageSchema.parse(await response.json());
      } catch (error) {
        if (attempt === ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, 3_000 * attempt));
      }
    }
  }

  async function store({ features }: z.infer<typeof pageSchema>) {
    const rows = features.map(({ properties, geometry }) => ({
      code: properties.code_iris,
      insee: properties.code_insee,
      name: properties.nom_iris,
      shape: geometry,
    }));
    await database.execute(sql`
      INSERT INTO districts (code, insee_code, name, boundary)
      SELECT item->>'code', item->>'insee', item->>'name',
             ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SimplifyPreserveTopology(
               ST_SetSRID(ST_GeomFromGeoJSON(item->'shape'), 4326), ${SIMPLIFY_DEGREES}::float8)), 3))
      FROM jsonb_array_elements(${JSON.stringify(rows)}::jsonb) AS item
      ON CONFLICT (code) DO UPDATE
        SET insee_code = excluded.insee_code, name = excluded.name, boundary = excluded.boundary
    `);
  }

  try {
    const first = await readPage(0);
    await store(first);
    let stored = first.features.length;
    const starts = Array.from({ length: Math.ceil(first.totalFeatures / PAGE) - 1 }, (_, page) => (page + 1) * PAGE);
    await forEachInLanes(starts, LANES, async (start) => {
      const page = await readPage(start);
      await store(page);
      stored += page.features.length;
      console.log(`${stored}/${first.totalFeatures}`);
    });
  } finally {
    await database.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
