import { iso1A2Code } from "@rapideditor/country-coder";
import type { Position } from "geojson";
import { z } from "zod";

import { countsForCoverage, PLAN_HIGHWAY_TYPES } from "@/server/coverage/coverage-rules";
import type { AreaBoundary, AreaImport, AreaStreet, TileBox } from "@/server/repositories/area-repository";
import type { CatalogCityBoundary } from "@/server/repositories/city-catalog-repository";
import type { PlaceShape } from "@/server/repositories/city-place-repository";

/**
 * Public Overpass instances, tried in order; `OVERPASS_URL` goes first when set. Measured on 2026-11-21:
 * the OSM France instance (planet data) answered a dense 0.1° cell in 5 s and all of Amsterdam in 22 s, while
 * the main instance made production wait about 30 s per query and then dropped connections (it rate-limits
 * by IP, and serverless egress IPs are shared), and the other mirrors timed out.
 */
const DEFAULT_ENDPOINTS = [
  process.env.OVERPASS_URL?.trim(),
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
].filter((endpoint): endpoint is string => Boolean(endpoint));
/** An instance that holds a request longer than this is treated as busy. */
const REQUEST_TIMEOUT_MS = 45_000;
// Overpass usage policy asks clients to identify themselves.
const USER_AGENT = "Cityfil/0.1 (+https://cityfil.run)";
/** The query itself is wrong, and every instance would say so. Any other refusal is one instance's: ask the next. */
const BAD_QUERY_STATUS = 400;
/**
 * Requests one process keeps open per instance: the public instances give an address two query slots (ADR 0033).
 * Shared by every client of the process, so two imports running side by side stay within it together (ADR 0085).
 */
export const SLOTS_PER_INSTANCE = 2;
const inFlight = new Map<string, number>();
const slotFreed: Array<() => void> = [];

/** Takes one of the instance's slots, waiting for one when both are taken. */
async function takeSlot(endpoint: string): Promise<void> {
  while ((inFlight.get(endpoint) ?? 0) >= SLOTS_PER_INSTANCE) {
    await new Promise<void>((resolve) => slotFreed.push(resolve));
  }
  inFlight.set(endpoint, (inFlight.get(endpoint) ?? 0) + 1);
}

function giveSlot(endpoint: string) {
  inFlight.set(endpoint, (inFlight.get(endpoint) ?? 1) - 1);
  for (const wake of slotFreed.splice(0)) wake();
}

/** Rounds through every instance before giving up. */
const MAX_ROUNDS = 2;
const RETRY_DELAY_MS = 10_000;

/** OSM relation for the Île-de-France region (admin_level 4). */
export const ILE_DE_FRANCE_RELATION_ID = 8649;

/**
 * INSEE department codes inside Île-de-France. Catalog seeding queries one department at a time so
 * Overpass can return full `members` geometries (a single region-wide `out geom` often omits them).
 */
export const ILE_DE_FRANCE_DEPARTMENT_INSEE_CODES = ["75", "77", "78", "91", "92", "93", "94", "95"] as const;

const latLonSchema = z.object({ lat: z.number(), lon: z.number() });

const relationMemberSchema = z.object({
  type: z.string(),
  role: z.string(),
  geometry: z.array(latLonSchema).optional(),
});

/** City street fetch: the target relation must include members. */
const cityFetchResponseSchema = z.object({
  elements: z.array(
    z.discriminatedUnion("type", [
      z.object({
        type: z.literal("relation"),
        id: z.number(),
        tags: z.record(z.string(), z.string()),
        members: z.array(relationMemberSchema),
      }),
      z.object({
        type: z.literal("way"),
        id: z.number(),
        tags: z.record(z.string(), z.string()),
        geometry: z.array(latLonSchema),
      }),
      z.object({ type: z.literal("node") }),
    ]),
  ),
});

/**
 * Catalog fetch: Overpass may return relations without `members` when the payload is huge or
 * incomplete — those entries are skipped rather than failing the whole seed.
 */
const catalogFetchResponseSchema = z.object({
  elements: z.array(
    z.object({
      type: z.string(),
      id: z.number().optional(),
      tags: z.record(z.string(), z.string()).optional(),
      members: z.array(relationMemberSchema).optional(),
      geometry: z.array(latLonSchema).optional(),
    }),
  ),
});

