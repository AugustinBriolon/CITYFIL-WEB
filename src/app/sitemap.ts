import type { MetadataRoute } from "next";

import { articlePath, BLOG_PATH } from "@/components/blog/blog-paths";
import { CITIES_PATH, GENERATOR_PATH, RANKINGS_PATH } from "@/components/city/city-copy";
import {
  ALTERNATIVES_PAIR,
  COMPARE_PAIR,
  GUIDE_PAIR,
  HOME_PAIR,
  languageAlternates,
  PRESS_PAIR,
  type PagePair,
} from "@/lib/language-alternates";
import { SITE_URL } from "@/lib/site-url";
import { listArticles } from "@/server/content/articles";

/** Both languages of a page, each listing the whole hreflang set. */
function pairEntries(pair: PagePair): MetadataRoute.Sitemap {
  const languages = languageAlternates(pair, SITE_URL);
  return [
    { url: languages.en, alternates: { languages } },
    { url: languages.fr, alternates: { languages } },
  ];
}

/** The public pages a visitor can land on without an account. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return [
    ...pairEntries(HOME_PAIR),
    ...pairEntries(GUIDE_PAIR),
    ...pairEntries(COMPARE_PAIR),
    ...pairEntries(ALTERNATIVES_PAIR),
    { url: `${SITE_URL}/support` },
    { url: `${SITE_URL}/privacy` },
    { url: `${SITE_URL}${CITIES_PATH}` },
    { url: `${SITE_URL}${RANKINGS_PATH}` },
    { url: `${SITE_URL}${GENERATOR_PATH}` },
    { url: `${SITE_URL}${BLOG_PATH}` },
    ...pairEntries(PRESS_PAIR),
    ...(await listArticles()).map((article) => ({
      url: `${SITE_URL}${articlePath(article.slug)}`,
      lastModified: article.updated,
    })),
  ];
}
