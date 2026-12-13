# SEO, GEO and AEO audit — 13 December 2026

Audit of the live site `cityfil.run`, its code and its presence in search and answer engines. Follows
`seo-geo-brief.md` (9 December) and `aeo-baseline-2026-12-08.md`: it measures what was built since, and what still
keeps Cityfil out of results. Scope set by the owner: no pure marketing (no ads, no posting campaigns, no outreach).
What remains is engineering, content generated from the product's own data, and one-time factual registrations.

## 1. Verdict

The site is technically sound and five days old. Nothing found blocks crawling. Three things keep it invisible:

1. **Nobody can tell whether Google has indexed it.** 2,844 URLs were published between 9 and 11 December; no
   Search Console figure is readable from this workspace, and a web search for the brand returns only the GitHub
   repository.
2. **No other site mentions Cityfil.** Every off-site draft in `aeo-off-site.md` is still a draft. A new domain with
   2,844 pages and no inbound link gets crawled slowly and indexed partially.
3. **The city pages do not answer their own main query.** A page titled "Courir à Colombes" answers "Où courir à
   Colombes ?" with "Partout où il y a des rues que tu n'as jamais courues". Komoot, which holds that result today,
   names Parc Pierre Lagravère and Parc du Chemin-de-l'Île with distances.

| Area                         | State                                                                  |
| ---------------------------- | ---------------------------------------------------------------------- |
| Crawl access, robots, status | Good. One defect: unknown addresses answer 307 to the home page        |
| Tags, canonical, hreflang    | Good on every page read                                                |
| Structured data              | Good on home, city, compare, guide, blog. None on hub and département  |
| Content                      | City pages carry real figures but miss the "where to run" answer       |
| Indexing                     | Unknown (no Search Console access here)                                |
| Links and mentions           | None found                                                             |
| Answer engines               | 0 of 20 prompts on 8 December; brand still unknown to web search today |

## 2. What was checked, and what was found

### 2.1 Crawl and index access (live, 13 December)

| Check                                                                                             | Result                                                                                                                               |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `http://` to `https://`, trailing slash                                                           | 308 to the clean address. Good                                                                                                       |
| `www.cityfil.run`                                                                                 | **Does not resolve.** A link or a typed address with `www` is lost                                                                   |
| `robots.txt`                                                                                      | Open to all, private paths blocked, answer-engine crawlers named                                                                     |
| Googlebot, Bingbot, OAI-SearchBot, GPTBot, PerplexityBot, ClaudeBot, Claude-SearchBot user agents | All get 200 on a city page and a loop page: the firewall lets them in (user-agent test only, not from their real addresses)          |
| `sitemap-index.xml`                                                                               | 2 sitemaps: 15 URLs, and 2,829 URLs (684 cities, 2,052 loops, 92 départements, rankings)                                             |
| Unknown city `/fr/courir/ville-inexistante-xyz`                                                   | Real 404. Good                                                                                                                       |
| Any other unknown address (`/nope-xyz`, `/llms-full.txt`)                                         | **307 to the home page**, by design (`src/app/(en)/[...missing]/page.tsx`). Search engines read this as a soft 404 and keep retrying |
| `app.cityfil.run`                                                                                 | Every public path redirects to `/globe`; no duplicate content                                                                        |
| Old hosts (`planet-run.vercel.app`, `cityfil.vercel.app`)                                         | 404. No duplicate                                                                                                                    |
| Google site verification                                                                          | Present as a DNS record: a Search Console property exists                                                                            |
| Bing Webmaster Tools, IndexNow                                                                    | No trace in code or DNS                                                                                                              |
| Time to first byte                                                                                | 0.15 to 0.36 s on 14 pages                                                                                                           |
| Core Web Vitals                                                                                   | **Not measured**: the public PageSpeed quota was exhausted                                                                           |

### 2.2 Tags and structured data (12 pages read)

- `lang`, canonical, `x-default`, title template, Smart App Banner: present and correct on every page.
- Too long: description of the French guide (184 characters), of the rankings (180), title of `/fr/compare` (72).
- No social image on loop pages and blog articles (`og:image` empty).
- Hub `/fr/courir` and département pages have no structured data (a breadcrumb and an item list fit).
- `Organization` has no `sameAs` linking the App Store listing and other profiles.
- Hub, generator and press page are served `no-store`: each crawler visit reads the database.

