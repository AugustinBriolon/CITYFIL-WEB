import { describe, expect, it } from "vitest";

import { placesToShow, type CityPlace } from "./city-places";

const place = (kind: CityPlace["kind"], name: string, pathMeters: number): CityPlace => ({
  kind,
  name,
  pathMeters,
  areaSquareMeters: kind === "water" ? null : 10_000,
});

describe("placesToShow", () => {
  it("names the parks with the most paths first, then the watersides", () => {
    const shown = placesToShow([
      place("water", "La Seine", 2600),
      place("park", "Petit parc", 400),
      place("forest", "Bois", 3000),
      place("park", "Grand parc", 4200),
    ]);
    expect(shown.map(({ name }) => name)).toEqual(["Grand parc", "Bois", "Petit parc", "La Seine"]);
  });

  it("leaves out a square too small to run in and a waterway with no path along it", () => {
    expect(placesToShow([place("park", "Square", 120), place("water", "Ru", 200)])).toEqual([]);
  });

  it("keeps six parks and three watersides at most", () => {
    const many = [
      ...Array.from({ length: 9 }, (_, index) => place("park", `Parc ${index}`, 1000 + index)),
      ...Array.from({ length: 5 }, (_, index) => place("water", `Canal ${index}`, 1000 + index)),
    ];
    const shown = placesToShow(many);
    expect(shown.filter(({ kind }) => kind === "park")).toHaveLength(6);
    expect(shown.filter(({ kind }) => kind === "water")).toHaveLength(3);
    expect(shown[0]?.name).toBe("Parc 8");
  });
});
