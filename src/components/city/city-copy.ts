import type { CityPlace } from "@/lib/cities/city-places";
import { ROUTE_KILOMETRES, routeSegment } from "@/lib/cities/city-routes";
import { formatLongDate } from "@/lib/format";
import type { CityPageData } from "@/server/cities/public-city-pages";
import { ofCity, toCity } from "@/lib/typography/french-places";
import { typesetFrench } from "@/lib/typography/french-spacing";

/** Root of the French city pages. */
export const CITIES_PATH = "/fr/courir";
/** The public loop generator. */
export const GENERATOR_PATH = "/fr/generateur-parcours";
/** Cities ranked by street length. */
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
function whereToRun(at: string, places: readonly CityPlace[]): string | null {
  const named = ({ name, pathMeters }: CityPlace) => `${name} (${kilometres(pathMeters)} km)`;
  const parks = places.filter(({ kind }) => kind !== "water").slice(0, 3);
  const watersides = places.filter(({ kind }) => kind === "water");
  if (parks.length === 0 && watersides.length === 0) return null;
  const sentences = [
    parks.length > 1 &&
      `Les plus grands espaces pour courir ${at} sont ${frenchList.format(parks.map(named))}, en kilomètres d'allées.`,
    parks.length === 1 && `Le plus grand espace pour courir ${at} est ${named(parks[0]!)}, en kilomètres d'allées.`,
    watersides.length > 0 &&
      `Au bord de l'eau, des chemins sans voiture longent ${frenchList.format(watersides.map(named))}.`,
    "Pour le reste de la ville, Cityfil trace une boucle par les rues que tu n'as jamais courues.",
  ];
  return sentences.filter(Boolean).join(" ");
}

/**
 * Half the cities, by id, try a search snippet that says where to run rather than how many kilometres of streets
 * there are (ADR 0118): Search Console's figures by page then tell which one is clicked more.
 */
export const usesPlacesSnippet = (areaId: number) => areaId % 2 === 0;

const PLACES_IN_SNIPPET = 3;

function placesSnippet({ at, km, places }: { at: string; km: string; places: readonly CityPlace[] }) {
  const loops = `${frenchList.format(ROUTE_KILOMETRES.map(String))} km`;
  const named = places.slice(0, PLACES_IN_SNIPPET).map(({ name }) => name);
  const hasPark = places.some(({ kind }) => kind !== "water");
  return {
    metaTitle: `Où courir ${at} : ${hasPark ? "parcs et parcours" : "parcours"} de ${loops} · Cityfil`,
    metaDescription:
      named.length > 0
        ? `Où courir ${at} : ${frenchList.format(named)}, et des boucles de ${loops} avec leur GPX, parmi ${km} km de rues.`
        : `Où courir ${at} : trois boucles de ${loops} avec leur carte et leur GPX pour ta montre, parmi ${km} km de rues.`,
  };
}

