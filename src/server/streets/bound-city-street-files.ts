import { getCloudflareContext } from "@opennextjs/cloudflare";

import { cityStreetFileKey, decodeCityStreets, encodeCityStreets, type CityStreetFiles } from "./city-street-files";

/** What is used of a Worker's R2 binding. */
export type StreetBucket = {
  get: (key: string) => Promise<{ arrayBuffer: () => Promise<ArrayBuffer> } | null>;
  put: (key: string, value: Uint8Array) => Promise<unknown>;
};

/** The bucket bound to this Worker (`cloudflare/`), or undefined on any other host. */
export function findStreetBucket(): StreetBucket | undefined {
  try {
    return (getCloudflareContext().env as { CITY_STREETS?: StreetBucket }).CITY_STREETS;
  } catch {
    return undefined;
  }
}

/** City street files through the Worker's own binding: same objects as over HTTP (ADR 0069), without keys. */
export function createBoundCityStreetFiles(bucket: StreetBucket): CityStreetFiles {
  return {
    async read(areaId) {
      const file = await bucket.get(cityStreetFileKey(areaId));
      return file ? await decodeCityStreets(new Uint8Array(await file.arrayBuffer())) : null;
    },
    async write(areaId, streets) {
      await bucket.put(cityStreetFileKey(areaId), new Uint8Array(encodeCityStreets(streets)));
    },
  };
}
