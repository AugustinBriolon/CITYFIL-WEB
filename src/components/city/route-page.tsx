import Image from "next/image";
import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PRESSABLE, PROSE_BODY, PROSE_LINK, PROSE_MAIN, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { AppStoreButton } from "@/components/brand/app-store-button";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import { SITE_URL } from "@/lib/site-url";
import type { CityRoutePageData } from "@/server/cities/public-city-pages";

import { cityPath } from "./city-copy";
import { breadcrumbJsonLd, cityCrumbs } from "./city-json-ld";
import { routeCopy, routePath } from "./route-copy";
import { StatGrid } from "./stat-grid";

const CARD = "rounded-2xl border border-border bg-card/40";

/** A suggested loop of a city: its figures, its map, its streets and the GPX. Props only. */
export function RoutePage({ data, webAppHref }: { data: CityRoutePageData; webAppHref: string }) {
  const copy = routeCopy(data);
  const path = routePath(data.city.slug, data.kilometres);
  const url = `${SITE_URL}${path}`;

  return (
    <main className={PROSE_MAIN}>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "WebPage",
              "@id": url,
              url,
              name: copy.title,
              description: copy.metaDescription,
              inLanguage: "fr",
            },
            breadcrumbJsonLd([...cityCrumbs(data.city), { name: `Parcours de ${data.kilometres} km`, url }]),
          ],
        }}
      />
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href={cityPath(data.city.slug)} label={data.city.name} />
      </header>

      <div className="flex flex-col gap-3">
        <p className="eyebrow text-ember">{copy.eyebrow}</p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance">{copy.title}</h1>
        <p className={PROSE_BODY}>{copy.lead}</p>
        <p>
          <a
            href={`${path}/trace.gpx`}
            download
            className={`inline-flex rounded-full bg-ember px-5 py-2.5 text-sm font-semibold text-white outline-none hover:bg-ember/90 focus-visible:ring-2 focus-visible:ring-ring ${PRESSABLE}`}
          >
            {copy.gpx}
          </a>
        </p>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.leadDetail}</p>
      </div>

      <StatGrid stats={copy.stats} caption={copy.factsCaption} />

      <section aria-labelledby="effort" className="flex flex-col gap-3">
        <h2 id="effort" className={PROSE_SECTION_TITLE}>
          {copy.effortTitle}
        </h2>
        <p className={PROSE_BODY}>{copy.effort}</p>
      </section>

      <section aria-labelledby="trace" className="flex flex-col gap-4">
        <h2 id="trace" className={PROSE_SECTION_TITLE}>
          {copy.mapTitle}
        </h2>
        <div className={`${CARD} relative aspect-square w-full overflow-hidden`}>
          <Image
            src={`${path}/trace.svg`}
            alt={copy.mapAlt}
            fill
            unoptimized
            sizes="(min-width: 768px) 720px, 100vw"
            className="object-contain p-4"
          />
        </div>
      </section>

      <section aria-labelledby="rues" className="flex flex-col gap-4">
        <h2 id="rues" className={PROSE_SECTION_TITLE}>
          {copy.streetsTitle}
        </h2>
        <ol className="flex list-decimal flex-col gap-1 pl-6 text-sm marker:text-muted-foreground">
          {data.loop.streetNames.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="autres" className="flex flex-col gap-3">
        <h2 id="autres" className={PROSE_SECTION_TITLE}>
          {copy.otherTitle}
        </h2>
        <p className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {copy.others.map(({ label, href }) => (
            <Link key={href} href={href} className={PROSE_LINK}>
              {label}
            </Link>
          ))}
          <Link href={cityPath(data.city.slug)} className={PROSE_LINK}>
            {copy.cityLink}
          </Link>
        </p>
      </section>

      {copy.nearby.length > 0 && (
        <section aria-labelledby="alentours" className="flex flex-col gap-3">
          <h2 id="alentours" className={PROSE_SECTION_TITLE}>
            {copy.nearbyTitle}
          </h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {copy.nearby.map(({ label, href }) => (
              <li key={href}>
                <Link href={href} className={PROSE_LINK}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="ta-boucle" className={`${CARD} flex flex-col gap-4 p-6`}>
        <h2 id="ta-boucle" className={PROSE_SECTION_TITLE}>
          {copy.ctaTitle}
        </h2>
        <p className={PROSE_BODY}>{copy.ctaBody}</p>
        <div className="flex flex-wrap items-center gap-4">
          <AppStoreButton source="route" locale="fr" />
          <Link href={webAppHref} className={PROSE_LINK}>
            {copy.ctaWeb}
          </Link>
        </div>
      </section>

      <footer className="text-xs text-muted-foreground">
        <p>{copy.source}</p>
      </footer>
    </main>
  );
}