export type OverpassClient = {
  /** Fetches a city boundary relation and the runnable streets inside it. */
  fetchCity: (osmRelationId: number) => Promise<AreaImport>;
  /** Fetches the boundary relation alone: small whatever the city's size. */
  fetchBoundary: (osmRelationId: number) => Promise<AreaBoundary>;
  /** Fetches the runnable streets touching a box, whole (the caller clips them); only some types when given. */
  fetchStreetsInBox: (box: TileBox, highways?: readonly string[]) => Promise<AreaStreet[]>;
  /** Every commune of a French département with its population (tags only, no geometry). */
  fetchCommunes: (departmentCode: string) => Promise<Commune[]>;
  /** Name, INSEE code and country of many boundary relations in one light request (tags and centre only). */
  fetchIdentities: (osmRelationIds: readonly number[]) => Promise<AreaIdentity[]>;
  /** Ids of the sidewalk and crossing ways in a box, which imports now leave out (ADR 0042): ids only, no geometry. */
  fetchDuplicateFootwayIds: (box: TileBox) => Promise<number[]>;
  /** The named parks, woods and waterways of a city, as drawn (ADR 0062). */
  fetchPlaces: (osmRelationId: number) => Promise<PlaceShape[]>;
  /** Fetches admin_level=8 boundaries inside Île-de-France (no streets — catalog seed). */
  fetchAdminCitiesInRegion: (regionRelationId: number) => Promise<CatalogCityBoundary[]>;
};

type OverpassClientConfig = {
  fetch?: typeof fetch;
  endpoints?: string[];
  wait?: (milliseconds: number) => Promise<void>;
};

/**
 * Sidewalks and crossings mapped as their own ways double the street beside them: running the sidewalk is running
 * the street. Left out, they cut a French suburb's segments by about a third with no loss to the plans (ADR 0042).
 */
export const DUPLICATE_FOOTWAY_TYPES = ["sidewalk", "crossing"] as const;
const DUPLICATE_FOOTWAYS = DUPLICATE_FOOTWAY_TYPES.join("|");
const streetFilter = (highways: readonly string[]) =>
  `["highway"~"^(${highways.join("|")})$"]["area"!="yes"]["access"!~"^(private|no)$"]["footway"!~"^(${DUPLICATE_FOOTWAYS})$"]`;
const STREET_FILTER = streetFilter(PLAN_HIGHWAY_TYPES);

/** A French commune as OSM tags it; `population` is null when the tag is missing or unreadable. */
export type Commune = { osmRelationId: number; name: string; inseeCode: string | null; population: number | null };

/** The `ref:INSEE` values OSM gives a département: the Rhône is "69D", with the Métropole de Lyon as "69M". */
export function departmentRefs(departmentCode: string): string[] {
  return departmentCode === "69" ? ["69D", "69M"] : [departmentCode];
}

/** Exact matches only: a prefix match on `ref:INSEE` makes Overpass scan every area and fail under load. */
export function buildCommunesQuery(departmentCode: string): string {
  const areas = departmentRefs(departmentCode)
    .map((ref) => `area["ref:INSEE"="${ref}"]["admin_level"="6"];`)
    .join("");
  return `[out:json][timeout:120];
(${areas})->.dep;
rel(area.dep)["boundary"="administrative"]["admin_level"="8"];
out tags;`;
}

/** "12 345" or "12345" to 12345; anything else to null. */
export function parsePopulation(value: string | undefined): number | null {
  const digits = value?.replace(/[\s\u00a0\u202f]/g, "");
  return digits && /^\d+$/.test(digits) ? Number(digits) : null;
}

/** A boundary relation's public identity, without its geometry. */
export type AreaIdentity = {
  osmRelationId: number;
  name: string;
  inseeCode: string | null;
  countryCode: string | null;
};

const identityResponseSchema = z.object({
  elements: z.array(
    z.object({
      type: z.string(),
      id: z.number(),
      tags: z.record(z.string(), z.string()).default({}),
      center: latLonSchema.optional(),
    }),
  ),
});

export function buildIdentitiesQuery(osmRelationIds: readonly number[]): string {
  return `[out:json][timeout:90];
rel(id:${osmRelationIds.join(",")});
out tags center;`;
}