### 2.3 Content

| Family         |    Pages | Words (sample) | Finding                                                                                                                                                                                |
| -------------- | -------: | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| City           |      684 | 600 to 660     | Real figures, street list, loops, FAQ. No park, riverside or track named. Indexed from a street count alone: about 500 have no runner (692 imported, 184 with a runner on 12 December) |
| Loop           |    2,052 | 230 to 280     | Thin: a street list and a GPX. No elevation, no surface, no landmark                                                                                                                   |
| Département    |       92 | about 320      | A list of links. Fine as navigation                                                                                                                                                    |
| Blog           |        3 | about 290      | Short next to the pages that rank for the same searches                                                                                                                                |
| Guide, compare |        4 | 520 to 670     | Sound. The compare title targets "Cityfil vs…", which nobody searches yet                                                                                                              |
| Foreign cities | about 20 | —              | Amsterdam, Antwerpen, Sevilla, Helsinki are served in French only, under "Courir à Antwerpen". Neither a French nor a Dutch searcher types that                                        |

Missing pages the brief planned: methodology, about, an English city template, a "CityStrides alternative" page.

### 2.4 Entity facts that disagree

Answer engines repeat what they find; today they find contradictions.

| Source                                         | Says                                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Hub `/fr/courir`                               | 680 cities                                                                                              |
| `llms.txt`                                     | "99 cities were mapped by 26 November 2026"; no blog, press or rankings                                 |
| GitHub repository (first result for the brand) | Website field `planet-run.vercel.app` (dead), no description, "pilot in Colombes / La Garenne-Colombes" |
| App Store (France)                             | "Cityfil – Courir sa ville", subtitle "Coche chaque rue que tu cours", 2 ratings                        |
| App Store (United States)                      | "Cityfil – Run Your Whole City", 0 ratings                                                              |

### 2.5 Search and answer engines (web search, United States index, 13 December)

| Query                                         | Cityfil                                                           | Who answers                                             |
| --------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------- |
| `"cityfil.run"`                               | GitHub repository only                                            | —                                                       |
| Cityfil running app streets Strava            | GitHub repository only; the answer says no released app was found | CityStrides, Run Your City, Wandrer                     |
| courir à Colombes parcours running            | Absent                                                            | Komoot (25 routes, named parks), Finishers, Visorando   |
| appli pour courir toutes les rues de sa ville | Absent                                                            | App Store listings: Run Your City, MyRunMap, StreetSole |

New since the baseline: `get-everystreet.com/compare` and `appsforstrava.com` (a directory with a CityStrides page
and a "Wandrer or CityStrides" article) now appear on compare searches. Cityfil is on neither.

## 3. Action plan

Ordered by what unblocks the rest. "Owner" means a step only the account holder can do.

### Step 1 — Know what is indexed (this week)

| #   | Action                                                                                                                                                  | Who   | Effort     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------- |
| 1   | Open Search Console, submit `https://cityfil.run/sitemap-index.xml`, read the Pages report (indexed, "crawled, not indexed", "discovered, not indexed") | Owner | 15 min     |
| 2   | Add the site to Bing Webmaster Tools (import from Search Console). Bing's index feeds ChatGPT search and Copilot                                        | Owner | 10 min     |
| 3   | Connect the Search Console property to Yony, so the figures can be read from here each week                                                             | Owner | 5 min      |
| 4   | Add IndexNow: a key file, and a ping when a city is imported or an article is published                                                                 | Code  | Half a day |
| 5   | Add `www.cityfil.run` in DNS and Vercel, redirected to the bare domain                                                                                  | Owner | 10 min     |

Nothing below can be judged without step 1: if Google reports most city pages as "crawled, not indexed", content
comes first; if "discovered, not indexed", links come first.

### Step 2 — Make the facts agree (one day)

