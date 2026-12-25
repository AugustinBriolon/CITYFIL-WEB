import type { LandingLocale } from "@/components/landing/landing-copy";

type AppSource = { href: string; label: Record<LandingLocale, string> };

/**
 * The public pages our claims about other apps were read from, last read on `COMPARISON_CHECKED_ON`. Pages that make
 * such a claim list the ones they used.
 */
export const APP_SOURCES = {
  cityStridesHome: {
    href: "https://citystrides.com/",
    label: { en: "CityStrides home page", fr: "Accueil de CityStrides (en anglais)" },
  },
  cityStridesPricing: {
    href: "https://citystrides.com/pricing",
    label: { en: "CityStrides pricing", fr: "Tarifs de CityStrides (en anglais)" },
  },
  cityStridesSupporter: {
    href: "https://citystrides.com/supporter-features",
    label: { en: "CityStrides Supporter features", fr: "Fonctions Supporter de CityStrides (en anglais)" },
  },
  wandrerFaq: {
    href: "https://wandrer.earth/faq",
    label: { en: "Wandrer frequently asked questions", fr: "Questions fréquentes de Wandrer (en anglais)" },
  },
  wandrerPricing: {
    href: "https://wandrer.earth/subscriptions/new",
    label: { en: "Wandrer pricing", fr: "Tarifs de Wandrer (en anglais)" },
  },
  wandrerRoutes: {
    href: "https://news.wandrer.earth/2026/04/02/chinese-postman-routing.html",
    label: { en: "Wandrer's route generator", fr: "Le générateur de parcours de Wandrer (en anglais)" },
  },
  wandrerAppStore: {
    href: "https://apps.apple.com/app/id1612829967",
    label: { en: "Wandrer on the App Store", fr: "Wandrer sur l'App Store" },
  },
  myRunMapAppStore: {
    href: "https://apps.apple.com/us/app/myrunmap-run-every-street/id6469438118",
    label: { en: "MyRunMap on the App Store", fr: "MyRunMap sur l'App Store (en anglais)" },
  },
  myRunMapGooglePlay: {
    href: "https://play.google.com/store/apps/details?id=com.myrunmap",
    label: { en: "MyRunMap on Google Play", fr: "MyRunMap sur Google Play" },
  },
  streetFerretHome: {
    href: "https://www.streetferret.com/",
    label: { en: "StreetFerret home page", fr: "Accueil de StreetFerret (en anglais)" },
  },
  streetFerretPricing: {
    href: "https://www.streetferret.com/pricing",
    label: { en: "StreetFerret pricing", fr: "Tarifs de StreetFerret (en anglais)" },
  },
  runYourCityAppStore: {
    href: "https://apps.apple.com/app/id6741329078",
    label: { en: "Run Your City on the App Store", fr: "Run Your City sur l'App Store" },
  },
  streetProofAppStore: {
    href: "https://apps.apple.com/app/id6764345712",
    label: { en: "StreetProof on the App Store", fr: "StreetProof sur l'App Store" },
  },
  wayfillHome: {
    href: "https://wayfill.app/",
    label: { en: "Wayfill home page", fr: "Accueil de Wayfill (en anglais)" },
  },
} satisfies Record<string, AppSource>;

/** Sources as links, with their text in the page's language. */
export const sourceLinks = (sources: readonly AppSource[], locale: LandingLocale) =>
  sources.map(({ href, label }) => ({ href, label: label[locale] }));