export function buildDuplicateFootwaysQuery(box: TileBox): string {
  return `[out:json][timeout:90][bbox:${box.south},${box.west},${box.north},${box.east}];
way["highway"~"^(${PLAN_HIGHWAY_TYPES.join("|")})$"]["footway"~"^(${DUPLICATE_FOOTWAYS})$"];
out ids;`;
}

export function buildCityQuery(osmRelationId: number): string {
  return `[out:json][timeout:120];
rel(id:${osmRelationId})->.city;
.city out geom;
.city map_to_area->.cityArea;
way(area.cityArea)${STREET_FILTER};
out tags geom;`;
}

/** Named and open to the public: an unnamed lawn or a private garden is not somewhere to send a runner. */
export function buildPlacesQuery(osmRelationId: number): string {
  return `[out:json][timeout:120];
rel(id:${osmRelationId})->.city;
.city map_to_area->.cityArea;
(
  wr(area.cityArea)["leisure"~"^(park|garden|nature_reserve)$"]["name"]["access"!~"^(private|no)$"];
  wr(area.cityArea)["landuse"="forest"]["name"]["access"!~"^(private|no)$"];
  wr(area.cityArea)["natural"="wood"]["name"]["access"!~"^(private|no)$"];
  way(area.cityArea)["waterway"~"^(river|canal)$"]["name"];
);
out tags geom;`;
}

type PlaceElement = z.infer<typeof catalogFetchResponseSchema>["elements"][number];

/** A park or wood from its outer rings, a waterway from its line; null for anything unnamed or without geometry. */
export function toPlaceShape(element: PlaceElement): PlaceShape | null {
  const name = element.tags?.name;
  if (!name) return null;
  const lines =
    element.type === "way"
      ? [element.geometry ?? []]
      : (element.members ?? []).flatMap((member) =>
          member.type === "way" && member.role !== "inner" && member.geometry ? [member.geometry] : [],
        );
  const drawn = lines.filter((points) => points.length >= 2).map(toPositions);
  if (drawn.length === 0) return null;
  const kind = element.tags?.waterway ? "water" : element.tags?.leisure ? "park" : "forest";
  return { kind, name, lines: drawn };
}

export function buildBoundaryQuery(osmRelationId: number): string {
  return `[out:json][timeout:25];
rel(id:${osmRelationId});
out geom;`;
}

export function buildStreetsInBoxQuery(box: TileBox, highways: readonly string[] = PLAN_HIGHWAY_TYPES): string {
  return `[out:json][timeout:40][bbox:${box.south},${box.west},${box.north},${box.east}];
way${streetFilter(highways)};
out tags geom;`;
}

export function buildAdminCitiesInDepartmentQuery(inseeDepartmentCode: string): string {
  return `[out:json][timeout:180];
area["ref:INSEE"="${inseeDepartmentCode}"]["admin_level"="6"]->.dep;
rel(area.dep)["boundary"="administrative"]["admin_level"="8"];
out geom;`;
}

/** @deprecated Prefer department batches via {@link buildAdminCitiesInDepartmentQuery}. */
export function buildAdminCitiesInRegionQuery(regionRelationId: number): string {
  return `[out:json][timeout:300];
rel(id:${regionRelationId});
map_to_area->.region;
rel(area.region)["boundary"="administrative"]["admin_level"="8"];
out geom;`;
}

const toPositions = (points: z.infer<typeof latLonSchema>[]) => points.map(({ lat, lon }) => [lon, lat]);

function toCatalogBoundary(element: {
  type: string;
  id?: number;
  tags?: Record<string, string>;
  members?: z.infer<typeof relationMemberSchema>[];
}): CatalogCityBoundary | null {
  if (element.type !== "relation" || element.id == null || !element.tags) return null;
  if (element.tags.boundary !== "administrative") return null;
  const adminLevel = Number(element.tags.admin_level);
  // Communes only — never seed départements / régions as coverage cities.
  if (adminLevel !== 8) return null;
  const boundaryLines = (element.members ?? []).flatMap((member) =>
    member.type === "way" && member.geometry && member.geometry.length >= 2 ? [toPositions(member.geometry)] : [],
  );
  if (boundaryLines.length === 0) return null;
  return {
    osmRelationId: element.id,
    name: element.tags.name ?? String(element.id),
    adminLevel,
    boundaryLines,
  };
}

type CityFetchResponse = z.infer<typeof cityFetchResponseSchema>;

/**
 * A commune's country. Only French communes have an INSEE code; elsewhere the middle of the commune decides, never a
 * point of its outline: along a border that one may fall on the neighbour's side.
 */
