import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PROSE_LINK, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { AppStoreButton } from "@/components/brand/app-store-button";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import { FounderQuote } from "@/components/brand/founder-quote";
import type { LandingLocale } from "@/components/landing/landing-copy";
import { formatLongDate } from "@/lib/format";

import { COMPARED_APPS, COMPARISON_CHECKED_ON, comparisonCopy, comparisonSources } from "./comparison";
import { comparisonJsonLd } from "./comparison-json-ld";

const CELL = "border-t border-border px-4 py-3 text-left align-top";

/** An honest comparison with the other every-street apps, Cityfil's limits included. */
export function ComparePage({ locale }: { locale: LandingLocale }) {
  const copy = comparisonCopy[locale];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-12 px-6 pt-[max(3rem,env(safe-area-inset-top,0px))] pb-[max(3rem,env(safe-area-inset-bottom,0px))] sm:pt-[max(4rem,env(safe-area-inset-top,0px))]">
      <JsonLd data={comparisonJsonLd(locale)} />
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href={copy.home.href} label={copy.home.label} />
      </header>

      <div className="flex max-w-3xl flex-col gap-3">
        <p className="eyebrow text-ember">{copy.eyebrow}</p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance">{copy.title}</h1>
        <p className="text-base leading-relaxed text-muted-foreground">{copy.intro}</p>
        <p className="text-sm text-muted-foreground">
          {copy.checked.before}
          <time dateTime={COMPARISON_CHECKED_ON}>{formatLongDate(COMPARISON_CHECKED_ON, locale)}</time>
          {copy.checked.after}{" "}
          <Link href={copy.other.href} hrefLang={copy.other.hrefLang} lang={copy.other.hrefLang} className={PROSE_LINK}>
            {copy.other.label}
          </Link>
        </p>
      </div>

      <div className="max-w-3xl">
        <FounderQuote locale={locale} className="text-xl" />
      </div>

      <section aria-labelledby="table" className="flex flex-col gap-4">
        <h2 id="table" className={PROSE_SECTION_TITLE}>
          {copy.tableTitle}
        </h2>
        {/* Six columns of sentences cannot fit a phone: the table scrolls sideways inside its own box. */}
        <div
          className="overflow-x-auto rounded-[1.5rem] bg-white/[0.07]"
          tabIndex={0}
          role="region"
          aria-labelledby="table"
        >
          <table className="w-full min-w-[60rem] border-collapse text-sm leading-relaxed">
            <thead>
              <tr>
                <td className="px-4 py-3" />
                {COMPARED_APPS.map((app) => (
                  <th key={app} scope="col" lang="en" className="px-4 py-3 text-left text-base font-semibold">
                    {app}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {copy.rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row" className={`${CELL} w-40 font-semibold`}>
                    {row.label}
                  </th>
                  {row.values.map((value, index) => (
                    <td key={COMPARED_APPS[index]} className={`${CELL} text-muted-foreground`}>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="picks" className="flex max-w-3xl flex-col gap-4">
        <h2 id="picks" className={PROSE_SECTION_TITLE}>
          {copy.picksTitle}
        </h2>
        <ul className="flex flex-col gap-3 text-base leading-relaxed text-muted-foreground">
          {copy.picks.map(({ app, when }) => (
            <li key={app}>
              <span className="font-semibold text-foreground">{app}</span> {when}
            </li>
          ))}
        </ul>
        <p className="text-base">
          <Link href={copy.alternatives.href} className={PROSE_LINK}>
            {copy.alternatives.label}
          </Link>
        </p>
      </section>

      <section aria-labelledby="limits" className="flex max-w-3xl flex-col gap-4">
        <h2 id="limits" className={PROSE_SECTION_TITLE}>
          {copy.limitsTitle}
        </h2>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-base leading-relaxed text-muted-foreground">
          {copy.limits.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="sources" className="flex max-w-3xl flex-col gap-4">
        <h2 id="sources" className={PROSE_SECTION_TITLE}>
          {copy.sourcesTitle}
        </h2>
        <ul className="flex flex-col gap-2 text-base text-muted-foreground">
          {comparisonSources(locale).map(({ label, href }) => (
            <li key={href}>
              <a href={href} className={PROSE_LINK}>
                {label}
              </a>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">{copy.disclaimer}</p>
      </section>

      <div>
        <AppStoreButton source="compare" locale={locale} />
      </div>
    </main>
  );
}
