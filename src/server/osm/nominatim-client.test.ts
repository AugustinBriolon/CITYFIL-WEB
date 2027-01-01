import { describe, expect, it, vi } from "vitest";

import { createNominatimClient } from "./nominatim-client";

describe("createNominatimClient", () => {
  it("requests extratags and returns a supported administrative relation", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        osm_type: "relation",
        osm_id: 7444,
        address: { city: "Colombes" },
        extratags: { admin_level: "8" },
      }),
    );

    const client = createNominatimClient({
      fetch: fetchImpl,
      wait: async () => {},
    });

    await expect(client.reverseGeocode(48.92, 2.25)).resolves.toEqual({
      kind: "hit",
      result: {
        name: "Colombes",
        osmRelationId: 7444,
        adminLevel: 8,
      },
    });

    const requestUrl = fetchImpl.mock.calls.at(0)?.at(0);
    expect(String(requestUrl)).toContain("extratags=1");
  });

  it.each([
    ["Hermance", { village: "Hermance" }],
    ["Lancieux", { village: "Lancieux", municipality: "Dinan", county: "Côtes-d'Armor" }],
  ])("names a village after itself, never its département: %s", async (name, address) => {
    const answer = { osm_type: "relation", osm_id: 1, name, address, extratags: { admin_level: "8" } };
    const client = createNominatimClient({ fetch: async () => Response.json(answer), wait: async () => {} });

    await expect(client.reverseGeocode(46.3, 6.24)).resolves.toMatchObject({ kind: "hit", result: { name } });
  });

  it("asks for the commune's outline and returns its rings", async () => {
    const ring = [
      [2.24, 48.9],
      [2.27, 48.9],
      [2.27, 48.93],
      [2.24, 48.9],
    ];
    const island = [
      [2.3, 48.9],
      [2.31, 48.9],
      [2.31, 48.91],
      [2.3, 48.9],
    ];
    const fetchImpl = vi.fn(async () =>
      Response.json({
        osm_type: "relation",
        osm_id: 91738,
        address: { city: "Colombes" },
        extratags: { admin_level: "8" },
        geojson: { type: "MultiPolygon", coordinates: [[ring], [island]] },
      }),
    );
    const client = createNominatimClient({ fetch: fetchImpl, wait: async () => {} });

    await expect(client.reverseGeocode(48.92, 2.25)).resolves.toEqual({
      kind: "hit",
      result: { name: "Colombes", osmRelationId: 91738, adminLevel: 8, boundaryLines: [ring, island] },
    });
    expect(String(fetchImpl.mock.calls.at(0)?.at(0))).toContain("polygon_geojson=1");
  });

  it("still names the commune when its outline is missing or is not an area", async () => {
    const client = createNominatimClient({
      fetch: vi.fn(async () =>
        Response.json({
          osm_type: "relation",
          osm_id: 91738,
          address: { city: "Colombes" },
          extratags: { admin_level: "8" },
          geojson: { type: "Point", coordinates: [2.25, 48.92] },
        }),
      ),
      wait: async () => {},
    });

    await expect(client.reverseGeocode(48.92, 2.25)).resolves.toEqual({
      kind: "hit",
      result: { name: "Colombes", osmRelationId: 91738, adminLevel: 8, boundaryLines: undefined },
    });
  });

  it("returns miss for départements and other non-commune admin levels", async () => {
    const client = createNominatimClient({
      fetch: vi.fn(async () =>
        Response.json({
          osm_type: "relation",
          osm_id: 7_437,
          address: { county: "Hauts-de-Seine", country_code: "fr" },
          extratags: { admin_level: "6" },
        }),
      ),
      wait: async () => {},
    });

    await expect(client.reverseGeocode(48.92, 2.25)).resolves.toEqual({ kind: "miss" });
  });

  it("returns retryable on 5xx so cells are not permanently blacklisted", async () => {
    const client = createNominatimClient({
      fetch: vi.fn(async () => new Response("upstream", { status: 503 })),
      wait: async () => {},
    });

    await expect(client.reverseGeocode(48.92, 2.25)).resolves.toEqual({ kind: "retryable" });
  });

  it("returns retryable on network failure", async () => {
    const client = createNominatimClient({
      fetch: vi.fn(async () => {
        throw new Error("network down");
      }),
      wait: async () => {},
    });

    await expect(client.reverseGeocode(48.92, 2.25)).resolves.toEqual({ kind: "retryable" });
  });

  it("resolves a sub-commune place (Dutch woonplaats) to its enclosing admin_level 8 commune", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("/details")
        ? Response.json({
            address: [
              { osm_type: "R", osm_id: 271110, localname: "Amsterdam", admin_level: 10 },
              { osm_type: "R", osm_id: 47811, localname: "Amsterdam", admin_level: 8 },
              { osm_type: "R", osm_id: 47654, localname: "Noord-Holland", admin_level: 4 },
              { osm_type: null, osm_id: null, localname: "nl", admin_level: null },
            ],
          })
        : Response.json({
            osm_type: "relation",
            osm_id: 271110,
            address: { city: "Amsterdam" },
            extratags: { admin_level: "10" },
          }),
    );
    const client = createNominatimClient({ fetch: fetchImpl, wait: async () => {} });

    await expect(client.reverseGeocode(52.34, 4.9)).resolves.toEqual({
      kind: "hit",
      result: { name: "Amsterdam", osmRelationId: 47811, adminLevel: 8 },
    });
    expect(String(fetchImpl.mock.calls.at(1)?.at(0))).toContain("/details?osmtype=R&osmid=271110");
  });

  describe("where no admin_level 8 commune exists", () => {
    const box = ["53.29", "53.41", "-6.45", "-6.04"];
    const dublin = {
      osm_type: "relation",
      osm_id: 1109531,
      name: "Dublin",
      addresstype: "city",
      address: { city: "Dublin", country_code: "ie" },
      extratags: { admin_level: "7" },
      boundingbox: box,
    };
    const county = { osm_type: "R", osm_id: 282800, localname: "County Dublin", admin_level: 6 };

    function locate(answers: { reverse: unknown; wider?: unknown; details: unknown[]; lookup?: unknown }) {
      const fetchImpl = async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("/details")) return Response.json({ address: answers.details });
        if (url.includes("/lookup")) return Response.json([answers.lookup]);
        return Response.json(url.includes("zoom=8") ? answers.wider : answers.reverse);
      };
      return createNominatimClient({ fetch: fetchImpl, wait: async () => {} }).reverseGeocode(53.35, -6.26);
    }

    it("takes the city itself, not the county around it (Dublin)", async () => {
      const details = [county, { osm_type: "R", osm_id: 1109531, localname: "Dublin", admin_level: 7 }];
      await expect(locate({ reverse: dublin, details, lookup: dublin })).resolves.toMatchObject({
        kind: "hit",
        result: { name: "Dublin", osmRelationId: 1109531, adminLevel: 7 },
      });
    });

    it("finds the municipality around a place that is only a point (Stockholm)", async () => {
      const kommun = { ...dublin, osm_id: 398021, name: "Stockholms kommun", addresstype: "municipality" };
      const reverse = { osm_type: "node", osm_id: 25929985, name: "Stockholm", address: { country_code: "se" } };
      const details = [{ osm_type: "R", osm_id: 398021, localname: "Stockholms kommun", admin_level: 7 }];
      await expect(locate({ reverse, details, lookup: kommun })).resolves.toMatchObject({
        kind: "hit",
        result: { osmRelationId: 398021 },
      });
    });

    it("looks wider when the place comes without its hierarchy (Taipei)", async () => {
      const taipei = { ...dublin, osm_id: 1293250, name: "臺北市", extratags: { admin_level: "4" } };
      const reverse = { osm_type: "relation", osm_id: 17835999, address: { country_code: "tw" } };
      await expect(locate({ reverse, wider: taipei, details: [] })).resolves.toMatchObject({
        kind: "hit",
        result: { osmRelationId: 1293250, adminLevel: 4 },
      });
    });

    it.each([
      ["a county", { addresstype: "county" }],
      ["a city too large to import", { boundingbox: ["39.4", "41.1", "115.4", "117.5"] }],
    ])("takes no %s", async (_, change) => {
      await expect(locate({ reverse: dublin, details: [county], lookup: { ...dublin, ...change } })).resolves.toEqual({
        kind: "miss",
      });
    });
  });

  it("returns miss when no admin_level 8 commune encloses the place", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("/details")
        ? Response.json({ address: [{ osm_type: "R", osm_id: 47654, localname: "Noord-Holland", admin_level: 4 }] })
        : Response.json({ osm_type: "node", osm_id: 12, address: { town: "Somewhere" } }),
    );
    const client = createNominatimClient({ fetch: fetchImpl, wait: async () => {} });

    await expect(client.reverseGeocode(52.34, 4.9)).resolves.toEqual({ kind: "miss" });
  });

  it("returns retryable when the commune lookup hits an upstream error", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("/details")
        ? new Response("upstream", { status: 503 })
        : Response.json({ osm_type: "relation", osm_id: 271110, address: {}, extratags: { admin_level: "10" } }),
    );
    const client = createNominatimClient({ fetch: fetchImpl, wait: async () => {} });

    await expect(client.reverseGeocode(52.34, 4.9)).resolves.toEqual({ kind: "retryable" });
  });
});
