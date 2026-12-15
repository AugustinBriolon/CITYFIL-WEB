import polyline from "@mapbox/polyline";
import { describe, expect, it } from "vitest";

import type { CityStreet } from "./city-street-files";
import { toPlanStreets } from "./plan-streets";

const CITY = 91738;
const street = (id: number, over: Partial<CityStreet> = {}): CityStreet => ({
  id,
  areaId: CITY,
  osmWayId: id * 10,
  path: polyline.encode(
    [
      [48.92, 2.25],
      [48.921, 2.2515 + id / 1000],
    ],
    6,
  ),
  lengthMeters: 120,
  countsForCoverage: true,
  name: "Rue Longue",
  ...over,
});
const never = () => false;

describe("toPlanStreets", () => {
  it("draws each street from its own points, as [lng, lat]", () => {
    const planned = toPlanStreets([street(1), street(2)], CITY, never, never);

    expect(planned.map(({ id, coordinates }) => [id, coordinates])).toEqual([
      [
        1,
        [
          [2.25, 48.92],
          [2.2525, 48.921],
        ],
      ],
      [
        2,
        [
          [2.25, 48.92],
          [2.2535, 48.921],
        ],
      ],
    ]);
  });

  it("leaves to run only the city's own streets not run yet", () => {
    const neighbour = street(3, { areaId: 91775 });
    const connector = street(4, { countsForCoverage: false });
    const planned = toPlanStreets([street(1), street(2), neighbour, connector], CITY, ({ id }) => id === 2, never);

    expect(planned.filter(({ covered }) => !covered).map(({ id }) => id)).toEqual([1]);
    expect(planned.filter(({ countsForCoverage }) => countsForCoverage).map(({ id }) => id)).toEqual([1, 2]);
  });

  it("leaves out reported streets and those without a line", () => {
    const point = street(2, { path: polyline.encode([[48.92, 2.25]], 6) });
    const planned = toPlanStreets([street(1), point, street(3)], CITY, never, ({ osmWayId }) => osmWayId === 30);

    expect(planned.map(({ id }) => id)).toEqual([1]);
  });
});
