import { ChevronDown } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PRESSABLE, PROSE_BODY, PROSE_LINK, PROSE_MAIN, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { AppStoreButton } from "@/components/brand/app-store-button";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import { formatPercent } from "@/lib/format";
import { GUIDE_PAIR } from "@/lib/language-alternates";
import { SITE_URL } from "@/lib/site-url";
import type { CityPageData } from "@/server/cities/public-city-pages";
import type { PublicTitleHolder } from "@/server/services/conquest-service";

import { CITIES_PATH, cityCopy, cityPath, departmentPath, GENERATOR_PATH, kilometres } from "./city-copy";
import { cityJsonLd } from "./city-json-ld";
import { StatGrid } from "./stat-grid";
import { toCity } from "@/lib/typography/french-places";

const CARD = "rounded-2xl border border-border bg-card/40";

/** A city's public page: its streets in figures, the runners who chose to be ranked there, and how to start on it. Props only. */
export function CityPage({ data, webAppHref }: { data: CityPageData; webAppHref: string }) {
  const copy = cityCopy(data);
  const { city, streets, neighbours, board } = data;

  return (
    <main className={PROSE_MAIN}>
      <JsonLd data={cityJsonLd(data, copy)} />
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href={CITIES_PATH} label={copy.allCities} />
      </header>

      <div className="flex flex-col gap-3">
        <p className="eyebrow text-ember">{copy.eyebrow}</p>
        <h1 className="flex flex-col gap-2 text-4xl font-semibold tracking-tight text-balance">
          {copy.titleCity}
          {/* The colon keeps the heading's text whole for crawlers and screen readers; the layout replaces it. */}
          <span className="sr-only">{"\u00a0: "}</span>
          <span className="text-2xl font-medium text-muted-foreground">{copy.titleTail}</span>
        </h1>
        <p className={PROSE_BODY}>{copy.lead}</p>
      </div>

      <StatGrid stats={copy.stats} caption={copy.factsCaption} footnote={copy.statsFootnote} />

      {(copy.places.length > 0 || data.guide) && (
        <section aria-labelledby="ou-courir" className="flex flex-col gap-4">
          <h2 id="ou-courir" className={PROSE_SECTION_TITLE}>
            {copy.guideTitle}
          </h2>
          {copy.places.length > 0 && (
            <>
              <ul className="flex flex-col">
                {copy.places.map((place) => (
                  <li key={place.name} className="flex justify-between gap-4 border-b border-border py-2 text-sm">
                    <span>{place.name}</span>
                    <span className="text-right text-muted-foreground tabular-nums">{place.detail}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">{copy.placesNote}</p>
            </>
          )}
          {data.guide?.blocks.map((block, index) =>
            block.kind === "heading" ? (
              <h3 key={index} className="text-lg font-semibold tracking-tight">
                {block.text}
              </h3>
            ) : (
              <p key={index} className={PROSE_BODY}>
                {block.text}
              </p>
            ),
          )}
          {data.guide && (
            <p className="text-xs text-muted-foreground">{copy.guideByline(data.guide.author, data.guide.updated)}</p>
          )}
        </section>
      )}

      <section aria-labelledby="carte" className="flex flex-col gap-4">
        <h2 id="carte" className={PROSE_SECTION_TITLE}>
          {copy.mapTitle}
        </h2>
        <div className={`${CARD} relative aspect-square w-full overflow-hidden`}>
          <Image
            src={`${cityPath(city.slug)}/carte.svg`}
            alt={copy.mapAlt}
            fill
            unoptimized
            sizes="(min-width: 768px) 720px, 100vw"
            className="object-contain p-4"
          />
        </div>
      </section>

      <section aria-labelledby="parcours" className="flex flex-col gap-4">
        <h2 id="parcours" className={PROSE_SECTION_TITLE}>
          {copy.routesTitle}
        </h2>
        <p className={PROSE_BODY}>{copy.routesBody}</p>
        <ul className="grid grid-cols-3 gap-3">
          {copy.routes.map(({ label, href }) => (
            <li key={href}>
              <Link
                href={href}
                className={`${CARD} flex h-full items-center justify-center p-4 text-center text-sm font-semibold outline-none hover:border-ember focus-visible:ring-2 focus-visible:ring-ring ${PRESSABLE}`}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-sm">
          <Link href={GENERATOR_PATH} className={PROSE_LINK}>
            Trouver un parcours running autour de moi
          </Link>
        </p>
      </section>

      <section aria-labelledby="rues" className="flex flex-col gap-4">
        <h2 id="rues" className={PROSE_SECTION_TITLE}>
          {copy.streetsTitle}
        </h2>
        <ol className="flex flex-col">
          {streets.items.map((street) => (
            <li key={street.name} className="flex justify-between gap-4 border-b border-border py-2 text-sm">
              <span>{street.name}</span>
              <span className="text-muted-foreground tabular-nums">{kilometres(street.lengthMeters)} km</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="classement" className="flex flex-col gap-4">
        <h2 id="classement" className={PROSE_SECTION_TITLE}>
          {copy.boardTitle}
        </h2>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(["founder", "conqueror", "keeper"] as const).map((title) => (
            <div
              key={title}
              className={`${CARD} flex items-center justify-between gap-3 p-4 sm:flex-col sm:items-start sm:gap-1`}
            >
              <dt className="eyebrow text-ember">{copy.titles[title]}</dt>
              <dd className="text-sm font-semibold">{titleHolder(board[title], copy)}</dd>
            </div>
          ))}
        </dl>
        {board.entries.length === 0 ? (
          <p className={PROSE_BODY}>{copy.boardEmpty}</p>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">{copy.rankingCaption}</caption>
            <tbody>
              {board.entries.map((entry) => (
                <tr key={entry.rank} className="border-b border-border">
                  <td className="w-10 py-2 text-muted-foreground tabular-nums">{entry.rank}</td>
                  <td className="py-2">{entry.displayName ?? copy.anonymous}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{formatPercent(entry.share, "fr")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="questions" className="flex flex-col gap-4">
        <h2 id="questions" className={PROSE_SECTION_TITLE}>
          {copy.faqTitle}
        </h2>
        <div className="flex flex-col border-t border-border">
          {copy.faq.map(({ question, answer }) => (
            // Answers stay in the page when closed, so crawlers and answer engines still read them.
            <details key={question} className="group border-b border-border">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-left font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <h3 className="text-base leading-snug">{question}</h3>
                <ChevronDown
                  aria-hidden="true"
                  className="size-5 shrink-0 text-muted-foreground group-open:rotate-180 motion-safe:transition-[rotate] motion-safe:duration-150 motion-safe:ease-out"
                />
              </summary>
              <p className={`${PROSE_BODY} pb-4`}>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="autour" className="flex flex-col gap-4">
        <h2 id="autour" className={PROSE_SECTION_TITLE}>
          {copy.neighboursTitle}
        </h2>
        {neighbours.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {neighbours.map((neighbour) => (
              <li key={neighbour.slug}>
                <Link href={cityPath(neighbour.slug)} className={PROSE_LINK}>
                  Courir {toCity(neighbour.name)}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {city.department && copy.departmentLink && (
            <Link href={departmentPath(city.department.slug)} className={PROSE_LINK}>
              {copy.departmentLink}
            </Link>
          )}
          <Link href={CITIES_PATH} className={PROSE_LINK}>
            {copy.allCities}
          </Link>
        </p>
      </section>

      <section aria-labelledby="tes-rues" className={`${CARD} flex flex-col gap-4 p-6`}>
        <h2 id="tes-rues" className={PROSE_SECTION_TITLE}>
          {copy.ctaTitle}
        </h2>
        <p className={PROSE_BODY}>{copy.ctaBody}</p>
        <div className="flex flex-wrap items-center gap-4">
          <AppStoreButton source="city" locale="fr" />
          <Link href={webAppHref} className={PROSE_LINK}>
            {copy.ctaWeb}
          </Link>
        </div>
      </section>

      <details className="flex flex-col gap-3 text-sm">
        <summary className="cursor-pointer font-semibold">{copy.badgeTitle}</summary>
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-muted-foreground">{copy.badgeBody}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a preview of the exact embed code below */}
          <img src={`${cityPath(city.slug)}/badge.svg`} alt={copy.badgeAlt} height={24} className="self-start" />
          <code className="rounded-xl border border-border bg-card/40 p-3 text-xs break-all select-all">
            {`<a href="${SITE_URL}${cityPath(city.slug)}"><img src="${SITE_URL}${cityPath(city.slug)}/badge.svg" alt="${copy.badgeAlt}" height="24"></a>`}
          </code>
        </div>
      </details>

      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <p>{copy.source}</p>
        <Link href={GUIDE_PAIR.fr} className={PROSE_LINK}>
          {copy.method}
        </Link>
      </footer>
    </main>
  );
}

function titleHolder(holder: PublicTitleHolder | null, copy: ReturnType<typeof cityCopy>): string {
  if (!holder) return copy.vacantTitle;
  return holder.displayName ?? copy.anonymous;
}
