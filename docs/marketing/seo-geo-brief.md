# Brief SEO/GEO — Cityfil

Rédigé le 9 décembre 2026. Destinataire : le développeur qui réalise. Complète `aeo-off-site.md` et
`aeo-baseline-2026-12-08.md` (même dossier), sans les répéter.

> Rédigé en français : les mots-clés ciblés sont français et le brief est partagé tel quel. À traduire si le repo
> doit rester 100 % anglais.

---

## 1. Résumé exécutif

**Objectif.** Quand quelqu'un cherche où et comment courir dans sa ville, Cityfil apparaît en tête — dans Google et
dans les réponses des moteurs IA (ChatGPT, Perplexity, Google AI Overviews/AI Mode, Claude).

**Ambition réaliste.** Être n°1 sur « courir à Paris » face à paris.fr, Red Bull ou france.fr ne se gagnera pas en
quelques mois. Ce qui se gagne vite et à grande échelle :

- la **longue traîne géolocalisée** : « courir à Colombes », « parcours running Nanterre 10 km », « où courir à
  Rueil-Malmaison »… Pour les communes moyennes et petites, **la SERP est quasi vide** (pas de page mairie dédiée,
  pas d'article média) ;
- le **concept** « courir toutes les rues de sa ville », où personne ne répond en français (baseline AEO :
  « aucune appli trouvée ») ;
- les **requêtes data** que seul Cityfil peut chiffrer : « combien de km de rues à Paris », « combien de temps pour
  courir toutes les rues de Lyon ».

Une fois ces positions tenues sur des centaines de villes, l'autorité acquise permet d'attaquer les grandes villes.

**L'avantage décisif : des données que personne d'autre n'a.** Kilomètres de rues par ville (OSM découpé), part
courue par la communauté, rues jamais courues, classements, titres Founder/Conqueror/Keeper, boucles générées sur les
rues réelles. Google et les LLM récompensent l'**information originale** ; les concurrents publient tous la même
liste de 7 « spots » (parcs, quais).

**Les 5 chantiers, par ordre d'impact :**

1. **Pages ville programmatiques** (`/fr/courir/{ville}`) nourries par la base — le cœur du dispositif (§6).
2. **Correctifs techniques** : `lang` des pages FR, template de titre, `x-default`, Search Console + Bing,
   IndexNow (§8).
3. **Parcours suggérés publics par ville** (5/10/15 km, GPX) — la réponse directe à « parcours running {ville} ».
4. **Contenu éditorial et data stories** pour l'autorité et les liens (§7).
5. **GEO et off-site** : cohérence de l'entité, présence là où les IA puisent (§9, §10).

---

## 2. État des lieux (audit du code, 9 déc. 2026)

**Déjà en place — à conserver :**

| Élément                                                  | Où                                            | État                |
| -------------------------------------------------------- | --------------------------------------------- | ------------------- |
| Accueil EN + FR avec `alternates`                        | `src/app/page.tsx`, `src/app/fr/page.tsx`     | OK                  |
| Guide « courir toutes les rues » EN/FR                   | `src/app/(fr/)run-every-street`               | OK, à enrichir      |
| Comparatif CityStrides / Wandrer / Run Your City         | `src/app/(fr/)compare`                        | OK                  |
| `sitemap.ts` avec hreflang                               | `src/app/sitemap.ts`                          | **8 URL seulement** |
| `robots.ts` qui ouvre tout sauf app/API                  | `src/app/robots.ts`                           | OK                  |
| `llms.txt` factuel et daté                               | `public/llms.txt`                             | OK                  |
| JSON-LD (landing, guide, comparatif, citation fondateur) | `src/components/*/…JsonLd`                    | OK                  |
| OG image globale + par partage                           | `opengraph-image.tsx`, `share/.../og`         | OK                  |
| Pages de partage en `noindex`                            | `src/app/share/[areaId]/[userId]/page.tsx:41` | OK                  |
| Panel AEO de 20 prompts                                  | `docs/marketing/aeo-baseline-2026-12-08.md`   | 0/20 présent        |

**Manques :**

1. **Aucune page par ville.** Le site a 8 URL indexables ; il en faut des centaines puis des milliers pour capter
   « courir à {ville} ». Les données existent déjà en base (`areas`, `street_segments`, `city_conquests`,
   `user_cities`).
2. **`<html lang="en">` sur les pages françaises** (`src/app/layout.tsx`) : `/fr` enveloppe seulement un
   `<div lang="fr">`. Google et les lecteurs d'écran lisent l'anglais.
3. **Pas de `title.template`** : les titres ne portent pas la marque de façon homogène.
4. **Pas de `x-default`** dans les hreflang.
5. **Aucune page outil publique** (générateur de parcours sans compte), alors que « générateur de parcours running »
   est une requête à fort potentiel de liens.
6. **Pas de contenu éditorial récurrent** (blog/guides), donc peu de raisons d'obtenir des liens.
7. **Marque inconnue des moteurs IA** (baseline : 0/20).

---

## 3. Analyse du secteur et des SERP

### Qui se positionne aujourd'hui sur « courir à {ville} »

| Type d'acteur         | Exemples (SERP du 9 déc. 2026)                                              | Force                    | Faiblesse exploitable                                                  |
| --------------------- | --------------------------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------- |
| Collectivités         | paris.fr (fiches « Où courir 10 km à Paris »), lyon.fr                      | Autorité énorme          | Grandes villes seulement, quelques parcours, peu mis à jour            |
| Tourisme              | france.fr, visiterlyon.com                                                  | Autorité                 | Liste de spots, pas d'itinéraire                                       |
| Médias / marques      | Red Bull, On, Decathlon, campus.coach, runninglab.fr, lyoncapitale.fr       | Contenu soigné           | Même top 7 pour chaque ville, aucune donnée, rien sous 100 000 hab.    |
| Plateformes de tracés | VisuGPX, calculitineraires.fr, Strava Routes, Komoot, Openrunner, AllTrails | Volume de tracés         | Pages utilisateur fines, UX datée, aucune notion de « rues nouvelles » |
| Apps « every street » | CityStrides, Wandrer, Squadrats, Run Your City, StreetProof, Streets Walker | Communauté (CityStrides) | Anglophones, pas de pages ville FR optimisées, pas de planification    |

Sources consultées : [paris.fr — Où courir à Paris](https://www.paris.fr/dossiers/ou-courir-a-paris-243),
[paris.fr — 10 km Montsouris/Daumesnil](https://www.paris.fr/pages/ou-courir-10-km-a-paris-du-parc-montsouris-au-lac-daumesnil-31505),
[Red Bull — meilleurs parcours Paris](https://www.redbull.com/fr-fr/meilleurs-parcours-course-paris),
[runninglab.fr — Où courir à Lyon](https://runninglab.fr/ou-courir-a-lyon/),
[visiterlyon.com](https://www.visiterlyon.com/decouvrir/lyon-comme-vous-l-aimez/pour-les-sportifs/nos-meilleurs-spots-pour-courir-a-lyon),
[campus.coach](https://www.campus.coach/blog/ou-courir-a-lyon),
[VisuGPX Lyon](https://www.visugpx.com/itineraires/course-a-pied/rhone/lyon/),
[CityStrides](https://www.citystrides.com), [AlternativeTo — CityStrides](https://alternativeto.net/software/citystrides).

### Intentions de recherche

1. **« Où courir près de moi / à {ville} »** — locale, informationnelle. Attente : des lieux, des boucles, une carte.
2. **« Parcours {distance} {ville} »** — transactionnelle légère. Attente : un tracé prêt à suivre (GPX).
3. **« Varier mes sorties / courir toutes les rues »** — motivation. Attente : un défi, une méthode.
4. **« Appli pour… »** — choix d'outil. Attente : comparatif honnête.
5. **« Combien de rues / km à {ville} »** — curiosité data. Attente : un chiffre sourcé.

### L'angle mort à prendre

Personne ne répond **par commune**, **avec des données**, **et avec un parcours personnalisable**. Les concurrents
éditoriaux ne peuvent pas produire 1 000 pages ville utiles ; les plateformes de tracés en produisent mais sans
contexte. Cityfil peut faire les deux.

---

## 4. Stratégie de mots-clés

> **Volumes non mesurés dans ce brief** (pas d'outil de volume branché). Avant de coder les templates, valider les
> formulations dans Google Keyword Planner / Search Console / un outil type Semrush, et ajuster titres et H1 sur la
> variante dominante (« courir » vs « running » vs « footing » vs « jogging »).

| Cluster                  | Exemples de requêtes                                                                                             | Intention  | Page cible                                                                          | Priorité |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------- | -------- |
| **A. Ville**             | courir à {ville} · où courir à {ville} · running {ville} · footing {ville} · jogging {ville}                     | Locale     | `/fr/courir/{ville}`                                                                | P0       |
| **A'. Ville + distance** | parcours running {ville} · boucle 5 / 10 km {ville} · parcours course à pied {ville}                             | Tracé      | Bloc « parcours » de la page ville + `/fr/courir/{ville}/parcours-{n}-km` (phase 2) | P0       |
| **B. Concept**           | courir toutes les rues de sa ville · défi toutes les rues · run every street · every single street               | Défi       | `/fr/run-every-street` (renommer le slug FR, voir §5)                               | P0       |
| **C. Outil**             | générateur de parcours running · créer un parcours de course · itinéraire course à pied · appli parcours running | Outil      | `/fr/generateur-parcours` (nouvelle page publique)                                  | P1       |
| **C'. Strava**           | voir les rues courues Strava · heatmap Strava rues · pourcentage ville Strava                                    | Outil      | Guide + page dédiée « avec Strava »                                                 | P1       |
| **D. Motivation**        | varier ses parcours running · toujours le même parcours · idées de sortie running · courir en ville              | Info       | Articles (§7)                                                                       | P2       |
| **E. Data**              | combien de km de rues à {ville} · nombre de rues à {ville} · temps pour courir tout {ville}                      | Data       | Page ville (FAQ) + data stories                                                     | P1       |
| **F. Comparatif**        | alternative à CityStrides · CityStrides vs Wandrer · appli courir toutes les rues                                | Choix      | `/fr/compare` + pages « alternative à X »                                           | P1       |
| **G. Marque**            | cityfil · cityfil avis · cityfil android · cityfil gratuit · cityfil sans strava                                 | Navigation | Accueil + FAQ                                                                       | P0       |

**Règles de ciblage :**

- **Une requête principale = une page.** Pas deux pages sur « courir à Colombes ».
- Pages ville : requête principale dans `<title>`, H1, premier paragraphe, slug, `alt` de la carte.
- Variantes (« running », « footing ») dans H2, FAQ et texte — pas de bourrage.
- Anglais : mêmes templates sous `/run/{city}` pour les villes non françaises (Amsterdam, Rotterdam…). Néerlandais
  plus tard si le trafic le justifie.

---

## 5. Architecture du site et URLs

```
cityfil.run/
├── /                               accueil EN
├── /fr                             accueil FR
├── /fr/courir                      hub : toutes les villes, recherche, carte de France
│   ├── /fr/courir/departement/{slug-code}      ex. hauts-de-seine-92 (maillage)
│   └── /fr/courir/{ville-slug}                 ex. colombes, saint-denis-93
│       └── /fr/courir/{ville-slug}/parcours-{5|10|15}-km   (phase 2)
├── /fr/courir-toutes-les-rues      guide (redirige 301 depuis /fr/run-every-street)
├── /fr/generateur-parcours         outil public (phase 2)
├── /fr/compare                     comparatif (+ /fr/alternative-citystrides…)
├── /fr/blog/{slug}                 éditorial et data stories
├── /fr/methodologie                comment une rue compte, sources OSM, fréquence de mise à jour
├── /fr/a-propos                    fondateur, histoire, contact (E-E-A-T)
└── /run/{city}, /run-every-street, /compare, /blog…   miroir EN
```

**Règles :**

- **Slugs** : minuscules, sans accent, tirets (`saint-ouen-sur-seine`). En cas d'homonymie, suffixe du code
  département (`saint-denis-93`, `saint-denis-974`). Stocker le slug en base, unique, **stable** (jamais régénéré).
  Nécessite le code INSEE : importer le tag OSM `ref:INSEE` de la relation dans `areas`.
- **Slug FR du guide** : `run-every-street` est anglais sur une page française. Passer à `/fr/courir-toutes-les-rues`
  avec redirection 301 et mise à jour de `sitemap.ts`, `llms.txt`, liens internes.
- **Pas d'ID OSM dans les URL publiques.**
- **Fil d'Ariane** sur chaque page : Accueil › Courir › {Département} › {Ville}.
- Arrondissements (Paris, Lyon, Marseille) en phase 4 : `/fr/courir/paris/11e-arrondissement`.

---

## 6. Pages ville programmatiques (cœur du dispositif)

### 6.1 Règle anti-« contenu de masse »

Google sanctionne les pages générées en série sans valeur (politique _scaled content abuse_). Chaque page doit porter
des **données propres à la ville**, et seules les pages au-dessus d'un seuil sont indexées :

| Condition                                                                                      | Statut                                                                                         |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Ville importée (`street_length_meters > 0`) **et** ≥ 1 coureur ou ≥ 1 parcours suggéré calculé | `index, follow`, dans le sitemap                                                               |
| Ville au catalogue mais rues non importées                                                     | Page « pas encore cartographiée — cours-y pour la débloquer », `noindex, follow`, hors sitemap |
| Ville inconnue                                                                                 | 404 réel (statut HTTP 404, pas un 200)                                                         |

Le seuil exact est un paramètre unique (une constante) pour pouvoir l'ajuster.

### 6.2 Contenu de la page (ordre d'affichage)

1. **H1** : « Courir à {Ville} : {N} km de rues à découvrir »
2. **Chapô (40–60 mots, réponse directe)** : « {Ville} compte {N} km de rues praticables à pied réparties sur
   {R} rues. Les coureurs Cityfil en ont déjà couru {P} %. Pour tout faire à raison de 10 km par sortie, il faut
   environ {S} sorties. » — formulation pensée pour être reprise telle quelle par Google et les IA.
3. **Chiffres clés** (tableau HTML, pas une image) : km de rues, nombre de rues, % couvert par la communauté,
   nombre de coureurs, ville la plus proche, date des données.
4. **Carte statique** des rues (SVG/PNG pré-rendu, léger, avec `alt` descriptif) : rues courues par la communauté vs
   jamais courues. La carte interactive MapLibre se charge au clic, jamais au chargement (LCP).
5. **Parcours suggérés** : 3 boucles 5 / 10 / 15 km au départ d'un point connu (mairie, gare, parc principal),
   passant en priorité par les rues les moins courues. Distance, dénivelé, liste des rues, **export GPX**, bouton
   « l'ouvrir dans l'app ». Réutilise le planificateur existant (ADR 0017/0018/0025) ; calculées en tâche de fond et
   mises en cache, jamais à la requête.
6. **Rues jamais courues** : les 10 plus longues, par nom (contenu unique, très « citable »).
7. **Classement et titres** : Founder / Conqueror / Keeper et top 10 — **uniquement les profils publics**
   (ADR 0009, ADR 0033). Sinon « Aucun Founder pour l'instant : sois le premier ».
8. **Où courir à {Ville}** : parcs, berges, pistes — généré depuis les tags OSM (`leisure=park`, `track`, chemins
   le long de l'eau) avec leur longueur. Pour le top 20 des villes, un paragraphe rédigé à la main par-dessus
   (voir §7).
9. **FAQ ville** (5 questions, réponses chiffrées) :
   - Combien de km de rues y a-t-il à {Ville} ?
   - Combien de temps pour courir toutes les rues de {Ville} ?
   - Où courir à {Ville} ?
   - Quel parcours de 10 km faire à {Ville} ?
   - Quelle appli pour suivre les rues courues à {Ville} ?
10. **Villes voisines** (6 liens, frontières partagées — logique d'ADR 0022) + lien vers la page département.
11. **CTA** : « Voir les rues que tu as déjà courues à {Ville} » → connexion Strava / App Store.
12. **Pied de page data** : « Données OpenStreetMap, mises à jour le {date}. Méthodologie. »

### 6.3 Confidentialité (non négociable)

- Aucune trace individuelle publique. Les agrégats par rue n'apparaissent qu'à partir de **5 coureurs distincts**
  (sinon le tronçon est affiché comme « non couru »).
- Les zones de confidentialité Strava restent exclues (déjà le cas : seule la `summary_polyline` est utilisée).
- Les noms n'apparaissent que pour les profils publics.

### 6.4 Exigences techniques

- **Rendu statique + revalidation** (ISR, 24 h) ; pré-générer les ~200 villes les plus peuplées au build, le reste
  à la première visite. Lire `node_modules/next/dist/docs/` (Next 16 : cache components, API asynchrones) avant
  d'écrire le code.
- Les requêtes publiques passent par un repository dédié en lecture, mis en cache : **aucune requête PostGIS lourde
  par visite** (la base Neon est partagée avec la prod).
- `generateMetadata` par ville : `title` (≤ 60 car.) « Courir à {Ville} : {N} km de rues, parcours 5–15 km »,
  `description` (≤ 155 car.) chiffrée, `canonical`, `alternates.languages` si une version EN existe.
- **OG image dynamique** par ville (`opengraph-image.tsx` du segment) : nom, km, % couvert, silhouette des rues.
- JSON-LD (§8.4).
- Tests : unitaires sur le calcul des chiffres et sur la règle d'indexation (seuil) ; E2E Playwright sur une ville
  fixture (statut 200, H1, JSON-LD valide, `noindex` sous le seuil, 404 sur slug inconnu). Les E2E tournent sans
  vraie base en CI : prévoir une fixture.

### 6.5 Hub `/fr/courir` et pages département

- Hub : moteur de recherche de ville, carte de France des villes cartographiées, top villes par % couru, dernières
  villes ajoutées. Lien depuis l'accueil et le pied de page.
- Département : liste de ses villes avec km et %, classement inter-villes. Ces pages portent le maillage interne ;
  elles s'indexent dès qu'elles contiennent ≥ 3 villes indexables.

---

## 7. Stratégie de contenu

### 7.1 Piliers (pages longues, mises à jour chaque trimestre)

1. **Courir toutes les rues de sa ville** (existe) : ajouter « par où commencer », exemples chiffrés de villes,
   témoignages de coureurs, FAQ.
2. **Trouver un parcours de course à pied** : méthodes (boucle, aller-retour, rues nouvelles), outils comparés,
   lien vers le générateur.
3. **Courir en ville** : sécurité, feux, trottoirs, horaires, dénivelé urbain, courir la nuit.
4. **Méthodologie Cityfil** : comment une rue compte (tronçons de 50 m, 85 % à moins de 20 m), sources, limites.
   Page de référence que les IA citent pour « comment ça marche ».

### 7.2 Guides ville éditoriaux (top 20)

Paris, Marseille, Lyon, Toulouse, Nice, Nantes, Montpellier, Strasbourg, Bordeaux, Lille, Rennes, Reims,
Toulon, Saint-Étienne, Le Havre, Grenoble, Dijon, Angers, Nîmes, Villeurbanne. Pour chacune : 400–800 mots écrits
par un humain (spots, dénivelé, quais, clubs locaux, événements), **intégrés à la page ville** (pas une page à part,
pour ne pas se cannibaliser).

### 7.3 Data stories (moteur de liens et de presse)

| Sujet                                                                                | Pourquoi ça marche                                 |
| ------------------------------------------------------------------------------------ | -------------------------------------------------- |
| « Combien de temps pour courir toutes les rues de Paris ? »                          | Chiffre unique, question naturelle, reprise presse |
| « Les villes les plus “courables” de France » (km de rues / habitant, part de parcs) | Classement = backlinks locaux                      |
| « Les rues les plus courues de Paris / Lyon » (agrégé, ≥ 5 coureurs)                 | Curiosité locale, partage social                   |
| « Cityfil Running Index » mensuel : villes qui progressent le plus                   | Récurrence, fraîcheur                              |
| Bilan annuel (janvier) : km cumulés, villes terminées, Founders                      | Presse running + locale                            |

Chaque data story : chiffres dans un tableau HTML, méthode expliquée, date, graphique en image avec `alt`, version
courte prête à citer en tête d'article.

### 7.4 Articles de longue traîne (rythme : 1 par semaine)

Exemples : « Varier ses parcours de running : 9 idées », « Toujours le même parcours ? Ce que ça coûte »,
« Courir avec Strava : voir les rues déjà parcourues », « Alternative à CityStrides en français »,
« Préparer un 10 km en ville », « Courir dans un nouveau quartier après un déménagement ».

### 7.5 Règles d'écriture (SEO et GEO)

- **Réponse d'abord** : la première phrase sous chaque H2 répond à la question du H2, en une à deux phrases.
- **Chiffres datés et sourcés** (« au 26 novembre 2026, selon OpenStreetMap »).
- H2 formulés comme les questions des gens.
- Auteur nommé, date de publication et de mise à jour visibles.
- Liens internes : chaque article pointe vers 2–3 pages ville et un pilier.
- Pas de texte généré en masse sans relecture humaine.

---

## 8. SEO technique

### 8.1 Correctifs immédiats

1. **`lang` par langue** : `<html lang="fr">` sur toutes les pages `/fr/*`. Option propre : un layout racine par
   groupe de routes (`(en)` / `(fr)`) ou un segment `[locale]`. Vérifier `src/app/layout.tsx` (actuellement
   `lang="en"` en dur).
2. **`title.template`** dans le layout : `"%s · Cityfil"`, avec `default: "Cityfil"`.
3. **`x-default`** dans tous les `alternates.languages` et dans `sitemap.ts` (pointe vers l'accueil EN ou une
   page de choix de langue).
4. **Canonical explicite** sur chaque page publique.
5. Vérifier que la route `[...missing]` renvoie un **vrai 404** (`notFound()`).
6. Vérifier que `app.cityfil.run` ne s'indexe pas (robots `noindex` sur l'hôte app, ou `X-Robots-Tag` dans
   `proxy.ts`) pour éviter le contenu dupliqué.
7. **Meta Smart App Banner** iOS : `<meta name="apple-itunes-app" content="app-id=6819734478">`.

### 8.2 Indexation

- **Google Search Console** et **Bing Webmaster Tools** : propriétés de domaine, sitemap soumis. Bing compte
  double : il alimente la recherche de ChatGPT et de Copilot.
- **IndexNow** : ping à chaque création ou mise à jour notable d'une page ville (route handler appelé après import
  de ville).
- **Sitemap** : `generateSitemaps` en plusieurs fichiers (villes, départements, contenu), `lastModified` = date réelle
  des données, jamais `new Date()`.
- Robots : garder `/api/`, `/account`, `/settings`, `/login`, `/admin` bloqués. Les pages de partage restent en
  `noindex`.

### 8.3 Performance (Core Web Vitals, mobile d'abord)

- Objectifs au 75ᵉ percentile : **LCP < 2,5 s, INP < 200 ms, CLS < 0,1**.
- Pages ville : zéro WebGL au chargement ; carte statique en image optimisée ; JS minimal (Server Components).
- Accueil : vérifier le coût de GSAP et du globe sur mobile milieu de gamme ; l'animation ne doit jamais bloquer
  le LCP.
- `next/image` partout, dimensions fixées, polices `next/font` (déjà le cas).
- Suivi : Core Web Vitals (Search Console) sur les gabarits accueil, ville, article.

### 8.4 Données structurées (JSON-LD)

| Page     | Types                                                                                                                                                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Toutes   | `Organization` (logo, `sameAs` : App Store, AlternativeTo, réseaux…), `WebSite`, `BreadcrumbList`                                                                       |
| Accueil  | `MobileApplication` (`operatingSystem: iOS`, `offers` prix 0, `applicationCategory: HealthApplication`). `aggregateRating` **seulement** avec de vraies notes App Store |
| Ville    | `WebPage` + `Place` (nom, `geo`, `containedInPlace` département) + `Dataset` (km de rues, source OSM, licence ODbL, `dateModified`) + `FAQPage`                         |
| Parcours | `ExerciseAction` n'est pas reconnu par Google : rester sur `WebPage` + `Place`, GPX en `associatedMedia`                                                                |
| Article  | `Article` / `BlogPosting` avec `author` (`Person`), `datePublished`, `dateModified`                                                                                     |

Note : Google n'affiche plus les résultats enrichis FAQ que pour quelques sites, mais le balisage reste utile aux
moteurs IA. Valider chaque gabarit avec le Rich Results Test, et typer le JSON-LD (`schema-dts`) avec un test
unitaire par gabarit.

### 8.5 Maillage interne

- Accueil → hub villes → départements → villes → villes voisines (graphe dense, ≤ 3 clics vers n'importe quelle
  ville).
- Pied de page : 20 grandes villes + hub.
- Articles → pages ville citées.
- Ancres descriptives (« courir à Nanterre »), jamais « cliquez ici ».

---

## 9. GEO — être cité par les moteurs IA

Rappel baseline du 8 déc. : **présent 0/20, cité 0/20**. Ce que ça implique et ce qu'il faut faire :

1. **Laisser entrer les robots IA, explicitement.** Le `*` actuel suffit en théorie ; ajouter des règles nommées
   claires (GPTBot, OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot, Claude-SearchBot, Google-Extended,
   Applebot-Extended) et **vérifier que le firewall / bot protection Cloudflare ne les bloque pas** (logs).
2. **Contenu extractible.** Paragraphes « réponse d'abord », tableaux HTML de chiffres, définitions courtes,
   dates. Les IA reprennent des phrases autonomes : chaque chapô de page ville en est une.
3. **Faits identiques partout** (cohérence d'entité) : site, `llms.txt`, App Store, AlternativeTo, profils sociaux
   disent la même chose (gratuit, iPhone + web, Strava requis, pas d'Android natif, N villes). Source unique dans
   le code : `src/lib/city-figures.ts` — l'étendre plutôt que dupliquer.
4. **`llms.txt` vivant** : générer la section villes depuis la base (liste des villes indexées avec km), plus un
   `llms-full.txt` avec le texte des piliers. Coût faible, effet non garanti : ne pas en attendre plus.
5. **Entité reconnue** : élément **Wikidata** « Cityfil » (application mobile, site officiel, App Store ID,
   fondateur, date) relié par `sameAs` ; profil Product Hunt ; fiche AlternativeTo (brouillon prêt dans
   `aeo-off-site.md`).
6. **Être là où les IA puisent** : Reddit, forum CityStrides, AlternativeTo, App Store, presse, YouTube (déjà
   planifié dans `aeo-off-site.md`).
7. **Page « Cityfil en bref »** (ou section accueil) : fiche d'identité factuelle en liste, très citable.
8. **Mesure mensuelle** : le panel de 20 prompts existant, sur ChatGPT, Perplexity, Claude, Google AI Mode. Ajouter
   5 prompts géolocalisés (« où courir à Colombes », « parcours 10 km Nanterre »…).

---

## 10. Off-site

| Action                                                                                                                                    | Effet                           | Effort                  |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ----------------------- |
| Fiche AlternativeTo + suggestions sur CityStrides/Wandrer                                                                                 | Comparatifs IA                  | Faible (brouillon prêt) |
| ASO App Store (sous-titre « Cours chaque rue de ta ville »)                                                                               | Requêtes « appli »              | Faible (brouillon prêt) |
| Page wiki OpenStreetMap des logiciels utilisant OSM                                                                                       | Lien d'autorité, légitime       | Faible                  |
| Relations presse avec les data stories (L'Équipe running, Runner's World FR, Jogging International, presse locale : Le Parisien, Actu.fr) | Liens forts + notoriété         | Moyen                   |
| Clubs et run crews locaux : badge/widget embarquable « {Club} a couru {P} % de {Ville} »                                                  | Liens locaux en série           | Moyen                   |
| Mairies / offices des sports : proposer la page ville comme ressource « où courir »                                                       | Liens .fr institutionnels       | Moyen                   |
| Show HN, Product Hunt, r/running, r/courseapied, forum CityStrides (règles dans `aeo-off-site.md`)                                        | Mentions, IA                    | Faible                  |
| Annuaire d'apps Strava (si éligible)                                                                                                      | Lien + crédibilité              | Faible                  |
| Courses locales (10 km de {ville}) : page parcours de la course + rues traversées                                                         | Trafic saisonnier, partenariats | Moyen                   |

**Interdits** : achat de liens, échanges de liens en masse, faux avis, commentaires non déclarés. Toujours dire
« j'ai créé Cityfil ».

---

## 11. Mesure et KPI

| KPI                                                               | Outil                                  | Cible à 6 mois                 |
| ----------------------------------------------------------------- | -------------------------------------- | ------------------------------ |
| Pages ville indexées / soumises                                   | Search Console (rapport Pages)         | > 80 %                         |
| Impressions et clics **hors marque**                              | Search Console                         | Croissance mensuelle continue  |
| Position moyenne sur un panel de 50 requêtes « courir à {ville} » | Search Console + suivi de positions    | Top 3 sur ≥ 25 villes moyennes |
| CTR des pages ville                                               | Search Console                         | ≥ 4 %                          |
| Connexions Strava issues du trafic organique                      | Événement analytics (source = organic) | Suivi dès la phase 1           |
| Panel IA : présent / cité / exact                                 | Relevé manuel mensuel                  | ≥ 8/25 présent                 |
| Domaines référents                                                | GSC Liens / Ahrefs gratuit             | +30                            |
| Core Web Vitals                                                   | Speed Insights / CrUX                  | Tous « bons »                  |

Ajouter un événement analytics `strava_connect_started` avec la page d'origine pour attribuer les inscriptions aux
pages ville.

---

## 12. Roadmap et critères d'acceptation

### Phase 0 — Fondations techniques (semaine 1)

- `lang` FR, `title.template`, `x-default`, canonicals, 404 réel, `noindex` sur l'hôte app, Smart App Banner.
- GSC + Bing Webmaster + IndexNow ; robots IA explicites ; vérification firewall.

**Accepté quand** : une page `/fr` sert `<html lang="fr">` ; Rich Results Test sans erreur sur accueil, guide,
comparatif ; les deux consoles affichent le sitemap lu ; tests unitaires et E2E verts.

### Phase 1 — Pages ville MVP (semaines 2–5)

- Slug + `ref:INSEE` en base (migration, sans perte de données).
- Gabarit ville (§6.2 blocs 1–4, 6, 7, 9–12), hub, pages département, sitemaps découpés, OG dynamique, JSON-LD.
- Règle d'indexation par seuil.

**Accepté quand** : toutes les villes importées ont une page ; celles sous le seuil sont en `noindex` et hors
sitemap ; LCP mobile < 2,5 s sur 3 villes témoins ; aucune donnée individuelle exposée (agrégats ≥ 5 coureurs) ;
tests verts.

### Phase 2 — Parcours et outil (mois 2)

- Parcours suggérés 5/10/15 km par ville avec GPX, sous-pages `parcours-{n}-km`.
- Générateur de parcours public `/fr/generateur-parcours` (sans compte, avec CTA Strava).
- Guides éditoriaux des 10 premières villes ; renommage du slug FR du guide (301).

### Phase 3 — Autorité (mois 2–4)

- Calendrier éditorial : 1 article/semaine, 1 data story/mois.
- Relations presse, AlternativeTo, Wikidata, OSM wiki, clubs.

### Phase 4 — Échelle (mois 4+)

- Import des rues de toutes les communes françaises > 5 000 habitants (~1 900), puis davantage selon le budget
  d'import (ADR 0030) et la charge Overpass.
- Arrondissements de Paris, Lyon, Marseille ; version EN des villes étrangères.

---

## Risques

- **Contenu de masse** : sans données réelles par ville, les pages seront ignorées ou pénalisées → seuil
  d'indexation strict.
- **Charge base de données** : pages publiques = trafic de robots → tout en cache, rien de lourd à la requête.
- **Vie privée** : agrégats seulement, seuil de 5 coureurs, profils publics seuls nommés.
- **Coût d'import OSM** : l'échelle de la phase 4 dépend du budget d'import et de la politesse envers Overpass.
- **Délais** : l'effet SEO se mesure en mois ; juger la phase 1 à 8–12 semaines, pas avant.
