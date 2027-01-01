import type { Position } from "geojson";
import { z } from "zod";

const DEFAULT_ENDPOINT = "https://nominatim.openstreetmap.org";
const USER_AGENT = "Cityfil/0.1 (+https://cityfil.run)";
// Nominatim usage policy: max 1 request/second.
const RATE_LIMIT_DELAY_MS = 1100;

const positionSchema = z.tuple([z.number(), z.number()]);

const nominatimResponseSchema = z.object({
  /** The place's own name. Its address files a commune under `city`, `town` or `village`, by size. */
  name: z.string().optional(),
  address: z.object({
    town: z.string().optional(),
    city: z.string().optional(),
    village: z.string().optional(),
    country_code: z.string().optional(),
  }),
  /** What kind of place it is: "city", "municipality", "county"... */
  addresstype: z.string().optional(),
  /** South, north, west, east. */
  boundingbox: z.array(z.coerce.number()).length(4).optional().catch(undefined),
  osm_type: z.enum(["relation", "way", "node"]),
  osm_id: z.number(),
  extratags: z
    .object({
      admin_level: z.string().optional(),
    })
    .optional(),
  /** The place's outline, asked for with `polygon_geojson`; a node or a way answers with something else. */
  geojson: z
    .discriminatedUnion("type", [
      z.object({ type: z.literal("Polygon"), coordinates: z.array(z.array(positionSchema)) }),
      z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(z.array(z.array(positionSchema))) }),
    ])
    .optional()
    .catch(undefined),
});

const nominatimDetailsSchema = z.object({
  address: z.array(
    z.object({
      osm_type: z.string().nullish(),
      osm_id: z.number().nullish(),
      localname: z.string().nullish(),
      admin_level: z.number().nullish(),
    }),
  ),
});

const COMMUNE_ADMIN_LEVEL = 8;
/** Levels a city may have where communes are not level 8: Berlin is 4, Munich 6, Dublin 7. */
const WIDEST_CITY_ADMIN_LEVEL = 4;
/** Kinds of place a runner would call their city. Counties, regions and states are not. */
const CITY_KINDS = new Set(["city", "municipality", "town", "village", "borough", "city_district", "suburb"]);
/** The box around a city, at most: Uppsala's municipality fits, Beijing's 16,000 km² would fill the database. */
const MAX_CITY_BOX_KM2 = 10_000;
const KM_PER_DEGREE = 111.32;
const OSM_TYPE_LETTER = { relation: "R", way: "W", node: "N" } as const;

type Place = z.infer<typeof nominatimResponseSchema>;
type Hierarchy = z.infer<typeof nominatimDetailsSchema>["address"];

const isFrench = (place: Place) => place.address.country_code === "fr";

const isCityLevel = (level: number | null | undefined) =>
  level != null && level >= WIDEST_CITY_ADMIN_LEVEL && level < COMMUNE_ADMIN_LEVEL;

function isImportable(box: Place["boundingbox"]): boolean {
  if (!box) return false;
  const [south, north, west, east] = box as [number, number, number, number];
  const widthKm = (east - west) * KM_PER_DEGREE * Math.cos((((south + north) / 2) * Math.PI) / 180);
  return widthKm * (north - south) * KM_PER_DEGREE <= MAX_CITY_BOX_KM2;
}

function toResult(place: Place, name: string): NominatimResult {
  const rings = place.geojson?.type === "Polygon" ? place.geojson.coordinates : place.geojson?.coordinates.flat();
  return { name, osmRelationId: place.osm_id, adminLevel: COMMUNE_ADMIN_LEVEL, boundaryLines: rings };
}

export type NominatimResult = {
  name: string;
  osmRelationId: number;
  adminLevel: number;
  /**
   * The commune's rings as [longitude, latitude] lines, when the answer was the commune itself: every other point
   * inside them is in the same commune and needs no lookup of its own (ADR 0082).
   */
  boundaryLines?: Position[][];
};

/**
 * Discriminated reverse-geocode outcome so callers can retry transient failures
 * without permanently blacklisting the grid cell.
 */
export type ReverseGeocodeOutcome = { kind: "hit"; result: NominatimResult } | { kind: "miss" } | { kind: "retryable" };

export type NominatimClient = {
  /** Reverse-geocode a lat/lon to a commune, or to the city where the country has none, or miss/retryable. */
  reverseGeocode: (lat: number, lon: number) => Promise<ReverseGeocodeOutcome>;
};

type NominatimClientConfig = {
  fetch?: typeof fetch;
  endpoint?: string;
  wait?: (milliseconds: number) => Promise<void>;
};

