import type { CityPlace } from "@/lib/cities/city-places";
import { ROUTE_KILOMETRES, routeSegment } from "@/lib/cities/city-routes";
import { formatLongDate, formatPercent } from "@/lib/format";
import type { CityPageData } from "@/server/cities/public-city-pages";
import { typesetFrench } from "@/lib/typography/french-spacing";

/** Root of the French city pages. */
export const CITIES_PATH = "/fr/courir";
/** The public loop generator. */
export const GENERATOR_PATH = "/fr/generateur-parcours";
/** Cities ranked, recomputed daily. */
export const RANKINGS_PATH = "/fr/courir/classement";

export const cityPath = (slug: string) => `${CITIES_PATH}/${slug}`;
export const departmentPath = (slug: string) => `${CITIES_PATH}/departement/${slug}`;

const wholeNumber = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });

/** Kilometres in French: one decimal below 10 km ("7,4") or when `precise` (a loop's length), else whole ("1 531"). */
export function kilometres(meters: number, { precise = false } = {}): string {
  const km = meters / 1000;
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: precise || km < 10 ? 1 : 0 }).format(km);
}

export const count = (value: number) => wholeNumber.format(value);

const SQUARE_METERS_PER_HECTARE = 10_000;
const frenchList = new Intl.ListFormat("fr", { type: "conjunction" });

/** What a place offers a runner: "4,2 km d'allées · 26 ha" for a park, "2,6 km de chemins sans voiture" by the water. */
export function placeDetail({ kind, pathMeters, areaSquareMeters }: CityPlace): string {
  if (kind === "water") return `${kilometres(pathMeters)} km de chemins sans voiture`;
  const hectares = areaSquareMeters === null ? 0 : Math.round(areaSquareMeters / SQUARE_METERS_PER_HECTARE);
  return `${kilometres(pathMeters)} km d'allées${hectares >= 1 ? ` · ${count(hectares)} ha` : ""}`;
}

/** The answer to "où courir à {ville} ?", from the city's own places; null when none is known. */
function whereToRun(cityName: string, places: readonly CityPlace[]): string | null {
  const named = ({ name, pathMeters }: CityPlace) => `${name} (${kilometres(pathMeters)} km)`;
  const parks = places.filter(({ kind }) => kind !== "water").slice(0, 3);
  const watersides = places.filter(({ kind }) => kind === "water");
  if (parks.length === 0 && watersides.length === 0) return null;
  const sentences = [
    parks.length > 1 &&
      `Les plus grands espaces pour courir à ${cityName} sont ${frenchList.format(parks.map(named))}, en kilomètres d'allées.`,
    parks.length === 1 &&
      `Le plus grand espace pour courir à ${cityName} est ${named(parks[0]!)}, en kilomètres d'allées.`,
    watersides.length > 0 &&
      `Au bord de l'eau, des chemins sans voiture longent ${frenchList.format(watersides.map(named))}.`,
    "Pour le reste de la ville, Cityfil trace une boucle par les rues que tu n'as jamais courues.",
  ];
  return sentences.filter(Boolean).join(" ");
}

