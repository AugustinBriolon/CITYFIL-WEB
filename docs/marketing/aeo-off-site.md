# Off-site answer-engine drafts

Drafts to publish by hand from the founder's own accounts. Nothing here is posted automatically.
Method and sources: [aeo-resources](https://github.com/wespreadjam/aeo-resources) (`practical.md`,
`how-ai-engines-cite.md`). Facts match `public/llms.txt` and `src/lib/city-figures.ts`: update all three together.

## 1. AlternativeTo listing

Why: alternativeto.net is cited by answer engines on three compare prompts of the 8 December baseline
("Cityfil vs CityStrides", "CityStrides alternative", "alternative à CityStrides").
Where: <https://alternativeto.net/> → "Add application" (needs an account). Then, on each competitor's page, suggest
Cityfil as an alternative: CityStrides and Wandrer are listed there; check whether Run Your City and StreetProof
are before suggesting them.

- **Name:** Cityfil
- **Website:** https://cityfil.run
- **Platforms:** iPhone, Online (AlternativeTo's label for web apps)
- **App Store link:** https://apps.apple.com/app/id6819734478
- **Licence:** Free, proprietary
- **Category:** Sports & Fitness → Run Trackers (the category CityStrides is in)
- **Tags:** running, street-completion, every-street, strava, apple-health, route-planner, openstreetmap
- **Features to tick:** Strava integration, Route planning, Turn-by-turn navigation, Voice guidance, Leaderboards,
  OpenStreetMap, Dark mode (only those the form offers)
- **Short description (139 characters, under the 160 limit):**
  Shows what percentage of each city you have run, from Apple Health or Strava, and plans your next run through the
  streets you have not run.
- **Description:**
  Cityfil is a free street-completion running app for iPhone and the web. It reads your runs from Apple Health or Strava, shows what
  percentage of each city's streets you have run, and plans a loop of the distance you choose through streets you
  have not run yet. On iPhone, a voice calls every turn with the screen locked.

  Streets come from OpenStreetMap and are cut into pieces of 50 m at most; a piece counts once 85% of it lies within
  20 m of a run. Each city has a leaderboard and three titles: Founder (first to run every street), Conqueror
  (finished the city in the fewest kilometres) and Keeper (ran the most of it this month). 2226 cities were mapped by
  25 December 2026.

  Compared with CityStrides: Cityfil plans each run for you and guides it by voice; CityStrides has the larger
  community, more trackers and counts walks too.

  Limits: no Android app (the web app works on Android, without voice), iOS 26 or later on iPhone, a Strava account is required on the web,
  Garmin watches go through Strava, and only runs and trail runs count.

- **Screenshots:** reuse the App Store screenshots (map with run and unrun streets, route planner, voice guidance,
  city leaderboard).

## 1b. CB Insights profile

Why: the 8 December baseline found CB Insights cited on four compare prompts ("Cityfil vs CityStrides",
"CityStrides alternative", "CityStrides ou Wandrer", "alternative à CityStrides"); its CityStrides page lists
competitors, and Cityfil is not among them.
Checked on 8 December 2026: CB Insights has no self-serve way to add a company. There is no Cityfil profile, and
the only entry point is "Claim Your Profile: Submit Your Analyst Briefing Request" on existing profiles, a form that
asks for first name, last name, email, company name and URL so their team can review it. The draft below is kept for
that briefing, or for when Cityfil gets picked up by their own data.

Nothing below is invented; headquarters, status and founder name were confirmed by the founder.

- **Company name:** Cityfil
- **Website:** https://cityfil.run
- **Founded:** 2026
- **Headquarters:** Paris, France
- **Status:** Private, bootstrapped (no outside funding)
- **Industry / sector:** Consumer · Sports & Fitness · Mobile apps
- **Tags:** running, street completion, every street, Strava, route planning, OpenStreetMap
- **Business model:** Free app
- **Platforms:** iOS (App Store), web app
- **Competitors to list:** CityStrides, Wandrer, Run Your City, StreetProof
- **Short description (one sentence, third person):**
  Cityfil is a free street-completion running app for iPhone and the web that reads a runner's past runs, from Apple Health or Strava,
  shows the percentage of each city's streets they have run, and plans runs through the streets they have not.
- **Long description:**
  Cityfil turns a runner's past runs, from Apple Health or Strava, into a map of every street they have run, city by city, with a
  completion percentage for each. Streets come from OpenStreetMap and are cut into pieces of 50 m at most; a piece
  counts once 85% of it lies within 20 m of a run. Given a distance, the app draws a loop from where the runner
  stands through streets they have not run yet, and on iPhone it calls each turn aloud. Each city has a leaderboard
  and three titles: Founder, Conqueror and Keeper. Cityfil had mapped 2226 cities by 25 December 2026. It is
  available in English and French.
- **Founder:** Augustin, founder (first name only, as on the site)
- **Contact:** contact@cityfil.run (the address the site already publishes)

## 2. App Store subtitle (30 characters at most)

Why: App Store listings dominate results for "app to run every street"; the subtitle is the indexed phrase.

| Language | Option                         | Characters | Note                                           |
| -------- | ------------------------------ | ---------: | ---------------------------------------------- |
| EN       | Run every street. Own the map. |         30 | Recommended: carries the query, stays distinct |
| EN       | Every street run, on one map   |         28 | Closest to the site's headline                 |
| EN       | Run every street in your city  |         29 | Exact query, but Run Your City already uses it |
| FR       | Cours chaque rue de ta ville   |         28 | Recommended                                    |
| FR       | Toutes les rues de ta ville    |         27 | Closest to the site's headline                 |
| FR       | Chaque rue courue, une carte   |         28 |                                                |

Also put "run every street" / "courir toutes les rues" in the first sentence of the description and in keywords.

## 3. CityStrides forum and Reddit

Why: Perplexity cites Reddit in about 47% of answers (`how-ai-engines-cite.md`), and the 8 December baseline found
CityStrides' own forum (community.citystrides.com) cited on four "how" prompts (8, 12, 15, 17).

### CityStrides forum: what was checked on 8 December 2026

- It is CityStrides' own Discourse forum, run by its founder. Its guidelines ban spam and ask to "avoid even the
  appearance" of it; there is no explicit rule on mentioning other apps.
- Its founder is building automatic route generation himself: "Automatically Generate Routes" (Ideas, 75 posts,
  last active 28 November 2026) has an "Area" route builder in private beta. **Do not post about Cityfil there**: it
  would read as poaching in the competitor's own feature thread.
- The right place is "What's Your Navigation Setup?" (General, 39 posts, last reply 5 April 2026), where runners
  already share third-party tools (Footpath, RideWithGPS, printed maps). Post once, from your own account, and
  answer replies.

### Draft for "What's Your Navigation Setup?"

> Here's mine, with a disclosure first: I built Cityfil, a free iPhone and web app for this step.
>
> - **Plan:** I give a distance and Cityfil draws a loop from where I'm standing through streets I haven't run yet,
>   based on the runs I already have. When only scattered streets are left, it gathers them into one loop.
> - **Navigate:** the iPhone calls each turn out loud with the screen locked, so the phone stays in my pocket.
> - **Track:** it can read the same Strava runs, so CityStrides keeps syncing as usual. Cityfil does its own matching on OpenStreetMap, so the two percentages won't be identical.
>
> Limits: no Android app (the web app works there, without voice), and runs come from Strava or, on iPhone, Apple Health; a Garmin watch goes through Strava. Questions and bug reports welcome.

Rules for posting: one post, your own account, disclosure in the first line, no link unless someone asks (the name
is searchable), and never in CityStrides' feature-request or support threads.

### Reddit

Communities to read first (confirm each exists and allows it): r/running, r/Strava, r/CityStrides, r/wandrer,
r/courseapied (French). Answer the question before naming Cityfil, and say you built it every time.

- **"How do I track which streets I've run?"**
  Lead with the general method (any tool that matches GPS traces to OpenStreetMap streets), name CityStrides as the
  established option, then: "I built Cityfil for the part I was missing: it plans the next loop through the streets
  left and calls the turns on iPhone. Free, with Strava or Apple Health on iPhone, no Android."
- **"CityStrides alternative?" / "Wandrer vs CityStrides?"**
  Say what each is best at (CityStrides: biggest community, many trackers; Wandrer: bike and regions), link
  https://cityfil.run/compare, and state Cityfil's limits yourself.
- **French, r/courseapied: « Une appli pour courir toutes les rues de sa ville ? »**
  « CityStrides est la référence, avec la plus grosse communauté. J'ai développé Cityfil pour ce qui me manquait :
  l'app trace la boucle par les rues qui restent et annonce les virages sur iPhone. Gratuit, avec Strava ou Apple Santé sur iPhone,
  pas d'Android. Comparatif honnête ici : https://cityfil.run/fr/compare »

## 4. Founder quote

Published on the landing and the comparison pages, signed "Augustin, founder of Cityfil". The approved wording
lives in `src/components/brand/founder-quote.tsx`; reuse it as it is when quoting the founder elsewhere.

## 5. Monthly measurement

Run the same 20 prompts on ChatGPT, Perplexity, Claude and Google AI Mode; record present, cited (URL), accurate.

- Buyer: "best app to run every street in my city" · « meilleure appli pour courir toutes les rues de sa ville »
- Compare: "Cityfil vs CityStrides" · « CityStrides ou Wandrer, lequel choisir »
- Execute: "how do I plan a run through streets I haven't run" · « comment voir le pourcentage de ma ville couru »
- Edge: "does Cityfil work on Android" · « Cityfil fonctionne sans Strava ? »

## 6. Press release (data story)

Send with each data story, from the founder's address, to running media (Runner's World France, Jogging
International, L'Équipe running pages) and to the local press of the cities it ranks (Le Parisien, actu.fr local
editions). Attach nothing; link the press page.