function communeCountry(inseeCode: string | undefined, middle: [number, number] | null): string | null {
  if (inseeCode) return "FR";
  // Offline lookup, like run countries (locate-country.ts); called directly so CLI scripts can import this file.
  return middle && iso1A2Code(middle);
}

function middleOf(lines: Position[][]): [number, number] | null {
  const points = lines.flat();
  if (points.length === 0) return null;
  const middle = (axis: 0 | 1) => {
    const values = points.map((point) => point[axis]!);
    return (values.reduce((a, b) => Math.min(a, b)) + values.reduce((a, b) => Math.max(a, b))) / 2;
  };
  return [middle(0), middle(1)];
}

function toAreaBoundary(osmRelationId: number, response: CityFetchResponse): AreaBoundary {
  const relation = response.elements.find((element) => element.type === "relation" && element.id === osmRelationId);
  if (relation?.type !== "relation" || relation.tags.boundary !== "administrative") {
    throw new Error(`OSM relation ${osmRelationId} is not an administrative boundary`);
  }

  const boundaryLines = relation.members.flatMap((member) =>
    member.type === "way" && member.geometry ? [toPositions(member.geometry)] : [],
  );
  return {
    osmRelationId,
    name: relation.tags.name ?? String(osmRelationId),
    adminLevel: Number(relation.tags.admin_level),
    boundaryLines,
    inseeCode: relation.tags["ref:INSEE"] ?? null,
    countryCode: communeCountry(relation.tags["ref:INSEE"], middleOf(boundaryLines)),
  };
}

function toAreaStreets(response: CityFetchResponse): AreaStreet[] {
  return response.elements.flatMap((element) =>
    element.type === "way" && element.geometry.length >= 2
      ? [
          {
            osmWayId: element.id,
            name: element.tags.name ?? null,
            highway: element.tags.highway ?? "unknown",
            countsForCoverage: countsForCoverage(element.tags.highway ?? "unknown"),
            coordinates: toPositions(element.geometry),
          },
        ]
      : [],
  );
}

/**
 * An instance whose area index lacks the city answers its boundary with no street; importing that would empty the
 * city, so the next instance is asked. Anything that is not a boundary goes on to fail as such.
 */
function hasStreets(json: unknown): boolean {
  const answer = cityFetchResponseSchema.safeParse(json);
  if (!answer.success) return true;
  const isBoundary = answer.data.elements.some(
    (element) => element.type === "relation" && element.tags.boundary === "administrative",
  );
  return !isBoundary || answer.data.elements.some((element) => element.type === "way");
}

function toAreaImport(osmRelationId: number, response: CityFetchResponse): AreaImport {
  return { ...toAreaBoundary(osmRelationId, response), streets: toAreaStreets(response) };
}

