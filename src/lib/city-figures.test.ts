import { describe, expect, it } from "vitest";

import { cityFiguresDate, cityStreetKilometersList } from "./city-figures";

describe("city figures", () => {
  it("lists street kilometres with each language's own number format", () => {
    expect(cityStreetKilometersList("en")).toMatch(/^Paris \(1,531 km of streets\), Marseille \(1,535 km\)/);
    expect(cityStreetKilometersList("en")).toMatch(/, and Rotterdam \(2,069 km\)$/);
    expect(cityStreetKilometersList("fr")).toMatch(/ et Rotterdam \(2\s069 km\)$/);
    // French groups thousands with a narrow no-break space.
    expect(cityStreetKilometersList("fr")).toMatch(/^Paris \(1\s531 km de rues\), Marseille \(1\s535 km\)/);
  });

  it("dates the figures in the reader's language", () => {
    expect(cityFiguresDate("en")).toBe("13 December 2026");
    expect(cityFiguresDate("fr")).toBe("13 décembre 2026");
  });
});
