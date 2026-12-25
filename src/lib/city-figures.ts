import { formatLongDate } from "@/lib/format";

/**
 * How much Cityfil had mapped on a given day, read from the live city hub (`/fr/courir`). Dated on every page
 * that shows it. `public/llms.txt` repeats the sentence: a test keeps the two together.
 */
export const CITY_FIGURES = {
  asOf: "2026-12-25",
  importedCities: 2226,
  /** Kilometres of street in a few well-known cities, as imported from OpenStreetMap. */
  streetKilometers: [
    { city: "Paris", kilometers: 1531 },
    { city: "Marseille", kilometers: 1535 },
    { city: "Amsterdam", kilometers: 2117 },
    { city: "Rotterdam", kilometers: 2069 },
  ],
} as const;

type FigureLocale = "en" | "fr";

/** "Paris (1,531 km of streets), Marseille (1,535 km), … and Rotterdam (2,069 km)" in the reader's language. */
export function cityStreetKilometersList(locale: FigureLocale): string {
  const number = new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-GB");
  const ofStreets = locale === "fr" ? " km de rues" : " km of streets";
  const items = CITY_FIGURES.streetKilometers.map(
    ({ city, kilometers }, index) => `${city} (${number.format(kilometers)}${index === 0 ? ofStreets : " km"})`,
  );
  return new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
}

/** The day the figures were read, written out in the reader's language. */
export function cityFiguresDate(locale: FigureLocale): string {
  return formatLongDate(CITY_FIGURES.asOf, locale);
}
