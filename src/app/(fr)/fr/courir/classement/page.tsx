import type { Metadata } from "next";

import { RANKINGS_PATH } from "@/components/city/city-copy";
import { CityRankingsPage } from "@/components/city/city-rankings-page";
import { loadCityRankings } from "@/server/cities/public-city-pages";

// Read at request time (the build has no database); the rankings themselves are cached for a day.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Classement des villes par km de rues à courir · Cityfil",
  description:
    "Quelles villes ont le plus de kilomètres de rues à courir ? Classement recalculé chaque jour à partir d’OpenStreetMap.",
  alternates: { canonical: RANKINGS_PATH },
};

export default async function CityRankingsRoute() {
  return <CityRankingsPage data={await loadCityRankings()} />;
}