/** The words a city page is built from: one function per sentence, so the page, its metadata and FAQ agree. */
export function cityCopy({ city, runsToFinish, places }: CityPageData) {
  const km = kilometres(city.streetLengthMeters);
  const streets = count(city.streetCount);
  const runs = count(runsToFinish);
  const date = formatLongDate(city.updatedAt, "fr");
  const at = toCity(city.name);
  const of = ofCity(city.name);

  const sizeAnswer = `${city.name} compte ${km} km de rues praticables à pied, réparties sur ${streets} rues (OpenStreetMap, ${date}).`;
  const timeAnswer = `À raison d'une sortie de 10 km, il faut environ ${runs} sorties pour courir toutes les rues ${of}. Une sortie qui ne passe que par des rues nouvelles avance plus vite : c'est ce que Cityfil trace pour toi.`;

  return typesetFrench({
    ...(usesPlacesSnippet(city.areaId)
      ? placesSnippet({ at, km, places })
      : {
          metaTitle: `Courir ${at} : ${km} km de rues à découvrir · Cityfil`,
          metaDescription: `${city.name} : ${km} km de rues, ${streets} rues, environ ${runs} sorties de 10 km pour tout courir. Vois celles que tu as déjà courues et cours celles qui te manquent.`,
        }),
    // No preposition before a département: French says "en Gironde" but "dans les Hauts-de-Seine".
    eyebrow: city.department ? `${city.department.name} (${city.department.code})` : "Courir en ville",
    title: `Courir ${at} : ${km} km de rues à découvrir`,
    lead: `${sizeAnswer} Pour toutes les courir à raison de 10 km par sortie, compte environ ${runs} sorties.`,
    facts: [
      { label: "Rues", value: streets },
      { label: "Longueur des rues", value: `${km} km` },
      { label: "Sorties de 10 km pour tout courir", value: `≈ ${runs}` },
      { label: "Rues mises à jour le", value: date },
    ],
    factsCaption: `Les rues ${of} en chiffres`,
    /** The title in two parts: the city first, its size underneath. */
    titleCity: `Courir ${at}`,
    titleTail: `${km} km de rues à découvrir`,
    /** The figures the page shows big; `facts` keeps the full set for crawlers. */
    stats: [
      { label: "km de rues", value: km },
      { label: "rues", value: streets },
      { label: "sorties de 10 km pour tout courir", value: `≈ ${runs}` },
    ],
    statsFootnote: `Rues mises à jour le ${date}`,
    mapTitle: `Les rues ${of}`,
    guideTitle: `Où courir ${at}`,
    places: places.map((place) => ({ name: place.name, detail: placeDetail(place) })),
    placesNote:
      "Parcs, bois et cours d'eau : OpenStreetMap. Allées : chemins et voies piétonnes à l'intérieur du parc. Bord de l'eau : chemins sans voiture à moins de 120 m.",
    guideByline: (author: string, updated: string) => `Par ${author}, mis à jour le ${formatLongDate(updated, "fr")}`,
    routesTitle: `Parcours running ${at}`,
    routesBody: `Trois boucles prêtes à courir, par les rues ${of}, avec leur fichier GPX pour ta montre.`,
    routes: ROUTE_KILOMETRES.map((distance) => ({
      label: `Boucle de ${distance} km`,
      href: `${cityPath(city.slug)}/${routeSegment(distance)}`,
    })),
    mapAlt: `Carte des ${streets} rues ${of}, ${km} km au total`,
    streetsTitle: `Les plus longues rues ${of}`,
    boardTitle: `Classement et titres ${of}`,
    boardEmpty: `Personne n'est encore classé ${at}. Le premier à courir toutes ses rues devient son Fondateur, pour toujours.`,
    titles: { founder: "Fondateur", conqueror: "Conquérant", keeper: "Gardien" },
    vacantTitle: "À prendre",
    anonymous: "Coureur anonyme",
    rankingCaption: `Coureurs classés ${at}`,
    faqTitle: "Questions fréquentes",
    faq: [
      { question: `Combien de kilomètres de rues y a-t-il ${at} ?`, answer: sizeAnswer },
      { question: `Combien de temps faut-il pour courir toutes les rues ${of} ?`, answer: timeAnswer },
      {
        question: `Où courir ${at} ?`,
        answer:
          whereToRun(at, places) ??
          `Partout où il y a des rues que tu n'as jamais courues. Ramène tes courses d'Apple Santé ou de Strava : Cityfil te montre les rues ${of} que tu as déjà courues et trace une boucle de la distance que tu veux par celles qui te manquent.`,
      },
      {
        question: `Quel parcours de 10 km faire ${at} ?`,
        answer: `Cityfil propose une boucle de 10 km ${at}, ainsi que des boucles de 5 et 15 km, toutes par les rues de la ville et téléchargeables en GPX. Avec tes courses, l'app en trace une par les rues que tu n'as pas encore courues.`,
      },
      {
        question: `Quelle appli pour suivre les rues courues ${at} ?`,
        answer: `Cityfil, gratuit sur iPhone et sur le web, lit tes courses d'Apple Santé ou de Strava et affiche le pourcentage ${of} que tu as couru, rue par rue. D'autres outils existent, comme CityStrides ou Wandrer.`,
      },
    ],
    neighboursTitle: `Courir autour ${of}`,
    departmentLink: city.department ? `Toutes les villes du département : ${city.department.name}` : null,
    allCities: "Toutes les villes",
    badgeTitle: "Intégrer le badge de la ville",
    badgeBody: "Pour un club, un blog ou une asso : colle ce code dans ta page, le badge se met à jour chaque jour.",
    badgeAlt: `Cityfil · ${city.name}`,
    ctaTitle: `Tes rues ${at}`,
    ctaBody: `Ramène tes courses d'Apple Santé ou de Strava pour voir les rues ${of} que tu as déjà courues, puis cours celles qui te manquent.`,
    ctaWeb: "Ouvrir la carte sur le web",
    source: `Rues : © contributeurs OpenStreetMap (ODbL), mises à jour le ${date}. Une rue compte quand 85 % de chaque tronçon de 50 m est à moins de 20 m d'une de tes sorties.`,
    method: "Comment courir toutes les rues de sa ville",
  });
}

export type CityCopy = ReturnType<typeof cityCopy>;
