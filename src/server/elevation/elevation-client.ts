import type { Position } from "geojson";
import { z } from "zod";

/** France's own height model (IGN, RGE ALTI, Licence Ouverte): free, no key, a few requests a second. */
const ENDPOINT = "https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json";
const USER_AGENT = "Cityfil/0.1 (+https://cityfil.run)";
/** A page waits for it: past this it shows without. */
const TIMEOUT_MS = 5_000;
/** What IGN answers where it has no height: -99999. Nothing in France lies this low. */
const LOWEST_METERS = -500;

const answerSchema = z.object({ elevations: z.array(z.number()) });

export type ElevationClient = {
  /** The height of each point, in order, in metres. Throws when one is missing. */
  fetchHeights: (points: readonly Position[]) => Promise<number[]>;
};

export function createElevationClient({ fetch }: { fetch: typeof globalThis.fetch }): ElevationClient {
  const joined = (points: readonly Position[], axis: 0 | 1) => points.map((point) => point[axis]!.toFixed(6)).join("|");
  return {
    async fetchHeights(points) {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
        body: JSON.stringify({
          lon: joined(points, 0),
          lat: joined(points, 1),
          resource: "ign_rge_alti_wld",
          delimiter: "|",
          zonly: "true",
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`IGN heights answered ${response.status}`);
      const { elevations } = answerSchema.parse(await response.json());
      if (elevations.length !== points.length || elevations.some((height) => height < LOWEST_METERS))
        throw new Error("IGN heights are incomplete");
      return elevations;
    },
  };
}
