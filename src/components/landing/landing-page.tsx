import { Crown, Flag, Medal } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { capsuleClassName } from "@/components/app/capsule";
import { JsonLd } from "@/components/app/json-ld";
import { AppStoreButton } from "@/components/brand/app-store-button";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import { FounderQuote } from "@/components/brand/founder-quote";

import { AnswerList } from "./answer-list";
import { landingCopy, type LandingLocale } from "./landing-copy";
import { landingJsonLd } from "./landing-json-ld";
import { LandingStage } from "./landing-stage";
import { StreetStage } from "./street-stage";
import { BLOG_PATH } from "@/components/blog/blog-paths";
import { CITIES_PATH } from "@/components/city/city-copy";
import { PRESS_PATH } from "@/components/press/press-page";
import { GUIDE_PAIR } from "@/lib/language-alternates";

const LINK =
  "rounded-md text-sm text-muted-foreground transition-colors duration-150 ease-out outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";
/** Header actions take the app's glass capsule; the one that opens the app is ember. */
const NAV_BUTTON =
  "inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-semibold transition-[background-color,scale] duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.96]";
const NAV_GLASS = `${NAV_BUTTON} glass-panel can-hover:hover:bg-card/90`;
const TITLE_ICONS = [Flag, Medal, Crown] as const;

