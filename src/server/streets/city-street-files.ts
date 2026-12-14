import { gunzipSync, gzipSync } from "node:zlib";

import { z } from "zod";

const cityStreetSchema = z.object({
  id: z.number(),
  /** The city the street belongs to: the file's own, or a neighbour's for a street along the boundary. */
  areaId: z.number(),
  osmWayId: z.number(),
  /** Encoded polyline, six decimals. */
  path: z.string(),
  lengthMeters: z.number(),
  countsForCoverage: z.boolean(),
  name: z.string().nullable(),
});

const cityStreetsSchema = z.object({
  /** What the streets were read from; a file with another version is out of date. */
  version: z.string(),
  streets: z.array(cityStreetSchema),
});

/** A street as every plan of a city starts from it: nothing of a runner in it. */
export type CityStreet = z.infer<typeof cityStreetSchema>;
export type CityStreets = z.infer<typeof cityStreetsSchema>;

/**
 * A city's streets kept outside the database (ADR 0068): they are the same for everyone and only change when the
 * city is imported again, so reading them should cost the database nothing.
 */
export type CityStreetFiles = {
  /** Null when the city has no file yet. */
  read: (areaId: number) => Promise<CityStreets | null>;
  write: (areaId: number, streets: CityStreets) => Promise<void>;
};

export function encodeCityStreets(streets: CityStreets): Buffer {
  return gzipSync(JSON.stringify(streets));
}

export function decodeCityStreets(bytes: Uint8Array): CityStreets {
  return cityStreetsSchema.parse(JSON.parse(gunzipSync(bytes).toString("utf8")));
}
