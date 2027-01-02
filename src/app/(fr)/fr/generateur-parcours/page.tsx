import type { Metadata } from "next";

import { GENERATOR_PATH } from "@/components/city/city-copy";
import { RouteGeneratorPage } from "@/components/city/route-generator-page";
import { listCityPages } from "@/server/cities/public-city-pages";

// Read at request time (the build has no database); the city list itself is cached for a day.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Parcours running autour de moi : générateur gratuit et GPX · Cityfil",
  description:
    "Où courir autour de moi ? Trouve la ville la plus proche et une boucle de course à pied de 5, 10 ou 15 km, avec son GPX pour ta montre. Gratuit, sans compte.",
  alternates: { canonical: GENERATOR_PATH },
};

export default async function RouteGeneratorRoute() {
  const cities = (await listCityPages()).filter((city) => city.indexable);
  return <RouteGeneratorPage cities={cities.map(({ slug, name }) => ({ slug, name }))} />;
}