> **Objet : Paris compte 1 531 km de rues : au moins 154 sorties pour toutes les courir**
>
> Combien de temps faut-il pour courir toutes les rues de Paris ? Cityfil, application gratuite de course à pied
> créée à Paris en 2026, a fait le calcul à partir d'OpenStreetMap : 1 531 km de rues, 4 797 rues, soit au moins
> 154 sorties de 10 km, environ trois ans à une sortie par semaine.
>
> Cityfil lit les courses des coureurs, depuis Apple Santé ou Strava, et affiche, ville par ville, la part des rues qu'ils ont courues.
> Son classement des villes les plus courues est mis à jour chaque jour : https://cityfil.run/fr/courir/classement
>
> Chiffres, citation, visuels et contact : https://cityfil.run/fr/presse
>
> Augustin, fondateur de Cityfil

Check the figures on the live pages the day you send it: they change.

## 7. Running clubs

Find clubs and run crews on the city pages' rankings, on Strava clubs of the city, and on the federation's club
finder. Write to one club at a time, from the founder's account; one message, no follow-up spam.

> Bonjour,
>
> Je suis Augustin, je développe Cityfil, une appli gratuite qui montre quelle part des rues d'une ville on a déjà
> courue, à partir d'Apple Santé ou de Strava. La page de {ville} donne ses chiffres, trois boucles prêtes à courir avec leur GPX, et
> un badge que vous pouvez afficher sur votre site s'il vous plaît : {lien vers la page de la ville}
>
> Si le club veut un défi commun (toutes les rues de {ville} en une saison, par exemple), je suis preneur de vos
> retours.
>
> Augustin

