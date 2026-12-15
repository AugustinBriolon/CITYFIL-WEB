import { Readable } from "node:stream";
import { createGunzip, gzipSync } from "node:zlib";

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

/** A city's object in the bucket (ADR 0069), by OSM relation id. */
export const cityStreetFileKey = (areaId: number) => `city-streets/${areaId}.json.gz`;

export function encodeCityStreets(streets: CityStreets): Buffer {
  return gzipSync(JSON.stringify(streets));
}

const OPEN = "{".charCodeAt(0);
const CLOSE = "}".charCodeAt(0);
const QUOTE = '"'.charCodeAt(0);
const BACKSLASH = "\\".charCodeAt(0);

/**
 * Reads a file one street at a time: unfolded whole, a large city's is 25 MB of text and as much again of objects
 * before the first street is of use (ADR 0071).
 */
export async function decodeCityStreets(bytes: Uint8Array): Promise<CityStreets> {
  const streets: CityStreet[] = [];
  // A street's pieces share its name: kept once.
  const names = new Map<string, string>();
  /** The file without its streets: `{"version":...,"streets":[` then `]}`. */
  let envelope = "";
  let rest: Buffer = Buffer.alloc(0);
  let depth = 0;
  let inText = false;
  let escaped = false;
  for await (const chunk of Readable.from([bytes]).pipe(createGunzip()) as AsyncIterable<Buffer>) {
    const text = rest.length > 0 ? Buffer.concat([rest, chunk]) : chunk;
    let done = 0;
    // Braces, quotes and backslashes are single bytes in UTF-8, and never part of another character.
    for (let at = rest.length; at < text.length; at++) {
      const byte = text[at];
      if (inText) {
        if (escaped) escaped = false;
        else if (byte === BACKSLASH) escaped = true;
        else if (byte === QUOTE) inText = false;
      } else if (byte === QUOTE) inText = true;
      else if (byte === OPEN) {
        depth += 1;
        if (depth !== 2) continue;
        // The comma between two streets belongs to neither.
        if (streets.length === 0) envelope += text.toString("utf8", done, at);
        done = at;
      } else if (byte === CLOSE) {
        depth -= 1;
        if (depth !== 1) continue;
        const street = cityStreetSchema.parse(JSON.parse(text.toString("utf8", done, at + 1)));
        if (street.name != null) {
          const known = names.get(street.name);
          if (known == null) names.set(street.name, street.name);
          else street.name = known;
        }
        streets.push(street);
        done = at + 1;
      }
    }
    rest = text.subarray(done);
  }
  const { version } = cityStreetsSchema.parse(JSON.parse(envelope + rest.toString("utf8")));
  return { version, streets };
}
