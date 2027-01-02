import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { CityRoutePageData } from "@/server/cities/public-city-pages";

import { RoutePage } from "./route-page";
import { frenchSpacing } from "@/lib/typography/french-spacing";

const data: CityRoutePageData = {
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
  climb: { climbMeters: 42, lowestMeters: 27, highestMeters: 61 },
  neighbours: [{ slug: "le-pecq", name: "Le Pecq" }],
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

  it("says how hilly and how long the loop is, and credits the heights", () => {
    const { container, rerender } = render(<RoutePage data={data} webAppHref="/plan" />);
    const text = () => container.textContent?.replace(/\s/g, " ");
    expect(text()).toContain("Parcours plutôt plat : 42 m de montée en tout, entre 27 et 61 m d'altitude.");
    expect(text()).toContain("Compte environ 1 h 01 à 6 min/km, ou 51 min à 5 min/km.");
    expect(text()).toContain("Altitudes : IGN");

    rerender(<RoutePage data={{ ...data, climb: null }} webAppHref="/plan" />);
    expect(text()).not.toMatch(/montée|IGN/);
    expect(text()).toContain("Compte environ 1 h 01");
  });

  it("links the same distance in the cities nearby", () => {
    render(<RoutePage data={data} webAppHref="/plan" />);
    expect(screen.getByRole("link", { name: /^10\s+km au Pecq$/ })).toHaveAttribute(
      "href",
      "/fr/courir/le-pecq/parcours-10-km",
    );
  });
});
