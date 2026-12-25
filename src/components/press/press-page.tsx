import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PROSE_BODY, PROSE_LINK, PROSE_MAIN, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import { FounderQuote } from "@/components/brand/founder-quote";
import { CITIES_PATH, RANKINGS_PATH } from "@/components/city/city-copy";
import type { LandingLocale } from "@/components/landing/landing-copy";
import { PRIVACY_CONTACT_EMAIL } from "@/components/privacy/privacy-policy";
import { IOS_APP_STORE_URL } from "@/lib/ios-app-store";
import { SITE_URL } from "@/lib/site-url";

import { pressCopy } from "./press-copy";

const numberFormat = { en: new Intl.NumberFormat("en-GB"), fr: new Intl.NumberFormat("fr-FR") };

/** What a journalist or a blogger needs to write about Cityfil without asking. Props only. */
export function PressPage({ cityCount, locale }: { cityCount: number; locale: LandingLocale }) {
  const copy = pressCopy[locale];
  return (
    <main className={PROSE_MAIN}>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Cityfil",
          description: copy.facts[0],
          url: SITE_URL,
          logo: `${SITE_URL}/brand/cityfil/app-icon.svg`,
          foundingDate: "2026",
          foundingLocation: { "@type": "Place", name: "Paris, France" },
          founder: { "@type": "Person", name: "Augustin" },
          email: PRIVACY_CONTACT_EMAIL,
          sameAs: [IOS_APP_STORE_URL],
        }}
      />
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href={copy.home.href} label={copy.home.label} />
      </header>
      <div className="flex flex-col gap-3">
        <p className="eyebrow text-ember">{copy.eyebrow}</p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance">{copy.title}</h1>
        <p className={PROSE_BODY}>{copy.intro}</p>
        <p className="text-sm">
          <Link href={copy.other.href} hrefLang={copy.other.hrefLang} lang={copy.other.hrefLang} className={PROSE_LINK}>
            {copy.other.label}
          </Link>
        </p>
      </div>

      <section aria-labelledby="facts" className="flex flex-col gap-3">
        <h2 id="facts" className={PROSE_SECTION_TITLE}>
          {copy.factsTitle}
        </h2>
        <ul className={`${PROSE_BODY} flex list-disc flex-col gap-2 pl-6`}>
          {copy.facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="figures" className="flex flex-col gap-3">
        <h2 id="figures" className={PROSE_SECTION_TITLE}>
          {copy.figuresTitle}
        </h2>
        <p className={PROSE_BODY}>
          {numberFormat[locale].format(cityCount)} {copy.figures.pages} (
          <Link href={CITIES_PATH} className={PROSE_LINK}>
            {copy.figures.list}
          </Link>
          ). {copy.figures.streets}{" "}
          <Link href={RANKINGS_PATH} className={PROSE_LINK}>
            {copy.figures.rankings}
          </Link>{" "}
          {copy.figures.reuse}
        </p>
      </section>

      <section aria-labelledby="quote" className="flex flex-col gap-3">
        <h2 id="quote" className={PROSE_SECTION_TITLE}>
          {copy.quoteTitle}
        </h2>
        <FounderQuote locale={locale} className="text-lg" />
      </section>

      <section aria-labelledby="visuals" className="flex flex-col gap-3">
        <h2 id="visuals" className={PROSE_SECTION_TITLE}>
          {copy.visualsTitle}
        </h2>
        <ul className={`${PROSE_BODY} flex list-disc flex-col gap-2 pl-6`}>
          <li>
            <a href="/brand/cityfil/app-icon.svg" download className={PROSE_LINK}>
              {copy.visuals.logo}
            </a>
          </li>
          <li>
            <a href={copy.visuals.screenshot.href} download className={PROSE_LINK}>
              {copy.visuals.screenshot.label}
            </a>
          </li>
          <li>
            <a href={IOS_APP_STORE_URL} className={PROSE_LINK}>
              {copy.visuals.store}
            </a>
          </li>
        </ul>
      </section>

      <section aria-labelledby="contact" className="flex flex-col gap-3">
        <h2 id="contact" className={PROSE_SECTION_TITLE}>
          {copy.contactTitle}
        </h2>
        <p className={PROSE_BODY}>
          {copy.contact.who}{" "}
          <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`} className={PROSE_LINK}>
            {PRIVACY_CONTACT_EMAIL}
          </a>
          . {copy.contact.delay}
        </p>
      </section>
    </main>
  );
}
