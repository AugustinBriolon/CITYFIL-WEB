import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PROSE_BODY, PROSE_LINK, PROSE_MAIN, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import { formatLongDate } from "@/lib/format";
import { SITE_URL } from "@/lib/site-url";
import type { CityListing, CityRankingsData } from "@/server/cities/public-city-pages";

import { CITIES_PATH, cityPath, kilometres, RANKINGS_PATH } from "./city-copy";

type Row = { city: CityListing; value: string };

function RankingTable({
  id,
  title,
  caption,
  column,
  rows,
  empty,
}: {
  id: string;
  title: string;
  caption: string;
  column: string;
  rows: Row[];
  empty: string;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className={PROSE_SECTION_TITLE}>
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className={PROSE_BODY}>{empty}</p>
      ) : (
        <table className="w-full text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="w-10 py-2 font-normal">
                #
              </th>
              <th scope="col" className="py-2 font-normal">
                Ville
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                {column}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ city, value }, index) => (
              <tr key={city.slug} className="border-t border-border">
                <td className="py-2 text-muted-foreground tabular-nums">{index + 1}</td>
                <td className="py-2">
                  <Link href={cityPath(city.slug)} className={PROSE_LINK}>
                    {city.name}
                  </Link>
                </td>
                <td className="py-2 text-right font-semibold tabular-nums">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Cities ranked by street length. Props only. */
export function CityRankingsPage({ data }: { data: CityRankingsData }) {
  const date = formatLongDate(data.asOf, "fr");
  return (
    <main className={PROSE_MAIN}>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Dataset",
          name: "Classement des villes par longueur de leurs rues",
          description: "Longueur des rues praticables à pied de chaque ville, d’après OpenStreetMap.",
          url: `${SITE_URL}${RANKINGS_PATH}`,
          dateModified: data.asOf,
          inLanguage: "fr",
          license: "https://opendatacommons.org/licenses/odbl/1-0/",
          isBasedOn: "https://www.openstreetmap.org",
          creator: { "@type": "Organization", name: "Cityfil", url: SITE_URL },
        }}
      />
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href={CITIES_PATH} label="Toutes les villes" />
      </header>
      <div className="flex flex-col gap-3">
        <p className="eyebrow text-ember">Classement au {date}</p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance">Les villes qui ont le plus de rues</h1>
        <p className={PROSE_BODY}>
          Combien de kilomètres de rues y a-t-il à courir dans chaque ville&nbsp;? Le classement est recalculé chaque
          jour à partir des rues d’OpenStreetMap.
        </p>
      </div>
      <RankingTable
        id="plus-grandes"
        title="Les plus grands réseaux de rues"
        caption="Villes classées par longueur de leurs rues"
        column="Rues"
        rows={data.largest.map((city) => ({ city, value: `${kilometres(city.streetLengthMeters)} km` }))}
        empty="Aucune ville cartographiée pour l’instant."
      />
      <section aria-labelledby="methode" className="flex flex-col gap-3">
        <h2 id="methode" className={PROSE_SECTION_TITLE}>
          Méthode
        </h2>
        <p className={PROSE_BODY}>
          Les rues viennent d’OpenStreetMap. Seules celles que l’on peut courir à pied comptent, sur toute leur
          longueur. Les données peuvent être reprises en citant Cityfil et OpenStreetMap.
        </p>
      </section>
    </main>
  );
}