| #   | Action                                                                                                                                                 | Who                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| 6   | Generate the city count and the page list of `llms.txt` from the database instead of a dated sentence; add blog, press and rankings                    | Code                        |
| 7   | GitHub repository: website `https://cityfil.run`, a one-line description, topics, and a README opening that matches `llms.txt` and links the App Store | Owner, text drafted by code |
| 8   | Add `sameAs` (App Store, GitHub, later Wikidata and AlternativeTo) to the `Organization` structured data                                               | Code                        |
| 9   | Answer unknown addresses with a real 404 page that links home, instead of a 307                                                                        | Code                        |

### Step 3 — Answer the query each page targets (two to three weeks)

| #   | Action                                                                                                                                                                                                                               | Why                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| 10  | **"Où courir à {ville}" block on the 684 city pages, from OpenStreetMap**: parks, riversides, tracks and greenways by name, with their length, and the FAQ answer rewritten from them. Planned in the brief (§6.2 item 8), not built | It is the page's main query and the one place a competitor is plainly better. One template change reaches every city |
| 11  | Loop pages: elevation gain, share of the loop in parks or along water, the landmark it starts from                                                                                                                                   | 2,052 pages at 230 words each are the likeliest to be left out of the index                                          |
| 12  | Decide the indexing threshold from Search Console after four weeks: keep all 684, or only cities with a runner or above a street length                                                                                              | Avoids guessing; the constant already exists (`MIN_STREETS_TO_INDEX`)                                                |
| 13  | Foreign cities: an English template (`/run/{city}`) with local names, or `noindex` until it exists                                                                                                                                   | A French page about Antwerpen ranks nowhere                                                                          |
| 14  | Methodology page (how a street counts, sources, update rhythm), in both languages                                                                                                                                                    | The "how does it work" prompts have no citable Cityfil page                                                          |
| 15  | "CityStrides alternative" page in both languages, drawn from the compare data                                                                                                                                                        | Prompts 7 and 10 of the baseline; the current title cannot match them                                                |
| 16  | A monthly figures page generated from the database (cities gaining most, streets never run) instead of short hand-written posts                                                                                                      | Original data is what both Google and answer engines quote; it costs no writing                                      |
| 17  | Small fixes: social image on loops and articles, three over-long tags, structured data on hub and départements, cache the hub and generator                                                                                          | Hygiene                                                                                                              |

### Step 4 — Be listed where engines look (one-time registrations, about two hours)

These are directory entries stating facts, not promotion. The texts exist in `aeo-off-site.md`.

| #   | Where                                                                       | Note                                                              |
| --- | --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 18  | AlternativeTo: add Cityfil, suggest it on the CityStrides and Wandrer pages | Cited on four compare prompts                                     |
| 19  | `appsforstrava.com` and Strava's own app directory                          | New finding; both list CityStrides                                |
| 20  | OpenStreetMap wiki, list of services using its data                         | A lasting, legitimate link                                        |
| 21  | Wikidata item                                                               | Only once one independent reference exists (AlternativeTo counts) |

Left out on purpose, as marketing: press releases, Reddit and forum posts, club outreach, Product Hunt.

## 4. How to tell it works

| Measure                                              | Source                                     | Read           |
| ---------------------------------------------------- | ------------------------------------------ | -------------- |
| City pages indexed out of 684                        | Search Console, Pages                      | Weekly         |
| Impressions on searches without the brand name       | Search Console                             | Weekly         |
| App Store taps from city, loop and blog pages        | Admin console, "App Store taps" (ADR 0061) | Weekly         |
| Present, cited, accurate on the 20 prompts           | `aeo-baseline-2026-12-08.md`, same order   | 8 January 2027 |
| Brand search returns `cityfil.run` first, not GitHub | Any search engine                          | 8 January 2027 |

Expect nothing before four weeks on a new domain; judge step 3 at eight to twelve weeks.

## 5. Limits of this audit

- Google's index was not read: no Search Console access from this workspace. Indexing status is unknown, not bad.
- No keyword volumes and no backlink data: no such tool was connected. Query choices rest on live results only.
- Core Web Vitals were not measured (PageSpeed quota exhausted). Response times were.
- Search checks used one web search index, United States region, on one day. ChatGPT, Perplexity, Claude and Google
  AI Mode were not queried directly.
- Crawler access was tested by user agent from one address, not from the crawlers' own networks.
- 14 pages were read out of 2,844; the families are templated, so the sample is representative of the template, not
  of every city's data.