export function createNominatimClient({
  fetch: fetchImpl = fetch,
  endpoint = DEFAULT_ENDPOINT,
  wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}: NominatimClientConfig = {}): NominatimClient {
  let lastRequestTime = 0;

  async function enforceRateLimit() {
    const elapsed = Date.now() - lastRequestTime;
    if (elapsed < RATE_LIMIT_DELAY_MS) {
      await wait(RATE_LIMIT_DELAY_MS - elapsed);
    }
    lastRequestTime = Date.now();
  }

  type Fetched = { kind: "ok"; body: unknown } | { kind: "miss" } | { kind: "retryable" };

  async function getJson(url: string): Promise<Fetched> {
    await enforceRateLimit();
    let response: Response;
    try {
      response = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT } });
    } catch {
      return { kind: "retryable" };
    }
    // 5xx / rate-limit / upstream blips — do not blacklist the cell.
    if (response.status >= 500 || response.status === 429) return { kind: "retryable" };
    if (!response.ok) return { kind: "miss" };
    try {
      return { kind: "ok", body: await response.json() };
    } catch {
      return { kind: "miss" };
    }
  }

  /**
   * The zoom-10 reverse answer is the place Nominatim calls a "city", whose admin level depends on the
   * country: a Dutch woonplaats (Amsterdam, admin_level 10) sits inside its gemeente (admin_level 8).
   * Its address hierarchy names the enclosing commune.
   */
  async function readHierarchy(
    osmType: keyof typeof OSM_TYPE_LETTER,
    osmId: number,
  ): Promise<{ kind: "ok"; entries: Hierarchy } | Exclude<Fetched, { kind: "ok" }>> {
    const fetched = await getJson(
      `${endpoint}/details?osmtype=${OSM_TYPE_LETTER[osmType]}&osmid=${osmId}&addressdetails=1&format=json`,
    );
    if (fetched.kind !== "ok") return fetched;
    const parsed = nominatimDetailsSchema.safeParse(fetched.body);
    return parsed.success ? { kind: "ok", entries: parsed.data.address } : { kind: "miss" };
  }

  /** The place as a runner's city, when it is a town of a size to import rather than a county or a region. */
  function asCityAbroad(body: unknown): ReverseGeocodeOutcome {
    const parsed = nominatimResponseSchema.safeParse(body);
    if (!parsed.success) return { kind: "miss" };
    const place = parsed.data;
    const adminLevel = Number(place.extratags?.admin_level);
    const isCity = place.osm_type === "relation" && CITY_KINDS.has(place.addresstype ?? "") && adminLevel > 0;
    if (!isCity || !place.name || isFrench(place) || !isImportable(place.boundingbox)) return { kind: "miss" };
    return { kind: "hit", result: { ...toResult(place, place.name), adminLevel } };
  }

  /**
   * Where no admin_level 8 commune exists (Dublin and Stockholm are 7, Munich 6, Berlin 4): the most local city above
   * it (ADR 0110). Nominatim sometimes names a place without its hierarchy (Taipei): a wider zoom then finds the city.
   */
  async function cityAbroad(lat: number, lon: number, hierarchy: Hierarchy): Promise<ReverseGeocodeOutcome> {
    const [mostLocal] = hierarchy
      .filter((entry) => entry.osm_type === "R" && entry.osm_id != null && isCityLevel(entry.admin_level))
      .sort((a, b) => b.admin_level! - a.admin_level!);
    if (!mostLocal) {
      const fetched = await getJson(reverseUrl(lat, lon, 8));
      return fetched.kind === "ok" ? asCityAbroad(fetched.body) : fetched;
    }
    const fetched = await getJson(
      `${endpoint}/lookup?osm_ids=R${mostLocal.osm_id}&format=json&addressdetails=1&extratags=1&polygon_geojson=1`,
    );
    return fetched.kind === "ok" ? asCityAbroad(Array.isArray(fetched.body) ? fetched.body[0] : null) : fetched;
  }

  const reverseUrl = (lat: number, lon: number, zoom: number) =>
    `${endpoint}/reverse?format=json&lat=${lat}&lon=${lon}&zoom=${zoom}&addressdetails=1&extratags=1&polygon_geojson=1`;

  return {
    async reverseGeocode(lat, lon) {
      const fetched = await getJson(reverseUrl(lat, lon, 10));
      if (fetched.kind !== "ok") return fetched;

      const parsed = nominatimResponseSchema.safeParse(fetched.body);
      if (!parsed.success) return { kind: "miss" };
      const data = parsed.data;

      const adminLevel =
        data.osm_type === "relation" && data.extratags?.admin_level ? Number(data.extratags.admin_level) : null;
      if (adminLevel === COMMUNE_ADMIN_LEVEL) {
        const name = data.name || data.address.city || data.address.town || data.address.village;
        return name ? { kind: "hit", result: toResult(data, name) } : { kind: "miss" };
      }
      // Every French commune is level 8. Accepting 6-7 there pulled whole départements into the street queue.
      if (isFrench(data) && adminLevel !== null && adminLevel < COMMUNE_ADMIN_LEVEL) return { kind: "miss" };

      const hierarchy = await readHierarchy(data.osm_type, data.osm_id);
      if (hierarchy.kind !== "ok") return hierarchy;
      const commune = hierarchy.entries.find(
        (entry) => entry.osm_type === "R" && entry.admin_level === COMMUNE_ADMIN_LEVEL && entry.osm_id != null,
      );
      if (commune?.osm_id && commune.localname) {
        const result = { name: commune.localname, osmRelationId: commune.osm_id, adminLevel: COMMUNE_ADMIN_LEVEL };
        return { kind: "hit", result };
      }
      return isFrench(data) ? { kind: "miss" } : cityAbroad(lat, lon, hierarchy.entries);
    },
  };
}
