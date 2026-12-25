import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PROSE_BODY, PROSE_LINK, PROSE_MAIN, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { AppStoreButton } from "@/components/brand/app-store-button";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import type { LandingLocale } from "@/components/landing/landing-copy";

import { guideCopy } from "./guide-copy";
import { guideJsonLd } from "./guide-json-ld";

/** How to run every street of a city: a method that works with any tool, and where Cityfil does a step. */
export function GuidePage({ locale }: { locale: LandingLocale }) {
  const copy = guideCopy[locale];

  return (
    <main className={PROSE_MAIN}>
      <JsonLd data={guideJsonLd(locale)} />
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

      <section aria-labelledby="steps" className="flex flex-col gap-6">
        <h2 id="steps" className={PROSE_SECTION_TITLE}>
          {copy.stepsTitle}
        </h2>
        <ol className="flex flex-col gap-6">
          {copy.steps.map((step, index) => (
            <li key={step.name} className="flex gap-4">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ember/15 text-sm font-semibold text-ember"
              >
                {index + 1}
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="text-lg font-semibold tracking-tight">{step.name}</h3>
                <p className={PROSE_BODY}>{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="plan" className="flex flex-col gap-3">
        <h2 id="plan" className={PROSE_SECTION_TITLE}>
          {copy.planTitle}
        </h2>
        {copy.plan.map((paragraph) => (
          <p key={paragraph} className={PROSE_BODY}>
            {paragraph}
          </p>
        ))}
      </section>

      <section aria-labelledby="time" className="flex flex-col gap-3">
        <h2 id="time" className={PROSE_SECTION_TITLE}>
          {copy.timeTitle}
        </h2>
        <p className={PROSE_BODY}>{copy.timeText}</p>
      </section>

      <section aria-labelledby="tools" className="flex flex-col gap-4">
        <h2 id="tools" className={PROSE_SECTION_TITLE}>
          {copy.toolsTitle}
        </h2>
        <ul className="flex flex-col gap-3">
          {copy.tools.map((tool) => (
            <li key={tool.name} className={PROSE_BODY}>
              <a href={tool.href} className={`${PROSE_LINK} font-semibold`}>
                {tool.name}
              </a>
              {/* French sets a space before the colon. */}
              {locale === "fr" ? " : " : ": "}
              {tool.text}
            </li>
          ))}
        </ul>
        <p className={PROSE_BODY}>
          <Link href={copy.compare.href} className={PROSE_LINK}>
            {copy.compare.label}
          </Link>
        </p>
      </section>

      <div>
        <AppStoreButton source="guide" locale={locale} />
      </div>
    </main>
  );
}
