import type { LandingLocale } from "@/components/landing/landing-copy";
import { ALTERNATIVES_PAIR, COMPARE_PAIR } from "@/lib/language-alternates";
import { typesetFrench } from "@/lib/typography/french-spacing";

import { APP_SOURCES, sourceLinks } from "./app-sources";

export type AlternativesCopy = {
  path: string;
  home: { href: string; label: string };
  other: { href: string; hrefLang: LandingLocale; label: string };
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  title: string;
  /** The answer first: which app for whom, in the words an answer engine can quote. */
  intro: string;
  /** Sentence around `COMPARISON_CHECKED_ON`. */
  checked: { before: string; after: string };
  whyTitle: string;
  why: string;
  listTitle: string;
  alternatives: readonly { name: string; pick: string; text: string; href?: string }[];
  stayTitle: string;
  stay: string;
  moveTitle: string;
  move: string;
  compare: { href: string; label: string };
  sourcesTitle: string;
  disclaimer: string;
};

const SOURCES = [
  APP_SOURCES.cityStridesHome,
  APP_SOURCES.cityStridesPricing,
  APP_SOURCES.cityStridesSupporter,
  APP_SOURCES.myRunMapAppStore,
  APP_SOURCES.myRunMapGooglePlay,
  APP_SOURCES.wandrerPricing,
  APP_SOURCES.wandrerAppStore,
  APP_SOURCES.streetFerretHome,
  APP_SOURCES.streetFerretPricing,
  APP_SOURCES.streetProofAppStore,
  APP_SOURCES.wayfillHome,
];

export const alternativesSources = (locale: LandingLocale) => sourceLinks(SOURCES, locale);

