import { ROUTE_KILOMETRES, routeSegment, type RouteKilometres } from "@/lib/cities/city-routes";
import type { CityRouteData } from "@/server/cities/public-city-pages";

import { cityPath, count, kilometres } from "./city-copy";
import { typesetFrench } from "@/lib/typography/french-spacing";

export const routePath = (citySlug: string, distance: RouteKilometres) =>
  `${cityPath(citySlug)}/${routeSegment(distance)}`;

/** The words of a suggested-loop page; the page, its metadata and its download share them. */
export function routeCopy({ city, kilometres: distance, start, loop }: CityRouteData) {
  const length = kilometres(loop.pathMeters, { precise: true });
  // OSM names carry their own capital ("Rue de Bellevue"), so they follow a colon, never "de la".
  const from = start.streetName ? ` (départ : ${start.streetName})` : "";
  const streets = count(loop.streetNames.length);
  return typesetFrench({
    metaTitle: `Parcours running de ${distance} km à ${city.name} : boucle et GPX · Cityfil`,
    metaDescription: `Une boucle de ${length} km à ${city.name}${from}, par ${streets} rues. Télécharge le GPX pour ta montre, Strava ou Komoot.`,
    eyebrow: `Courir à ${city.name}`,
    title: `Parcours running de ${distance} km à ${city.name}`,
    lead: `Une boucle de ${length} km${from}, par ${streets} rues de ${city.name}.`,
    leadDetail: `Elle revient à son point de départ et ne passe que par des rues, jamais à travers champs. Ouvre Cityfil pour la même boucle par les rues que toi, tu n'as pas encore courues.`,
    facts: [
      { label: "Distance", value: `${length} km` },
      { label: "Départ", value: start.streetName ?? `centre de ${city.name}` },
      { label: "Rues traversées", value: streets },
      { label: "Type", value: "Boucle, retour au départ" },
    ],
    factsCaption: `La boucle de ${distance} km en chiffres`,
    stats: [
      { label: "km, retour au départ", value: length },
      { label: "rues traversées", value: streets },
    ],
    mapTitle: "Le tracé",
    mapAlt: `Tracé de la boucle de ${length} km sur les rues de ${city.name}`,
    gpx: `Télécharger le GPX (${length} km)`,
    gpxName: `Cityfil · ${city.name} · boucle de ${distance} km`,
    streetsTitle: "Les rues de la boucle, dans l'ordre",
    otherTitle: `Autres parcours à ${city.name}`,
    others: ROUTE_KILOMETRES.filter((other) => other !== distance).map((other) => ({
      label: `Parcours de ${other} km`,
      href: routePath(city.slug, other),
    })),
    cityLink: `Courir à ${city.name} : toutes les rues`,
    ctaTitle: "Une boucle par les rues qui te manquent",
    ctaBody: `Cette boucle est la même pour tout le monde. Ramène tes courses d'Apple Santé ou de Strava, et Cityfil en trace une par les rues de ${city.name} que tu n'as jamais courues, puis annonce chaque virage sur iPhone.`,
    ctaWeb: "Planifier ma boucle sur le web",
    source:
      "Rues : © contributeurs OpenStreetMap (ODbL). Vérifie toujours l'accès, la sécurité et la circulation sur place.",
  });
}