## 8. Wikidata

Why: answer engines use Wikidata to recognise an entity; a consistent item links the site, the App Store and the
founder. Wikidata deletes items without public references: create it once a press article or a listing (App Store,
AlternativeTo) exists, and cite it.

Statements to add (check every identifier on Wikidata before saving):

| Property                        | Value                          |
| ------------------------------- | ------------------------------ |
| instance of (P31)               | mobile app (Q620615)           |
| main subject (P921)             | running (Q105674)              |
| operating system (P306)         | iOS (Q48493)                   |
| official website (P856)         | https://cityfil.run            |
| Apple App Store app ID (P3861)  | 6819734478                     |
| inception (P571)                | 2026                           |
| country of origin (P495)        | France (Q142)                  |
| language of work or name (P407) | French (Q150), English (Q1860) |
| based on (P144)                 | OpenStreetMap (Q936)           |

- **Label (fr)**: Cityfil · **Description (fr)**: application de course à pied qui suit les rues courues dans chaque ville
- **Label (en)**: Cityfil · **Description (en)**: running app that tracks the streets run in each city

Then add the item's URL to `sameAs` in the site's Organization JSON-LD (`src/components/press/press-page.tsx`).

## 9. OpenStreetMap wiki

Why: the OSM wiki lists services built on OSM data, a fitting and lasting link. Check the current page names first
(a list of OSM-based services, and the sport or running pages), add one row, and follow the table's own format.

> **Cityfil** — https://cityfil.run — Running app (iPhone, web) that matches a runner's Strava history to OSM streets
> (`highway` ways, split into 50 m pieces) and shows the share of each city run; plans loops through unrun streets.
> Street data © OpenStreetMap contributors, ODbL.
