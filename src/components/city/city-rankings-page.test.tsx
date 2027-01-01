import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { CityListing } from "@/server/cities/public-city-pages";

import { CityRankingsPage } from "./city-rankings-page";

const paris = {
  areaId: 1,
  slug: "paris",
  name: "Paris",
  inseeCode: "75056",
  countryCode: "FR",
  streetLengthMeters: 1_531_000,
  streetCount: 4797,
  updatedAt: "2026-12-09T00:00:00.000Z",
  department: null,
  indexable: true,
} satisfies CityListing;

describe("CityRankingsPage", () => {
  it("ranks cities by street length, with links to their pages", () => {
    render(<CityRankingsPage data={{ largest: [paris], asOf: "2026-12-09T00:00:00.000Z" }} />);
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getByRole("table", { name: /longueur de leurs rues/ })).toHaveTextContent(/Paris1\s531\skm/);
    expect(screen.getByRole("link", { name: "Paris" })).toHaveAttribute("href", "/fr/courir/paris");
  });

  it("says why the table is empty instead of showing bare headers", () => {
    render(<CityRankingsPage data={{ largest: [], asOf: "2026-12-09T00:00:00.000Z" }} />);
    expect(screen.getByText(/Aucune ville cartographiée/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
