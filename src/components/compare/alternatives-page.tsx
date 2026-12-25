import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PROSE_BODY, PROSE_LINK, PROSE_MAIN, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { AppStoreButton } from "@/components/brand/app-store-button";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import type { LandingLocale } from "@/components/landing/landing-copy";
import { formatLongDate } from "@/lib/format";
import { SITE_URL } from "@/lib/site-url";

import { alternativesCopy, alternativesJsonLd, alternativesSources } from "./alternatives";
import { COMPARISON_CHECKED_ON } from "./comparison";

/** Which app to use instead of CityStrides, by need, and when to stay with it. */
export function AlternativesPage({ locale }: { locale: LandingLocale }) {
  const copy = alternativesCopy[locale];

  return (
    <main className={PROSE_MAIN}>
      <JsonLd data={alternativesJsonLd(locale, SITE_URL, COMPARISON_CHECKED_ON)} />
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href={copy.home.href} label={copy.home.label} />
      </header>

      <div className="flex flex-col gap-3">
        <p className="eyebrow text-ember">{copy.eyebrow}</p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance">{copy.title}</h1>
        <p className={PROSE_BODY}>{copy.intro}</p>
        <p className="text-sm text-muted-foreground">
          {copy.checked.before}
          <time dateTime={COMPARISON_CHECKED_ON}>{formatLongDate(COMPARISON_CHECKED_ON, locale)}</time>
          {copy.checked.after}{" "}
          <Link href={copy.other.href} hrefLang={copy.other.hrefLang} lang={copy.other.hrefLang} className={PROSE_LINK}>
            {copy.other.label}
          </Link>
        </p>
      </div>

      <section aria-labelledby="why" className="flex flex-col gap-3">
        <h2 id="why" className={PROSE_SECTION_TITLE}>
          {copy.whyTitle}
        </h2>
        <p className={PROSE_BODY}>{copy.why}</p>
      </section>

      <section aria-labelledby="alternatives" className="flex flex-col gap-6">
        <h2 id="alternatives" className={PROSE_SECTION_TITLE}>
          {copy.listTitle}
        </h2>
        <ol className="flex flex-col gap-6">
          {copy.alternatives.map(({ name, pick, text, href }) => (
            <li key={name} className="flex flex-col gap-1">
              <h3 className="text-lg font-semibold tracking-tight">
                {href ? (
                  <a href={href} lang="en" className={PROSE_LINK}>
                    {name}
                  </a>
                ) : (
                  name
                )}{" "}
                <span className="font-medium text-muted-foreground">{pick}</span>
              </h3>
              <p className={PROSE_BODY}>{text}</p>
            </li>
          ))}
        </ol>
        <p className={PROSE_BODY}>
          <Link href={copy.compare.href} className={PROSE_LINK}>
            {copy.compare.label}
          </Link>
        </p>
      </section>

      <section aria-labelledby="stay" className="flex flex-col gap-3">
        <h2 id="stay" className={PROSE_SECTION_TITLE}>
          {copy.stayTitle}
        </h2>
        <p className={PROSE_BODY}>{copy.stay}</p>
      </section>

      <section aria-labelledby="move" className="flex flex-col gap-3">
        <h2 id="move" className={PROSE_SECTION_TITLE}>
          {copy.moveTitle}
        </h2>
        <p className={PROSE_BODY}>{copy.move}</p>
      </section>

      <div>
        <AppStoreButton source="compare" locale={locale} />
      </div>

      <section aria-labelledby="sources" className="flex flex-col gap-4">
        <h2 id="sources" className={PROSE_SECTION_TITLE}>
          {copy.sourcesTitle}
        </h2>
        <ul className="flex flex-col gap-2 text-base text-muted-foreground">
          {alternativesSources(locale).map(({ label, href }) => (
            <li key={href}>
              <a href={href} className={PROSE_LINK}>
                {label}
              </a>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">{copy.disclaimer}</p>
      </section>
    </main>
  );
}
