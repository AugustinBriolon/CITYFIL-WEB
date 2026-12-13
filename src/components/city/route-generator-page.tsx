import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PRESSABLE, PROSE_BODY, PROSE_LINK, PROSE_MAIN, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { AppStoreButton } from "@/components/brand/app-store-button";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import { ROUTE_KILOMETRES } from "@/lib/cities/city-routes";
import { SITE_URL } from "@/lib/site-url";

import { CITIES_PATH, GENERATOR_PATH } from "./city-copy";

const FIELD =
  "w-full rounded-xl border border-border bg-card/40 px-4 py-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Pick a city and a distance, get a ready loop: a plain form, so it works without JavaScript. Props only. */
export function RouteGeneratorPage({ cities }: { cities: { slug: string; name: string }[] }) {
  return (
    <main className={PROSE_MAIN}>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "Générateur de parcours running Cityfil",
          url: `${SITE_URL}${GENERATOR_PATH}`,
          applicationCategory: "SportsApplication",
          operatingSystem: "Web",
          inLanguage: "fr",
          offers: { "@type": "Offer", price: 0, priceCurrency: "EUR" },
        }}
      />
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href="/fr" label="Accueil" />
      </header>

      <div className="flex flex-col gap-3">
        <p className="eyebrow text-ember">Gratuit, sans compte</p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance">Générateur de parcours running</h1>
        <p className={PROSE_BODY}>
          Choisis ta ville et une distance&nbsp;: tu obtiens une boucle par les rues de la ville, qui revient à son
          point de départ, avec son fichier GPX pour ta montre, Strava ou Komoot.
        </p>
      </div>

      <form action={`${GENERATOR_PATH}/aller`} method="get" className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor="ville" className="text-sm font-semibold">
            Ville
          </label>
          <select id="ville" name="ville" required defaultValue="" className={FIELD}>
            <option value="" disabled>
              Choisis une ville
            </option>
            {cities.map((city) => (
              <option key={city.slug} value={city.slug}>
                {city.name}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">Distance</legend>
          <div className="grid grid-cols-3 gap-3">
            {ROUTE_KILOMETRES.map((distance) => (
              <label
                key={distance}
                className="flex cursor-pointer items-center justify-center rounded-xl border border-border bg-card/40 px-4 py-3 text-sm font-semibold text-muted-foreground has-checked:border-ember has-checked:bg-ember/10 has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
              >
                <input
                  type="radio"
                  name="distance"
                  value={distance}
                  defaultChecked={distance === 10}
                  className="sr-only"
                />
                {distance} km
              </label>
            ))}
          </div>
        </fieldset>
        <button
          type="submit"
          className={`self-start rounded-full bg-ember px-6 py-3 text-sm font-semibold text-white outline-none hover:bg-ember/90 focus-visible:ring-2 focus-visible:ring-ring ${PRESSABLE}`}
        >
          Voir le parcours
        </button>
      </form>

      <section aria-labelledby="comment" className="flex flex-col gap-3">
        <h2 id="comment" className={PROSE_SECTION_TITLE}>
          Comment le parcours est tracé
        </h2>
        <p className={PROSE_BODY}>
          La boucle part du centre de la ville et suit les rues d’OpenStreetMap, jamais en ligne droite à travers les
          bâtiments. Elle passe par un maximum de rues différentes plutôt que de tourner autour d’un pâté de maisons. Le
          parcours est le même pour tout le monde&nbsp;; avec ton compte Strava, l’app Cityfil en trace un par les rues
          que toi, tu n’as jamais courues.
        </p>
        <p className="flex flex-wrap items-center gap-4">
          <AppStoreButton source="routeGenerator" locale="fr" />
          <Link href={CITIES_PATH} className={PROSE_LINK}>
            Toutes les villes
          </Link>
        </p>
      </section>
    </main>
  );
}
