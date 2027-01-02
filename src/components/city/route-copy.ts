import { ROUTE_KILOMETRES, routeSegment, type RouteKilometres } from "@/lib/cities/city-routes";
import type { CityRouteData, CityRoutePageData } from "@/server/cities/public-city-pages";

import { cityPath, count, kilometres } from "./city-copy";
import { terrainOf } from "@/lib/cities/route-climb";
import { ofCity, toCity } from "@/lib/typography/french-places";
import { typesetFrench } from "@/lib/typography/french-spacing";

export const routePath = (citySlug: string, distance: RouteKilometres) =>
  `${cityPath(citySlug)}/${routeSegment(distance)}`;

const EASY_PACE = 6;
const QUICK_PACE = 5;
const TERRAIN = { flat: "Parcours plutôt plat", rolling: "Parcours un peu vallonné", hilly: "Parcours vallonné" };

/** "52 min", "1 h 02": how long `meters` take at a pace in minutes per kilometre. */
function runningTime(meters: number, pace: number): string {
  const minutes = Math.round((meters / 1000) * pace);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** The words of a suggested-loop page; the page, its metadata and its download share them. */
export function routeCopy({
  city,
  kilometres: distance,
  start,
  loop,
  climb = null,
  neighbours = [],
}: CityRouteData & Partial<CityRoutePageData>) {
  const climbed = climb && count(climb.climbMeters);
  const at = toCity(city.name);
  const of = ofCity(city.name);
  const length = kilometres(loop.pathMeters, { precise: true });
  // OSM names carry their own capital ("Rue de Bellevue"), so they follow a colon, never "de la".
  const from = start.streetName ? ` (départ : ${start.streetName})` : "";
  const streets = count(loop.streetNames.length);
  return typesetFrench({
    metaTitle: `Parcours running de ${distance} km ${at} : boucle et GPX · Cityfil`,
    metaDescription: `Une boucle de ${length} km ${at}${from}, par ${streets} rues${climbed ? ` et ${climbed} m de montée` : ""}. Télécharge le GPX pour ta montre, Strava ou Komoot.`,
    eyebrow: `Courir ${at}`,
    title: `Parcours running de ${distance} km ${at}`,
    lead: `Une boucle de ${length} km${from}, par ${streets} rues ${of}.`,
    leadDetail: `Elle revient à son point de départ et ne passe que par des rues, jamais à travers champs. Ouvre Cityfil pour la même boucle par les rues que toi, tu n'as pas encore courues.`,
    facts: [
      { label: "Distance", value: `${length} km` },
      { label: "Départ", value: start.streetName ?? `centre ${of}` },
      { label: "Rues traversées", value: streets },
      { label: "Type", value: "Boucle, retour au départ" },
    ],
    factsCaption: `La boucle de ${distance} km en chiffres`,
    stats: [
      { label: "km, retour au départ", value: length },
      { label: "rues traversées", value: streets },
      ...(climbed ? [{ label: "m de montée", value: climbed }] : []),
      { label: `à ${EASY_PACE} min/km`, value: runningTime(loop.pathMeters, EASY_PACE) },
    ],
    effortTitle: climb ? "Dénivelé et durée" : "Durée",
    effort: [
      climb &&
        `${TERRAIN[terrainOf(climb.climbMeters, loop.pathMeters)]} : ${climbed} m de montée en tout, entre ${count(climb.lowestMeters)} et ${count(climb.highestMeters)} m d'altitude.`,
      `Compte environ ${runningTime(loop.pathMeters, EASY_PACE)} à ${EASY_PACE} min/km, ou ${runningTime(loop.pathMeters, QUICK_PACE)} à ${QUICK_PACE} min/km.`,
    ]
      .filter(Boolean)
      .join(" "),
    nearbyTitle: `Parcours de ${distance} km autour ${of}`,
    nearby: neighbours.map(({ slug, name }) => ({
      label: `${distance} km ${toCity(name)}`,
      href: routePath(slug, distance),
    })),
    mapTitle: "Le tracé",
    mapAlt: `Tracé de la boucle de ${length} km sur les rues ${of}`,
    gpx: `Télécharger le GPX (${length} km)`,
    gpxName: `Cityfil · ${city.name} · boucle de ${distance} km`,
    streetsTitle: "Les rues de la boucle, dans l'ordre",
    otherTitle: `Autres parcours ${at}`,
    others: ROUTE_KILOMETRES.filter((other) => other !== distance).map((other) => ({
      label: `Parcours de ${other} km`,
      href: routePath(city.slug, other),
    })),
    cityLink: `Courir ${at} : toutes les rues`,
    ctaTitle: "Une boucle par les rues qui te manquent",
    ctaBody: `Cette boucle est la même pour tout le monde. Ramène tes courses d'Apple Santé ou de Strava, et Cityfil en trace une par les rues ${of} que tu n'as jamais courues, puis annonce chaque virage sur iPhone.`,
    ctaWeb: "Planifier ma boucle sur le web",
    source: `Rues : © contributeurs OpenStreetMap (ODbL).${climb ? " Altitudes : IGN, RGE ALTI." : ""} Vérifie toujours l'accès, la sécurité et la circulation sur place.`,
  });
}