/** The words a city page is built from: one function per sentence, so the page, its metadata and FAQ agree. */
export function cityCopy({ city, communityShare, runsToFinish, places }: CityPageData) {
  const km = kilometres(city.streetLengthMeters);
  const streets = count(city.streetCount);
  const runs = count(runsToFinish);
  const share = communityShare === null ? null : formatPercent(communityShare, "fr");
  const date = formatLongDate(city.updatedAt, "fr");
  const runners =
    city.runnerCount === 0
      ? "Aucun coureur"
      : `${count(city.runnerCount)} ${city.runnerCount > 1 ? "coureurs" : "coureur"}`;

  const sizeAnswer = `${city.name} compte ${km} km de rues praticables à pied, réparties sur ${streets} rues (OpenStreetMap, ${date}).`;
  const timeAnswer = `À raison d'une sortie de 10 km, il faut environ ${runs} sorties pour courir toutes les rues de ${city.name}. Une sortie qui ne passe que par des rues nouvelles avance plus vite : c'est ce que Cityfil trace pour toi.`;
  const communityAnswer =
    share === null
      ? `Aucun coureur Cityfil n'a encore couru à ${city.name} : toutes les rues sont à prendre.`
      : `${runners} Cityfil ${city.runnerCount > 1 ? "courent" : "court"} à ${city.name}. Ensemble, ils en ont déjà couru ${share} des rues.`;

  return typesetFrench({
    metaTitle: `Courir à ${city.name} : ${km} km de rues à découvrir · Cityfil`,
    metaDescription: `${city.name} : ${km} km de rues, ${streets} rues, environ ${runs} sorties de 10 km pour tout courir. Vois celles que tu as déjà courues et cours celles qui te manquent.`,
    // No preposition before a département: French says "en Gironde" but "dans les Hauts-de-Seine".
    eyebrow: city.department ? `${city.department.name} (${city.department.code})` : "Courir en ville",
    title: `Courir à ${city.name} : ${km} km de rues à découvrir`,
    lead: `${sizeAnswer} ${share === null ? "Personne n'y a encore couru avec Cityfil." : `Les coureurs Cityfil en ont déjà couru ${share}.`} Pour toutes les courir à raison de 10 km par sortie, compte environ ${runs} sorties.`,
    facts: [
      { label: "Rues", value: streets },
      { label: "Longueur des rues", value: `${km} km` },
      { label: "Coureurs Cityfil", value: count(city.runnerCount) },
      { label: "Déjà couru par la communauté", value: share ?? "—" },
      { label: "Sorties de 10 km pour tout courir", value: `≈ ${runs}` },
      { label: "Rues mises à jour le", value: date },
    ],
    factsCaption: `Les rues de ${city.name} en chiffres`,
    /** The title in two parts: the city first, its size underneath. */
    titleCity: `Courir à ${city.name}`,
    titleTail: `${km} km de rues à découvrir`,
    /** The four figures the page shows big; `facts` keeps the full set for crawlers. */
    stats: [
      { label: "km de rues", value: km },
      { label: "rues", value: streets },
      { label: "déjà courues par la communauté", value: share ?? "—" },
      { label: "sorties de 10 km pour tout courir", value: `≈ ${runs}` },
    ],
    statsFootnote: `${runners} Cityfil · rues mises à jour le ${date}`,
    mapTitle: `Les rues de ${city.name}`,
    guideTitle: `Où courir à ${city.name}`,
    places: places.map((place) => ({ name: place.name, detail: placeDetail(place) })),
    placesNote:
      "Parcs, bois et cours d'eau : OpenStreetMap. Allées : chemins et voies piétonnes à l'intérieur du parc. Bord de l'eau : chemins sans voiture à moins de 120 m.",
    guideByline: (author: string, updated: string) => `Par ${author}, mis à jour le ${formatLongDate(updated, "fr")}`,
    routesTitle: `Parcours running à ${city.name}`,
    routesBody: `Trois boucles prêtes à courir, par les rues de ${city.name}, avec leur fichier GPX pour ta montre.`,
    routes: ROUTE_KILOMETRES.map((distance) => ({
      label: `Boucle de ${distance} km`,
      href: `${cityPath(city.slug)}/${routeSegment(distance)}`,
    })),
    mapAlt: `Carte des ${streets} rues de ${city.name}, ${km} km au total`,
    streetsTitle: {
      neverRun: "Les plus longues rues que personne n'a encore courues",
      longest: `Les plus longues rues de ${city.name}`,
    },
    boardTitle: `Classement et titres de ${city.name}`,
    boardEmpty: `Personne n'est encore classé à ${city.name}. Le premier à courir toutes ses rues devient son Fondateur, pour toujours.`,
    titles: { founder: "Fondateur", conqueror: "Conquérant", keeper: "Gardien" },
    vacantTitle: "À prendre",
    anonymous: "Coureur anonyme",
    rankingCaption: `${runners} classé${city.runnerCount > 1 ? "s" : ""} à ${city.name}`,
    faqTitle: "Questions fréquentes",
    faq: [
      { question: `Combien de kilomètres de rues y a-t-il à ${city.name} ?`, answer: sizeAnswer },
      { question: `Combien de temps faut-il pour courir toutes les rues de ${city.name} ?`, answer: timeAnswer },
      { question: `Combien de coureurs courent à ${city.name} ?`, answer: communityAnswer },
      {
        question: `Où courir à ${city.name} ?`,
        answer:
          whereToRun(city.name, places) ??
          `Partout où il y a des rues que tu n'as jamais courues. Ramène tes courses d'Apple Santé ou de Strava : Cityfil te montre les rues de ${city.name} que tu as déjà courues et trace une boucle de la distance que tu veux par celles qui te manquent.`,
      },
      {
        question: `Quel parcours de 10 km faire à ${city.name} ?`,
        answer: `Cityfil propose une boucle de 10 km à ${city.name}, ainsi que des boucles de 5 et 15 km, toutes par les rues de la ville et téléchargeables en GPX. Avec tes courses, l'app en trace une par les rues que tu n'as pas encore courues.`,
      },
      {
        question: `Quelle appli pour suivre les rues courues à ${city.name} ?`,
        answer: `Cityfil, gratuit sur iPhone et sur le web, lit tes courses d'Apple Santé ou de Strava et affiche le pourcentage de ${city.name} que tu as couru, rue par rue. D'autres outils existent, comme CityStrides ou Wandrer.`,
      },
    ],
    neighboursTitle: `Courir autour de ${city.name}`,
    departmentLink: city.department ? `Toutes les villes du département : ${city.department.name}` : null,
    allCities: "Toutes les villes",
    badgeTitle: "Intégrer le badge de la ville",
    badgeBody: "Pour un club, un blog ou une asso : colle ce code dans ta page, le badge se met à jour chaque jour.",
    badgeAlt: `Cityfil · ${city.name}`,
    ctaTitle: `Tes rues à ${city.name}`,
    ctaBody: `Ramène tes courses d'Apple Santé ou de Strava pour voir les rues de ${city.name} que tu as déjà courues, puis cours celles qui te manquent.`,
    ctaWeb: "Ouvrir la carte sur le web",
    source: `Rues : © contributeurs OpenStreetMap (ODbL), mises à jour le ${date}. Une rue compte quand 85 % de chaque tronçon de 50 m est à moins de 20 m d'une de tes sorties.`,
    method: "Comment courir toutes les rues de sa ville",
  });
}

export type CityCopy = ReturnType<typeof cityCopy>;
