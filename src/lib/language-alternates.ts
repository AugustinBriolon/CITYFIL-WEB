/** A page that exists in both languages: the English path also serves as `x-default`. */
export type PagePair = { en: string; fr: string };

export const HOME_PAIR: PagePair = { en: "/", fr: "/fr" };
export const GUIDE_PAIR: PagePair = { en: "/run-every-street", fr: "/fr/courir-toutes-les-rues" };
export const COMPARE_PAIR: PagePair = { en: "/compare", fr: "/fr/compare" };
export const ALTERNATIVES_PAIR: PagePair = { en: "/citystrides-alternatives", fr: "/fr/alternatives-citystrides" };
export const PRESS_PAIR: PagePair = { en: "/press", fr: "/fr/presse" };

/** hreflang map for a page pair, prefixed with `origin` when absolute URLs are needed (sitemap). */
export function languageAlternates({ en, fr }: PagePair, origin = "") {
  const url = (path: string) => (origin && path === "/" ? origin : `${origin}${path}`);
  return { en: url(en), fr: url(fr), "x-default": url(en) };
}

/** `alternates` metadata for one language of a page pair: its canonical plus the hreflang map. */
export function pageAlternates(pair: PagePair, locale: keyof PagePair) {
  return { canonical: pair[locale], languages: languageAlternates(pair) };
}
