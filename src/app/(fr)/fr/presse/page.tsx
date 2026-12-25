import type { Metadata } from "next";

import { pressCopy } from "@/components/press/press-copy";
import { PressPage } from "@/components/press/press-page";
import { PRESS_PAIR, pageAlternates } from "@/lib/language-alternates";
import { listCityPages } from "@/server/cities/public-city-pages";

// Read at request time (the build has no database); the city list itself is cached for a day.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: pressCopy.fr.metaTitle,
  description: pressCopy.fr.metaDescription,
  alternates: pageAlternates(PRESS_PAIR, "fr"),
};

export default async function FrenchPressRoute() {
  const cities = (await listCityPages()).filter((city) => city.indexable);
  return <PressPage cityCount={cities.length} locale="fr" />;
}
