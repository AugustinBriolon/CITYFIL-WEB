import { describe, expect, it, vi } from "vitest";

import {
  buildAdminCitiesInDepartmentQuery,
  buildCommunesQuery,
  buildDuplicateFootwaysQuery,
  buildIdentitiesQuery,
  parsePopulation,
  buildAdminCitiesInRegionQuery,
  buildCityQuery,
  buildPlacesQuery,
  buildStreetsInBoxQuery,
  toPlaceShape,
  createOverpassClient,
  SLOTS_PER_INSTANCE,
} from "./overpass-client";

const cityResponse = {
  elements: [
    {
      type: "relation",
      id: 91775,
      tags: { boundary: "administrative", admin_level: "8", name: "La Garenne-Colombes", "ref:INSEE": "92035" },
      members: [
        { type: "node", role: "admin_centre" },
        {
          type: "way",
          role: "outer",
          geometry: [
            { lat: 48.9, lon: 2.23 },
            { lat: 48.91, lon: 2.26 },
          ],
        },
      ],
    },
    {
      type: "way",
      id: 12,
      tags: { highway: "residential", name: "Rue Voltaire" },
      geometry: [
        { lat: 48.905, lon: 2.24 },
        { lat: 48.906, lon: 2.25 },
      ],
    },
    { type: "way", id: 13, tags: { highway: "residential" }, geometry: [{ lat: 48.9, lon: 2.24 }] },
  ],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function setup(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  const wait = vi.fn<(milliseconds: number) => Promise<void>>().mockResolvedValue(undefined);
  return {
    client: createOverpassClient({ fetch: fetchMock, wait, endpoints: ["https://one.example"] }),
    fetchMock,
    wait,
  };
}

describe("buildCityQuery", () => {
  it("selects the relation and only runnable public streets inside it", () => {
    const query = buildCityQuery(91775);

    expect(query).toContain("rel(id:91775)");
    expect(query).toContain(
      '["highway"~"^(primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|footway|path|steps|track|road)$"]',
    );
    expect(query).toContain('["access"!~"^(private|no)$"]');
    expect(query).toContain('["footway"!~"^(sidewalk|crossing)$"]');
  });
});

describe("communes", () => {
  it("asks a département's communes for their tags only", () => {
    const query = buildCommunesQuery("92");
    expect(query).toContain('area["ref:INSEE"="92"]["admin_level"="6"];');
    expect(query).not.toContain("~");
    expect(query).toContain('["admin_level"="8"]');
    expect(query).toContain("out tags;");
  });

  it("asks for both halves of the Rhône", () => {
    expect(buildCommunesQuery("69")).toContain('area["ref:INSEE"="69D"]["admin_level"="6"];area["ref:INSEE"="69M"]');
  });

  it("reads populations written with or without spaces", () => {
    expect(parsePopulation("86 534")).toBe(86534);
    expect(parsePopulation("29028")).toBe(29028);
    expect(parsePopulation("environ 3000")).toBeNull();
    expect(parsePopulation(undefined)).toBeNull();
  });
});

describe("buildDuplicateFootwaysQuery", () => {
  it("asks for the ids of sidewalk and crossing ways in the box, nothing else", () => {
    const query = buildDuplicateFootwaysQuery({ west: 2.2, south: 48.9, east: 2.3, north: 48.95 });
    expect(query).toContain("[bbox:48.9,2.2,48.95,2.3]");
    expect(query).toContain('["footway"~"^(sidewalk|crossing)$"]');
    expect(query).toContain("out ids");
    expect(query).not.toContain("geom");
  });
});

describe("buildIdentitiesQuery", () => {
  it("asks for tags and a centre only, for every relation at once", () => {
    const query = buildIdentitiesQuery([91738, 91775]);
    expect(query).toContain("rel(id:91738,91775)");
    expect(query).toContain("out tags center");
    expect(query).not.toContain("geom");
  });
});

describe("buildAdminCitiesInDepartmentQuery", () => {
  it("scopes admin_level 8 communes to one INSEE department", () => {
    const query = buildAdminCitiesInDepartmentQuery("92");
    expect(query).toContain('["ref:INSEE"="92"]');
    expect(query).toContain('["admin_level"="6"]');
    expect(query).toContain('["admin_level"="8"]');
    expect(query).not.toContain("highway");
  });
});

describe("buildAdminCitiesInRegionQuery", () => {
  it("selects admin_level 8 boundaries inside the region", () => {
    const query = buildAdminCitiesInRegionQuery(8649);
    expect(query).toContain("rel(id:8649)");
    expect(query).toContain('["admin_level"="8"]');
    expect(query).not.toContain("highway");
  });
});

describe("createOverpassClient", () => {
  it("lists a département's communes with their population", async () => {
    const { client } = setup(
      jsonResponse({
        elements: [
          { type: "relation", id: 91738, tags: { name: "Colombes", "ref:INSEE": "92025", population: "86534" } },
          { type: "relation", id: 1, tags: { name: "Sans population" } },
        ],
      }),
    );
    await expect(client.fetchCommunes("92")).resolves.toEqual([
      { osmRelationId: 91738, name: "Colombes", inseeCode: "92025", population: 86534 },
      { osmRelationId: 1, name: "Sans population", inseeCode: null, population: null },
    ]);
    await expect(client.fetchCommunes('92"];rel(1);out;')).rejects.toThrow("Not a département code");
  });

  it("reads many cities' INSEE code and country from one light answer", async () => {
    const { client } = setup(
      jsonResponse({
        elements: [
          {
            type: "relation",
            id: 91775,
            tags: { name: "La Garenne-Colombes", "ref:INSEE": "92035" },
            center: { lat: 48.906, lon: 2.245 },
          },
          { type: "relation", id: 47811, tags: { name: "Amsterdam" }, center: { lat: 52.37, lon: 4.89 } },
        ],
      }),
    );

    await expect(client.fetchIdentities([91775, 47811])).resolves.toEqual([
      { osmRelationId: 91775, name: "La Garenne-Colombes", inseeCode: "92035", countryCode: "FR" },
      { osmRelationId: 47811, name: "Amsterdam", inseeCode: null, countryCode: "NL" },
    ]);
  });

  it("maps the boundary and streets to [longitude, latitude] lines", async () => {
    const { client, fetchMock } = setup(jsonResponse(cityResponse));

    await expect(client.fetchCity(91775)).resolves.toEqual({
      osmRelationId: 91775,
      name: "La Garenne-Colombes",
      adminLevel: 8,
      boundaryLines: [
        [
          [2.23, 48.9],
          [2.26, 48.91],
        ],
      ],
      inseeCode: "92035",
      countryCode: "FR",
      streets: [
        {
          osmWayId: 12,
          name: "Rue Voltaire",
          highway: "residential",
          countsForCoverage: true,
          coordinates: [
            [2.24, 48.905],
            [2.25, 48.906],
          ],
        },
      ],
    });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.headers).toEqual({ "User-Agent": "Cityfil/0.1 (+https://cityfil.run)" });
  });

  it.each([
    // Strasbourg's outline starts in Kehl, on the other bank of the Rhine.
    {
      commune: "a French commune by its INSEE code",
      tags: { "ref:INSEE": "67482" },
      startsIn: [7.9, 48.57],
      countryCode: "FR",
    },
    { commune: "a foreign commune by its middle", tags: {}, startsIn: [7.7, 48.57], countryCode: "DE" },
  ])("finds the country of $commune, not by where its outline starts", async ({ tags, startsIn, countryCode }) => {
    const [relation, ...streets] = cityResponse.elements;
    const border = {
      ...relation!,
      tags: { name: "Border", boundary: "administrative", admin_level: "8", ...tags },
      members: [
        {
          type: "way",
          role: "outer",
          geometry: [
            { lon: startsIn[0], lat: startsIn[1] },
            { lon: 8.4, lat: 48.5 },
          ],
        },
      ],
    };
    const { client } = setup(jsonResponse({ elements: [border, ...streets] }));

    await expect(client.fetchCity(91775)).resolves.toMatchObject({ countryCode });
  });

  it("retries when the public instance is overloaded", async () => {
    const { client, wait } = setup(new Response("busy", { status: 504 }), jsonResponse(cityResponse));

    await expect(client.fetchCity(91775)).resolves.toMatchObject({ name: "La Garenne-Colombes" });
    expect(wait).toHaveBeenCalledOnce();
  });

  it("gives up on other errors and on relations that are not administrative boundaries", async () => {
    await expect(setup(new Response("bad", { status: 400 })).client.fetchCity(1)).rejects.toThrow(
      "Overpass request failed: 400",
    );

    const notACity = { elements: [{ ...cityResponse.elements[0], tags: { type: "route" } }] };
    await expect(setup(jsonResponse(notACity)).client.fetchCity(91775)).rejects.toThrow(
      "OSM relation 91775 is not an administrative boundary",
    );
  });

  it("seeds catalog cities per IDF department and skips relations without members", async () => {
    const departmentPayload = {
      elements: [
        {
          type: "relation",
          id: 91738,
          tags: { boundary: "administrative", admin_level: "8", name: "Colombes" },
          members: [
            {
              type: "way",
              role: "outer",
              geometry: [
                { lat: 48.9, lon: 2.23 },
                { lat: 48.91, lon: 2.26 },
              ],
            },
          ],
        },
        {
          type: "relation",
          id: 999,
          tags: { boundary: "administrative", admin_level: "8", name: "Incomplete" },
          // Overpass sometimes omits members on large/truncated responses.
        },
      ],
    };

    const { client, fetchMock } = setup(...Array.from({ length: 8 }, () => jsonResponse(departmentPayload)));

    const cities = await client.fetchAdminCitiesInRegion(8649);
    expect(cities).toEqual([
      {
        osmRelationId: 91738,
        name: "Colombes",
        adminLevel: 8,
        boundaryLines: [
          [
            [2.23, 48.9],
            [2.26, 48.91],
          ],
        ],
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });
});

describe("tiled fetches", () => {
  it("asks for the streets of one box with the city import's street filter", () => {
    const query = buildStreetsInBoxQuery({ west: 4.88, south: 52.32, east: 4.92, north: 52.36 });
    expect(query).toContain("[bbox:52.32,4.88,52.36,4.92]");
    expect(buildCityQuery(1)).toContain(query.split("\n")[1]!.replace(/^way/, "").replace(/;$/, ""));
  });

  it("returns the boundary alone, and the streets of a box alone", async () => {
    const client = createOverpassClient({
      fetch: vi.fn(async () => Response.json(cityResponse)),
      wait: async () => {},
    });

    const boundary = await client.fetchBoundary(91775);
    expect(boundary).toMatchObject({ osmRelationId: 91775, name: "La Garenne-Colombes", adminLevel: 8 });
    expect(boundary).not.toHaveProperty("streets");

    const streets = await client.fetchStreetsInBox({ west: 2.2, south: 48.9, east: 2.24, north: 48.94 });
    expect(streets.length).toBeGreaterThan(0);
    expect(streets[0]).toHaveProperty("osmWayId");
  });
});

describe("instance fallback", () => {
  const endpoints = ["https://one.example", "https://two.example"];

  it("moves to the next instance at once when one is busy, and stays there", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("busy", { status: 429 }))
      .mockImplementation(async () => Response.json(cityResponse));
    const wait = vi.fn(async () => {});
    const client = createOverpassClient({ fetch: fetchMock, wait, endpoints });

    await client.fetchBoundary(91775);
    await client.fetchBoundary(91775);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([endpoints[0], endpoints[1], endpoints[1]]);
    expect(wait).not.toHaveBeenCalled();
  });

  it("keeps two requests at most open on an instance, across clients, and waits for it rather than another", async () => {
    const open = new Map<string, number>();
    let most = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const host = String(url);
      open.set(host, (open.get(host) ?? 0) + 1);
      most = Math.max(most, open.get(host)!);
      await held;
      open.set(host, open.get(host)! - 1);
      return Response.json({ elements: [] });
    });
    const box = { west: 2, south: 48, east: 2.1, north: 48.1 };
    const first = createOverpassClient({ fetch: fetchMock, endpoints });
    const second = createOverpassClient({ fetch: fetchMock, endpoints });

    const answers = [1, 2, 3].flatMap(() => [first.fetchStreetsInBox(box), second.fetchStreetsInBox(box)]);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(SLOTS_PER_INSTANCE));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fetchMock).toHaveBeenCalledTimes(SLOTS_PER_INSTANCE);
    release();
    await Promise.all(answers);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(Array(6).fill(endpoints[0]));
    expect(most).toBe(SLOTS_PER_INSTANCE);
  });

  it.each([403, 405])("asks the next instance when one refuses us with %i", async (status) => {
    const { client } = setup(new Response("no", { status }), jsonResponse(cityResponse));
    await expect(client.fetchCity(91775)).resolves.toMatchObject({ name: "La Garenne-Colombes" });
  });

  it("treats a network failure and an unreadable answer as a busy instance", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockResolvedValueOnce(new Response("<html>busy</html>"))
      .mockImplementation(async () => Response.json(cityResponse));
    const wait = vi.fn(async () => {});
    const client = createOverpassClient({ fetch: fetchMock, wait, endpoints });

    await expect(client.fetchBoundary(91775)).resolves.toMatchObject({ name: "La Garenne-Colombes" });
    expect(wait).toHaveBeenCalledOnce();
  });

  it("asks the next instance when a city comes back without a street or cut short", async () => {
    const boundaryOnly = { elements: cityResponse.elements.filter((element) => element.type !== "way") };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(boundaryOnly))
      .mockResolvedValueOnce(Response.json({ ...cityResponse, remark: "runtime error: Query timed out" }))
      .mockImplementation(async () => Response.json(cityResponse));
    const client = createOverpassClient({ fetch: fetchMock, wait: async () => {}, endpoints });

    const city = await client.fetchCity(91775);

    expect(city.streets.length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("refuses a city no instance gives a street for", async () => {
    const boundaryOnly = { elements: cityResponse.elements.filter((element) => element.type !== "way") };
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(boundaryOnly));
    const client = createOverpassClient({ fetch: fetchMock, wait: async () => {}, endpoints });

    await expect(client.fetchCity(91775)).rejects.toThrow("Overpass request failed: incomplete answer");
  });

  it("gives up after every instance refused twice", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("busy", { status: 504 }));
    const client = createOverpassClient({ fetch: fetchMock, wait: async () => {}, endpoints });

    await expect(client.fetchBoundary(91775)).rejects.toThrow("Overpass request failed: 504");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe("places", () => {
  it("asks for the named, public parks, woods and waterways of the city", () => {
    const query = buildPlacesQuery(91738);
    expect(query).toContain("rel(id:91738)->.city;");
    expect(query).toContain('["leisure"~"^(park|garden|nature_reserve)$"]["name"]["access"!~"^(private|no)$"]');
    expect(query).toContain('way(area.cityArea)["waterway"~"^(river|canal)$"]["name"]');
    expect(query).toContain("out tags geom;");
  });

  it("reads a park from its ring, a multipolygon from its outer rings, a river from its line", () => {
    const ring = [
      { lat: 48, lon: 2 },
      { lat: 48, lon: 2.001 },
      { lat: 48.001, lon: 2 },
      { lat: 48, lon: 2 },
    ];
    expect(toPlaceShape({ type: "way", id: 1, tags: { leisure: "park", name: "Parc" }, geometry: ring })).toEqual({
      kind: "park",
      name: "Parc",
      lines: [
        [
          [2, 48],
          [2.001, 48],
          [2, 48.001],
          [2, 48],
        ],
      ],
    });
    const wood = toPlaceShape({
      type: "relation",
      id: 2,
      tags: { natural: "wood", name: "Bois" },
      members: [
        { type: "way", role: "outer", geometry: ring },
        { type: "way", role: "inner", geometry: ring },
        { type: "node", role: "" },
      ],
    });
    expect(wood?.kind).toBe("forest");
    expect(wood?.lines).toHaveLength(1);
    expect(
      toPlaceShape({ type: "way", id: 3, tags: { waterway: "river", name: "La Seine" }, geometry: ring })?.kind,
    ).toBe("water");
  });

  it("drops a place with no name or nothing drawn", () => {
    expect(toPlaceShape({ type: "way", id: 1, tags: { leisure: "park" }, geometry: [] })).toBeNull();
    expect(toPlaceShape({ type: "relation", id: 2, tags: { leisure: "park", name: "Parc" } })).toBeNull();
  });
});