export const alternativesCopy: Record<LandingLocale, AlternativesCopy> = {
  en: {
    path: ALTERNATIVES_PAIR.en,
    home: { href: "/", label: "Home" },
    other: { href: ALTERNATIVES_PAIR.fr, hrefLang: "fr", label: "Lire en français" },
    metaTitle: "CityStrides alternatives, by what you need · Cityfil",
    metaDescription:
      "Six CityStrides alternatives for running every street: Cityfil, MyRunMap, Wandrer, StreetFerret, StreetProof and Wayfill, with prices, limits and sources.",
    eyebrow: "Alternatives",
    title: "CityStrides alternatives: which one fits you",
    intro:
      "On an iPhone, with an Apple Watch or Strava, Cityfil is the free alternative that also plans the run: it draws a loop through the streets you have not run and calls the turns aloud. On Android, look at MyRunMap. If you ride as well, Wandrer. To count walks without Strava, StreetProof or Wayfill. We make Cityfil, so its limits are on this page too.",
    checked: { before: "Facts about the other apps come from their own public pages, last read on ", after: "." },
    whyTitle: "Why look for another app",
    why: "CityStrides is a website: it reads the runs your watch or phone recorded, and does not guide you while you run. Its Route Builder, for planning through incomplete streets, is part of the paid Supporter plan ($5 a month or $50 a year). It counts runs and walks, not rides.",
    listTitle: "The alternatives",
    alternatives: [
      {
        name: "Cityfil",
        pick: "for having each run planned and spoken, for free",
        text: "iPhone and web. You give a distance; it draws a loop from where you stand through streets you have not run, and the iPhone calls each turn with the screen locked. Percentage, leaderboard and titles for each city. Free, with no paid plan. Limits: on the web a Strava account is required, Garmin watches go through Strava, there is no Android app, only runs and trail runs count, and its community is small.",
      },
      {
        name: "MyRunMap",
        pick: "for Android, or Garmin without Strava",
        text: "iPhone and Android. It imports from Strava or Garmin, or records the run itself, and shows a percentage and a leaderboard for each city. Its route builder through missing streets is in Premium, from $2.99 a month.",
        href: APP_SOURCES.myRunMapAppStore.href,
      },
      {
        name: "Wandrer",
        pick: "for riding as well as running",
        text: "Web, and iPhone since September 2026. It scores every new road, on foot and by bike, across towns, regions and countries. Free for 50 past activities, then $40 a year.",
        href: "https://wandrer.earth/",
      },
      {
        name: "StreetFerret",
        pick: "for a simple map of your Strava runs and rides",
        text: "Web. Street-by-street maps and leaderboards from Strava, without ads. Free for 10 cities, then $4 a month.",
        href: APP_SOURCES.streetFerretHome.href,
      },
      {
        name: "StreetProof",
        pick: "for your Apple Health history, without an account",
        text: "iPhone and Apple Watch. It puts every run already in Apple Health on one map. Percentages for each city are in its paid upgrade.",
        href: APP_SOURCES.streetProofAppStore.href,
      },
      {
        name: "Wayfill",
        pick: "for walking as well as running, without Strava",
        text: "iPhone and Apple Watch. It imports Apple Health, GPX, FIT and TCX files, and counts walks. Free for your home city and its neighbours; other cities and generated routes are in Pro, from $4.99 a month.",
        href: APP_SOURCES.wayfillHome.href,
      },
    ],
    stayTitle: "When to stay with CityStrides",
    stay: "If you want the largest community, stay: its home page counts more than 94,000 people and 108,000 cities. It also reads the most trackers (Garmin, Coros, Polar, Suunto, Runkeeper, MapMyFitness and Strava), counts walks, and its free plan has no limit on activities or cities.",
    moveTitle: "Can you use both?",
    move: "Yes. Cityfil reads your runs from Apple Health or Strava, so your first map already holds the runs you made before, and CityStrides keeps syncing as usual. The two percentages will differ: CityStrides counts points along a street, while Cityfil measures how much of each piece of street you ran along.",
    compare: { href: COMPARE_PAIR.en, label: "See Cityfil, CityStrides, Wandrer, MyRunMap and others side by side" },
    sourcesTitle: "Sources",
    disclaimer:
      "CityStrides, MyRunMap, Wandrer, StreetFerret, StreetProof and Wayfill are trademarks of their owners; Cityfil is not affiliated with them.",
  },
  fr: typesetFrench({
    path: ALTERNATIVES_PAIR.fr,
    home: { href: "/fr", label: "Accueil" },
    other: { href: ALTERNATIVES_PAIR.en, hrefLang: "en", label: "Read in English" },
    metaTitle: "Alternatives à CityStrides, selon ton besoin · Cityfil",
    metaDescription:
      "Six alternatives à CityStrides pour courir toutes les rues : Cityfil, MyRunMap, Wandrer, StreetFerret, StreetProof et Wayfill, avec prix, limites et sources.",
    eyebrow: "Alternatives",
    title: "Alternatives à CityStrides : laquelle te convient",
    intro:
      "Sur iPhone, avec une Apple Watch ou Strava, Cityfil est l'alternative gratuite, et en français, qui prépare aussi la sortie : elle trace une boucle par les rues que tu n'as pas courues et annonce les virages. Sur Android, regarde MyRunMap. Si tu roules aussi, Wandrer. Pour compter aussi tes marches sans Strava, StreetProof ou Wayfill. Cityfil, c'est nous : ses limites sont donc aussi sur cette page.",
    checked: {
      before: "Les informations sur les autres applis viennent de leurs propres pages publiques, lues le ",
      after: ".",
    },
    whyTitle: "Pourquoi chercher une autre appli",
    why: "CityStrides est un site web : il lit les sorties enregistrées par ta montre ou ton téléphone, et ne te guide pas pendant la course. Son Route Builder, pour préparer un parcours par les rues incomplètes, fait partie de l'offre payante Supporter (5 $ par mois ou 50 $ par an). Il compte la course et la marche, pas le vélo.",
    listTitle: "Les alternatives",
    alternatives: [
      {
        name: "Cityfil",
        pick: "pour des sorties tracées et guidées à la voix, gratuitement",
        text: "iPhone et web. Tu donnes une distance ; elle trace une boucle depuis là où tu es, par des rues que tu n'as pas courues, et l'iPhone annonce chaque virage, écran verrouillé. Pourcentage, classement et titres pour chaque ville. Gratuit, sans offre payante. Ses limites : sur le web, un compte Strava est obligatoire, les montres Garmin passent par Strava, il n'y a pas d'app Android, seules la course et le trail comptent, et sa communauté est petite.",
      },
      {
        name: "MyRunMap",
        pick: "pour Android, ou Garmin sans Strava",
        text: "iPhone et Android. Elle importe depuis Strava ou Garmin, ou enregistre la course elle-même, et donne un pourcentage et un classement par ville. Son créateur de parcours par les rues manquantes est dans l'offre Premium, à partir de 2,99 $ par mois.",
        href: APP_SOURCES.myRunMapAppStore.href,
      },
      {
        name: "Wandrer",
        pick: "pour rouler autant que courir",
        text: "Web, et iPhone depuis septembre 2026. Il compte chaque route nouvelle, à pied et à vélo, par ville, région et pays. Gratuit pour 50 activités passées, puis 40 $ par an.",
        href: "https://wandrer.earth/",
      },
      {
        name: "StreetFerret",
        pick: "pour une simple carte de tes sorties Strava, à pied et à vélo",
        text: "Web. Des cartes rue par rue et des classements à partir de Strava, sans publicité. Gratuit pour 10 villes, puis 4 $ par mois.",
        href: APP_SOURCES.streetFerretHome.href,
      },
      {
        name: "StreetProof",
        pick: "pour ton historique Apple Santé, sans compte",
        text: "iPhone et Apple Watch. Elle met sur une carte toutes les courses déjà dans Apple Santé. Le pourcentage par ville est dans son offre payante.",
        href: APP_SOURCES.streetProofAppStore.href,
      },
      {
        name: "Wayfill",
        pick: "pour marcher autant que courir, sans Strava",
        text: "iPhone et Apple Watch. Elle importe Apple Santé et les fichiers GPX, FIT et TCX, et compte la marche. Gratuit pour ta ville et ses voisines ; les autres villes et les parcours générés sont dans l'offre Pro, à partir de 4,99 $ par mois.",
        href: APP_SOURCES.wayfillHome.href,
      },
    ],
    stayTitle: "Quand rester sur CityStrides",
    stay: "Si tu veux la plus grande communauté, reste : sa page d'accueil compte plus de 94 000 personnes et 108 000 villes. C'est aussi lui qui lit le plus de sources (Garmin, Coros, Polar, Suunto, Runkeeper, MapMyFitness et Strava), il compte la marche, et son offre gratuite ne limite ni les activités ni les villes.",
    moveTitle: "Peut-on utiliser les deux ?",
    move: "Oui. Cityfil lit tes courses d'Apple Santé ou de Strava : ta première carte contient déjà tes anciennes sorties, et CityStrides continue de se synchroniser comme avant. Les deux pourcentages seront différents : CityStrides compte des points le long d'une rue, Cityfil mesure la part de chaque tronçon que tu as longée.",
    compare: { href: COMPARE_PAIR.fr, label: "Voir Cityfil, CityStrides, Wandrer, MyRunMap et les autres côte à côte" },
    sourcesTitle: "Sources",
    disclaimer:
      "CityStrides, MyRunMap, Wandrer, StreetFerret, StreetProof et Wayfill sont des marques de leurs propriétaires ; Cityfil n'a aucun lien avec eux.",
  }) as AlternativesCopy,
};

/** The page as a schema.org list of apps, in the order it recommends them. */
export function alternativesJsonLd(locale: LandingLocale, siteUrl: string, checkedOn: string) {
  const copy = alternativesCopy[locale];
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: copy.title,
    description: copy.metaDescription,
    inLanguage: locale,
    url: `${siteUrl}${copy.path}`,
    dateModified: checkedOn,
    author: { "@type": "Organization", name: "Cityfil", url: siteUrl },
    mainEntity: {
      "@type": "ItemList",
      itemListElement: copy.alternatives.map(({ name, text }, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: { "@type": "SoftwareApplication", name, description: text },
      })),
    },
  };
}
