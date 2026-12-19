import { gunzipSync, gzipSync } from "node:zlib";

import { describe, expect, it, vi } from "vitest";

import { forAll } from "@tests/property";

import { tileBox, type AreaStreet, type TileBox } from "@/server/repositories/area-repository";

import {
  cellsCovering,
  createStreetCellStore,
  decodeStreetCell,
  encodeStreetCell,
  streetCellKey,
  withStreetCells,
  type StreetCellRow,
} from "./street-cells";

/** A bucket holding the given cells. */
function bucketOf(cells: Record<string, StreetCellRow[]>) {
  const get = vi.fn(async (key: string) => {
    const rows = cells[key];
    if (!rows) return null;
    const bytes = encodeStreetCell(rows);
    return { arrayBuffer: async () => new Uint8Array(bytes).buffer };
  });
  return { get };
}

const way = (id: number, coordinates: [number, number][], highway = "residential"): StreetCellRow => [
  id,
  `Rue ${id}`,
  highway,
  coordinates,
];

describe("street cells", () => {
  it("gives back exactly the positions OSM stores, to the 7th decimal", () => {
    forAll(
      300,
      (random) =>
        Array.from({ length: random.int(1, 20) }, (_, index): StreetCellRow => [
          random.int(1, 2 ** 40),
          index % 3 === 0 ? null : `Rue ${index}`,
          "footway",
          Array.from({ length: random.int(2, 30) }, (): [number, number] => [
            random.int(-1_800_000_000, 1_800_000_000) / 1e7,
            random.int(-900_000_000, 900_000_000) / 1e7,
          ]),
        ]),
      (rows) => expect(decodeStreetCell(encodeStreetCell(rows))).toEqual([...rows].sort((a, b) => a[0] - b[0])),
    );
  });

  it("refuses a cell that is not what the builder writes", () => {
    const cell = gunzipSync(
      encodeStreetCell([
        way(1, [
          [2.3, 48.8],
          [2.31, 48.81],
        ]),
      ]),
    );
    const broken = (bytes: Uint8Array) => () => decodeStreetCell(gzipSync(bytes));
    expect(broken(cell.subarray(0, cell.length - 1))).toThrow("Malformed");
    expect(broken(Uint8Array.from([...cell, 0]))).toThrow("Malformed");
    expect(broken(Uint8Array.from([0, 0, 255, 255, 255, 255, 15]))).toThrow("Malformed");
    expect(broken(Uint8Array.from([255, 255, 255, 255, 255, 255, 255, 255, 1]))).toThrow("Malformed");
    expect(decodeStreetCell(encodeStreetCell([]))).toEqual([]);
  });

  it("covers a box with the cells it reaches into, not the ones it only touches", () => {
    expect(cellsCovering(tileBox(23, 488, 0.1))).toEqual([{ x: 23, y: 488 }]);
    expect(cellsCovering({ west: 2.25, south: 48.85, east: 2.35, north: 48.86 })).toEqual([
      { x: 22, y: 488 },
      { x: 23, y: 488 },
    ]);
    expect(cellsCovering({ west: -0.05, south: -0.05, east: 0.05, north: 0.05 })).toHaveLength(4);
  });

  it("answers a box from its cells, each way once, with what counts for coverage", async () => {
    const shared = way(1, [
      [2.29, 48.85],
      [2.31, 48.85],
    ]);
    const bucket = bucketOf({
      [streetCellKey(22, 488)]: [shared],
      [streetCellKey(23, 488)]: [
        shared,
        way(
          2,
          [
            [2.32, 48.85],
            [2.33, 48.86],
          ],
          "steps",
        ),
      ],
    });

    const streets = await createStreetCellStore(bucket).fetchStreetsInBox({
      west: 2.25,
      south: 48.85,
      east: 2.35,
      north: 48.86,
    });

    expect(streets?.map((street) => [street.osmWayId, street.countsForCoverage])).toEqual([
      [1, true],
      [2, false],
    ]);
  });

  it("has no answer for a box with a cell never built", async () => {
    const bucket = bucketOf({ [streetCellKey(22, 488)]: [] });
    expect(
      await createStreetCellStore(bucket).fetchStreetsInBox({ west: 2.25, south: 48.85, east: 2.35, north: 48.86 }),
    ).toBeNull();
  });

  it("asks Overpass for a box the cells cannot answer, and only then", async () => {
    const fromOverpass: AreaStreet[] = [{ osmWayId: 9, name: null, highway: "residential", coordinates: [] }];
    const overpass = { fetchStreetsInBox: vi.fn<(box: TileBox) => Promise<AreaStreet[]>>(async () => fromOverpass) };
    const built = tileBox(23, 488, 0.1);
    const source = withStreetCells(overpass, {
      fetchStreetsInBox: async (box) => {
        if (box === built) return [];
        if (box.west > 10) throw new Error("bucket down");
        return null;
      },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    expect(await source.fetchStreetsInBox(built)).toEqual([]);
    expect(overpass.fetchStreetsInBox).not.toHaveBeenCalled();
    expect(await source.fetchStreetsInBox(tileBox(22, 488, 0.1))).toBe(fromOverpass);
    expect(await source.fetchStreetsInBox(tileBox(200, 488, 0.1))).toBe(fromOverpass);
    expect(overpass.fetchStreetsInBox).toHaveBeenCalledTimes(2);
    expect(info.mock.calls.map(([line]) => String(line).slice(0, "Street cells read".length))).toEqual([
      "Street cells read",
      "Street cells miss",
      "Street cells miss",
    ]);
    warn.mockRestore();
    info.mockRestore();
  });
});
