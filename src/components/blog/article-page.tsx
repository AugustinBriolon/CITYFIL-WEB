import { BackLink } from "@/components/app/back-link";
import { JsonLd } from "@/components/app/json-ld";
import { PROSE_BODY, PROSE_MAIN } from "@/components/app/prose";
import { AppStoreButton } from "@/components/brand/app-store-button";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import type { Article } from "@/lib/content/article";
import { formatLongDate } from "@/lib/format";
import { SITE_URL } from "@/lib/site-url";

import { ArticleBody } from "./article-body";
import { articlePath, BLOG_PATH } from "./blog-paths";

/** One blog article: title, byline with its dates, body. Props only. */
export function ArticlePage({ article }: { article: Article }) {
  const url = `${SITE_URL}${articlePath(article.slug)}`;
  const updated = article.updated !== article.published;
  return (
    <main className={PROSE_MAIN}>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          headline: article.title,
          description: article.description,
          url,
          mainEntityOfPage: url,
          inLanguage: "fr",
          datePublished: article.published,
          dateModified: article.updated,
          author: { "@type": "Person", name: article.author },
          publisher: { "@type": "Organization", name: "Cityfil", url: SITE_URL },
        }}
      />
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href={BLOG_PATH} label="Blog" />
      </header>
      <article className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h1 className="text-4xl font-semibold tracking-tight text-balance">{article.title}</h1>
          <p className={PROSE_BODY}>{article.description}</p>
          <p className="text-xs text-muted-foreground">
            Par {article.author}, publié le {formatLongDate(article.published, "fr")}
            {updated && `, mis à jour le ${formatLongDate(article.updated, "fr")}`}
          </p>
        </div>
        <ArticleBody blocks={article.blocks} />
      </article>
      <div>
        <AppStoreButton source="blog" locale="fr" />
      </div>
    </main>
  );
}