/** Public home: what Cityfil is, shown with a city's real streets and the app's own screens. */
/** `signInHref` comes from the page: the web app lives on its own host in production. */
export function LandingPage({ locale, signInHref = "/login" }: { locale: LandingLocale; signInHref?: string }) {
  const copy = landingCopy[locale];
  const home = locale === "fr" ? "/fr" : "/";

  return (
    <LandingStage>
      <JsonLd data={landingJsonLd(locale)} />
      <header className="absolute inset-x-0 top-0 z-20 mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 pt-[max(1.25rem,env(safe-area-inset-top,0px))]">
        <Link
          href={home}
          aria-label="Cityfil"
          className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CityfilLogo className="text-base" />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-2">
          <Link
            href={locale === "fr" ? "/" : "/fr"}
            hrefLang={locale === "fr" ? "en" : "fr"}
            aria-label={copy.nav.otherLocale}
            className={`${NAV_GLASS} w-10 px-0 text-lg`}
          >
            <span aria-hidden="true">{copy.nav.otherFlag}</span>
          </Link>
          <Link href="/support" className={`${NAV_GLASS} max-sm:hidden`}>
            {copy.nav.support}
          </Link>
          <Link href={signInHref} className={`${NAV_BUTTON} bg-ember text-white can-hover:hover:bg-ember/90`}>
            {copy.nav.signIn}
          </Link>
        </nav>
      </header>

      <main>
        {/* One map for the whole story: it stays in place while the words scroll past and change what it shows. */}
        <section className="relative">
          <StreetStage copy={copy} locale={locale} />
          <div className="relative -mt-[100svh]">
            <div
              data-scene="hero"
              className="flex min-h-[100svh] items-end pb-16 wide:items-center wide:pb-0 short:pb-8"
            >
              <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 short:gap-4">
                <h1 className="max-w-2xl text-5xl leading-[1.02] font-semibold tracking-tight text-balance sm:text-7xl short:text-4xl sm:short:text-5xl">
                  {copy.hero.title}
                </h1>
                <p className="max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground short:text-base">
                  {copy.hero.body}
                </p>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                  <AppStoreButton source="landing" locale={locale} />
                  <Link href={signInHref} className={capsuleClassName("ember", "h-12 min-h-12")}>
                    {copy.nav.signIn}
                  </Link>
                </div>
                <p className="max-w-xl text-sm leading-relaxed text-pretty text-muted-foreground">
                  {copy.hero.definition}
                </p>
                <p className="text-sm text-muted-foreground">{copy.hero.facts}</p>
              </div>
            </div>
            {copy.scenes.map((scene) => (
              <article
                key={scene.id}
                data-scene={scene.id}
                className="flex min-h-[100svh] items-end pb-6 wide:items-center wide:pb-0 short:pb-3"
              >
                <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
                  <div className="glass-panel flex max-w-md flex-col gap-3 rounded-[1.625rem] p-6 wide:max-w-[min(28rem,42vw)] wide:border-0 wide:bg-transparent wide:p-0 wide:backdrop-blur-none short:gap-2 short:p-5">
                    <p className="eyebrow text-ember">{scene.eyebrow}</p>
                    <h2 className="text-3xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl short:text-2xl sm:short:text-3xl">
                      {scene.title}
                    </h2>
                    <p className="text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg short:text-sm sm:short:text-sm">
                      {scene.body}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="titles" className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-6 py-28">
          <div className="flex flex-col gap-4">
            <p data-reveal className="eyebrow text-ember">
              {copy.titles.eyebrow}
            </p>
            <h2
              id="titles"
              data-reveal
              className="max-w-2xl text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl"
            >
              {copy.titles.title}
            </h2>
            <p data-reveal className="text-lg text-muted-foreground">
              {copy.titles.body}
            </p>
          </div>
          <ul className="grid gap-4 md:grid-cols-3">
            {copy.titles.items.map((item, index) => {
              const Icon = TITLE_ICONS[index] ?? Flag;
              return (
                <li key={item.name} data-reveal className="flex flex-col gap-3 rounded-[1.5rem] bg-white/[0.07] p-6">
                  <Icon className="size-6 text-gold" aria-hidden="true" />
                  <h3 className="text-xl font-semibold tracking-tight">{item.name}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{item.body}</p>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="answers" className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 pb-28">
          <h2 id="answers" data-reveal className="text-4xl font-semibold tracking-tight sm:text-5xl">
            {copy.answers.title}
          </h2>
          <AnswerList items={copy.answers.items} />
        </section>

        <section data-reveal className="mx-auto w-full max-w-3xl px-6 pb-28">
          <FounderQuote locale={locale} className="text-2xl sm:text-3xl" />
        </section>

        <section className="mx-auto flex w-full max-w-6xl flex-col items-center gap-6 px-6 pb-28 text-center">
          <h2
            data-reveal
            className="max-w-2xl text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl"
          >
            {copy.closing.title}
          </h2>
          <p data-reveal className="text-lg text-muted-foreground">
            {copy.closing.body}
          </p>
          <div data-reveal>
            <AppStoreButton source="landing" locale={locale} />
          </div>
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-6 border-t border-border px-6 py-8 pb-[max(2rem,env(safe-area-inset-bottom,0px))]">
        <nav aria-label="Footer" className="flex flex-wrap gap-5">
          <Link href="/support" className={LINK}>
            {copy.footer.support}
          </Link>
          <Link href={GUIDE_PAIR[locale]} className={LINK}>
            {copy.footer.guide}
          </Link>
          {copy.footer.press && (
            <Link href={PRESS_PATH} className={LINK}>
              {copy.footer.press}
            </Link>
          )}
          {copy.footer.blog && (
            <Link href={BLOG_PATH} className={LINK}>
              {copy.footer.blog}
            </Link>
          )}
          {copy.footer.cities && (
            <Link href={CITIES_PATH} className={LINK}>
              {copy.footer.cities}
            </Link>
          )}
          <Link href={locale === "fr" ? "/fr/compare" : "/compare"} className={LINK}>
            {copy.footer.compare}
          </Link>
          <Link href="/privacy" className={LINK}>
            {copy.footer.privacy}
          </Link>
          <Link href={signInHref} className={LINK}>
            {copy.footer.web}
          </Link>
        </nav>
        <div className="flex flex-wrap items-center gap-5">
          <a href="https://www.openstreetmap.org/copyright" className={`${LINK} text-xs`}>
            Map data © OpenStreetMap contributors
          </a>
          <Image src="/brand/strava/powered-by-strava-white.svg" alt="Powered by Strava" width={130} height={13} />
          <p className="text-sm text-muted-foreground">© 2026 Cityfil</p>
        </div>
      </footer>
    </LandingStage>
  );
}
