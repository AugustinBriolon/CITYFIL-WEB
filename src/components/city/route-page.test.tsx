import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { CityRouteData } from "@/server/cities/public-city-pages";

import { RoutePage } from "./route-page";
import { frenchSpacing } from "@/lib/typography/french-spacing";

const data: CityRouteData = {
  city: {
    areaId: 91738,
    slug: "colombes",
    name: "Colombes",
    inseeCode: "92025",
    countryCode: "FR",
    streetLengthMeters: 110_700,
    streetCount: 402,
    updatedAt: "2026-12-09T09:00:00.000Z",
    department: { code: "92", name: "Hauts-de-Seine", slug: "hauts-de-seine-92" },
    indexable: true,
  },
  kilometres: 10,
  start: { lng: 2.25, lat: 48.92, streetName: "Rue Saint-Denis" },
  loop: {
    coordinates: [
      [2.25, 48.92],
      [2.26, 48.93],
    ],
    pathMeters: 10_240,
    streetNames: ["Rue Saint-Denis", "Rue Gabriel Péri"],
  },
};

describe("RoutePage", () => {
  it("states the loop, its start and its streets, with the GPX to download", () => {
    render(<RoutePage data={data} webAppHref="/plan" />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Parcours running de 10 km à Colombes");
    expect(screen.getAllByText(/10,2 km \(départ : Rue Saint-Denis\)/).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /Télécharger le GPX/ })).toHaveAttribute(
      "href",
      "/fr/courir/colombes/parcours-10-km/trace.gpx",
    );
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(
      expect.arrayContaining(["Rue Saint-Denis", "Rue Gabriel Péri"]),
    );
  });

  it("links the other distances and the city", () => {
    render(<RoutePage data={data} webAppHref="/plan" />);
    expect(screen.getByRole("link", { name: frenchSpacing("Parcours de 5 km") })).toHaveAttribute(
      "href",
      "/fr/courir/colombes/parcours-5-km",
    );
    expect(screen.queryByRole("link", { name: frenchSpacing("Parcours de 10 km") })).toBeNull();
  });
});