export function createOverpassClient({
  fetch: fetchImpl = fetch,
  endpoints = DEFAULT_ENDPOINTS,
  wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}: OverpassClientConfig = {}): OverpassClient {
  /** The instance that answered last: a refused instance is not asked first again. */
  let preferred = 0;

  /** The parsed answer, or the reason this instance should be skipped; throws on a request Overpass rejects. */
  async function ask(
    endpoint: string,
    body: string,
  ): Promise<{ ok: true; json: unknown } | { ok: false; why: string }> {
    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "User-Agent": USER_AGENT },
        body: new URLSearchParams({ data: body }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      return { ok: false, why: error instanceof Error ? error.name : "network error" };
    }
    if (response.status === BAD_QUERY_STATUS) throw new Error(`Overpass request failed: ${response.status}`);
    if (!response.ok) return { ok: false, why: String(response.status) };
    try {
      const json: unknown = await response.json();
      // Out of time or memory, Overpass still answers 200 with what it had: a `remark` and half the elements.
      if (typeof (json as { remark?: unknown } | null)?.remark === "string")
        return { ok: false, why: "partial answer" };
      return { ok: true, json };
    } catch {
      // A busy instance can answer 200 with an HTML error page.
      return { ok: false, why: "unreadable answer" };
    }
  }

  async function query(body: string, isComplete: (json: unknown) => boolean = () => true): Promise<unknown> {
    let why = "no instance";
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      // The last instance that answered, then the others only when it refuses: a busy instance's slot is waited
      // for, not passed over. The public instances are far from equal: on one Houston box, 4 s on one, 39 s or an
      // error page on the others (ADR 0085).
      const first = preferred;
      for (let offset = 0; offset < endpoints.length; offset++) {
        const index = (first + offset) % endpoints.length;
        const endpoint = endpoints[index]!;
        await takeSlot(endpoint);
        let answer: Awaited<ReturnType<typeof ask>>;
        try {
          answer = await ask(endpoint, body);
        } finally {
          giveSlot(endpoint);
        }
        if (answer.ok && isComplete(answer.json)) {
          preferred = index;
          return answer.json;
        }
        why = answer.ok ? "incomplete answer" : answer.why;
      }
      // Every instance is shedding load; waiting usually helps.
      if (round < MAX_ROUNDS) await wait(RETRY_DELAY_MS * round);
    }
    throw new Error(`Overpass request failed: ${why}`);
  }

  return {
    async fetchCity(osmRelationId) {
      const response = cityFetchResponseSchema.parse(await query(buildCityQuery(osmRelationId), hasStreets));
      return toAreaImport(osmRelationId, response);
    },
    async fetchBoundary(osmRelationId) {
      const response = cityFetchResponseSchema.parse(await query(buildBoundaryQuery(osmRelationId)));
      return toAreaBoundary(osmRelationId, response);
    },
    async fetchCommunes(departmentCode) {
      if (!/^(\d{2,3}|2[AB])$/.test(departmentCode)) throw new Error(`Not a département code: ${departmentCode}`);
      const response = identityResponseSchema.parse(await query(buildCommunesQuery(departmentCode)));
      return response.elements.flatMap((element) =>
        element.type === "relation"
          ? [
              {
                osmRelationId: element.id,
                name: element.tags.name ?? String(element.id),
                inseeCode: element.tags["ref:INSEE"] ?? null,
                population: parsePopulation(element.tags.population),
              },
            ]
          : [],
      );
    },

    async fetchIdentities(osmRelationIds) {
      if (osmRelationIds.length === 0) return [];
      const response = identityResponseSchema.parse(await query(buildIdentitiesQuery(osmRelationIds)));
      return response.elements.flatMap((element) =>
        element.type === "relation"
          ? [
              {
                osmRelationId: element.id,
                name: element.tags.name ?? String(element.id),
                inseeCode: element.tags["ref:INSEE"] ?? null,
                countryCode: communeCountry(
                  element.tags["ref:INSEE"],
                  element.center ? [element.center.lon, element.center.lat] : null,
                ),
              },
            ]
          : [],
      );
    },
    async fetchDuplicateFootwayIds(box) {
      const response = identityResponseSchema.parse(await query(buildDuplicateFootwaysQuery(box)));
      return response.elements.flatMap((element) => (element.type === "way" ? [element.id] : []));
    },
    async fetchStreetsInBox(box, highways) {
      return toAreaStreets(cityFetchResponseSchema.parse(await query(buildStreetsInBoxQuery(box, highways))));
    },
    async fetchPlaces(osmRelationId) {
      const response = catalogFetchResponseSchema.parse(await query(buildPlacesQuery(osmRelationId)));
      return response.elements.flatMap((element) => toPlaceShape(element) ?? []);
    },
    async fetchAdminCitiesInRegion(regionRelationId) {
      // Île-de-France: one Overpass call per département keeps geometries complete.
      const departmentCodes =
        regionRelationId === ILE_DE_FRANCE_RELATION_ID ? ILE_DE_FRANCE_DEPARTMENT_INSEE_CODES : null;

      if (!departmentCodes) {
        const response = catalogFetchResponseSchema.parse(await query(buildAdminCitiesInRegionQuery(regionRelationId)));
        return response.elements.flatMap((element) => {
          const city = toCatalogBoundary(element);
          return city ? [city] : [];
        });
      }

      const byId = new Map<number, CatalogCityBoundary>();
      for (const inseeCode of departmentCodes) {
        const response = catalogFetchResponseSchema.parse(await query(buildAdminCitiesInDepartmentQuery(inseeCode)));
        for (const element of response.elements) {
          const city = toCatalogBoundary(element);
          if (city) byId.set(city.osmRelationId, city);
        }
        // Be polite between department queries on the public Overpass instance.
        await wait(2_000);
      }
      return [...byId.values()];
    },
  };
}
