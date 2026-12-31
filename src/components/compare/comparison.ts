import type { LandingLocale } from "@/components/landing/landing-copy";
import { CITY_FIGURES, cityFiguresDate } from "@/lib/city-figures";
import { ALTERNATIVES_PAIR } from "@/lib/language-alternates";
import { COVERAGE_RULES } from "@/server/coverage/coverage-rules";

import { APP_SOURCES, sourceLinks } from "./app-sources";

/** Column order of the comparison: Cityfil first, then the apps runners most often already use. */
export const COMPARED_APPS = [
  "Cityfil",
  "CityStrides",
  "Wandrer",
  "MyRunMap",
  "StreetFerret",
  "Run Your City",
] as const;
type ComparedApp = (typeof COMPARED_APPS)[number];

type PerApp = readonly [
  cityfil: string,
  cityStrides: string,
  wandrer: string,
  myRunMap: string,
  streetFerret: string,
  runYourCity: string,
];

/** The day the other apps' public pages were last read. Every claim about them dates from then. */
export const COMPARISON_CHECKED_ON = "2026-12-25";

/** The public pages each claim about another app was read from: the same for every language. */
const SOURCES = [
  APP_SOURCES.cityStridesPricing,
  APP_SOURCES.cityStridesSupporter,
  APP_SOURCES.cityStridesHome,
  APP_SOURCES.wandrerFaq,
  APP_SOURCES.wandrerRoutes,
  APP_SOURCES.wandrerAppStore,
  APP_SOURCES.myRunMapAppStore,
  APP_SOURCES.myRunMapGooglePlay,
  APP_SOURCES.streetFerretHome,
  APP_SOURCES.streetFerretPricing,
  APP_SOURCES.runYourCityAppStore,
] as const;

export type ComparisonCopy = {
  /** Where this language's page lives, and where its home and its twin in the other language are. */
  path: string;
  home: { href: string; label: string };
  other: { href: string; hrefLang: LandingLocale; label: string };
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  title: string;
  intro: string;
  /** Sentence around the date: the date itself is formatted from `COMPARISON_CHECKED_ON`. */
  checked: { before: string; after: string };
  tableTitle: string;
  /** One fact per row, taken from each app's own public pages. */
  rows: readonly { label: string; values: PerApp }[];
  picksTitle: string;
  /** A fair one-line answer per app to "which one is for me?", read as "<app> <when>". */
  picks: readonly { app: ComparedApp; when: string }[];
  alternatives: { href: string; label: string };
  limitsTitle: string;
  /** What Cityfil does not do, said as plainly as what it does. */
  limits: readonly string[];
  sourcesTitle: string;
  disclaimer: string;
};

const { maxSegmentMeters, matchDistanceMeters, minCoveredShare } = COVERAGE_RULES;
const coveredPercent = minCoveredShare * 100;

/** Said when an app's own pages do not mention a feature: we report what they publish, not what we guess. */
const NOT_LISTED = { en: "Not listed", fr: "Non indiqué" };

export const comparisonCopy: Record<LandingLocale, ComparisonCopy> = {
  en: {
    path: "/compare",
    home: { href: "/", label: "Home" },
    other: { href: "/fr/compare", hrefLang: "fr", label: "Lire en français" },
    metaTitle: "Cityfil vs CityStrides, Wandrer, MyRunMap and more · Cityfil",
    metaDescription:
      "Six apps for running every street in your city, compared on price, trackers, how a street counts, route planning and leaderboards.",
    eyebrow: "Compare",
    title: "Cityfil vs CityStrides, Wandrer, MyRunMap, StreetFerret and Run Your City",
    intro:
      "All six track which streets of your city you have run. Cityfil is free, works on iPhone and the web, reads your runs from Apple Health or Strava and plans your next run through the streets you are missing. The others do more in places: the table says where.",
    checked: { before: "Facts about the other apps come from their own public pages, last read on ", after: "." },
    tableTitle: "Side by side",
    rows: [
      {
        label: "Where you use it",
        values: [
          "iPhone app and web app",
          "Web app",
          "Web app and iPhone app",
          "iPhone and Android apps",
          "Web app",
          "iPhone app",
        ],
      },
      {
        label: "Price",
        values: [
          "Free",
          "Free; Supporter features for $5 a month or $50 a year",
          "Free for 50 past activities; paid upgrade for the full history",
          "Free; Premium from $2.99 a month or $29.99 a year",
          "Free for 10 cities; Pro at $4 a month",
          "Free; PRO in-app purchases from $4.99",
        ],
      },
      {
        label: "Where your runs come from",
        values: [
          "Strava, Apple Health, and runs recorded in the iPhone app",
          "Strava, Garmin, Coros, Polar, Suunto, Runkeeper, MapMyFitness",
          "Strava, Garmin, RideWithGPS",
          "Strava or Garmin, and runs recorded in the app",
          "Strava",
          "Strava",
        ],
      },
      {
        label: "Sports counted",
        values: [
          "Runs and trail runs",
          "Running and walking",
          "Foot and bike, scored separately",
          "Running",
          "Running and cycling",
          "Running",
        ],
      },
      {
        label: "When a street counts",
        values: [
          `Streets are cut into pieces of ${maxSegmentMeters} m at most; a piece counts once ${coveredPercent}% of it lies within ${matchDistanceMeters} m of your run, with partial credit below that`,
          "A street counts at 90% of its nodes, or 100% in Hard Mode",
          "1 point for each new mile of road, and a percentage for each town or neighbourhood",
          NOT_LISTED.en,
          NOT_LISTED.en,
          "A percentage of the streets inside a boundary you draw",
        ],
      },
      {
        label: "Planning the next run",
        values: [
          "Give a distance: Cityfil draws a loop from where you stand through streets you haven't run",
          "Route Builder, where you draw the route yourself (Supporter)",
          "Maps of untraveled roads for Garmin Edge, Wahoo and Karoo computers; a route generator, on desktop only (paid upgrade)",
          "Route builder through streets you haven't run, exported to a watch (Premium)",
          NOT_LISTED.en,
          NOT_LISTED.en,
        ],
      },
      {
        label: "Spoken turn-by-turn directions",
        values: [
          "Yes, on iPhone, with the screen locked",
          NOT_LISTED.en,
          NOT_LISTED.en,
          NOT_LISTED.en,
          NOT_LISTED.en,
          NOT_LISTED.en,
        ],
      },
      {
        label: "Competition",
        values: [
          "A leaderboard for each city and three city titles: Founder, Conqueror, Keeper",
          "City leaderboards; challenges and Road Royalty (Supporter)",
          "Achievements; monthly and yearly challenges (paid upgrade)",
          "City leaderboards, challenges and achievements",
          "Local and worldwide leaderboards",
          "Coverage maps to share",
        ],
      },
      {
        label: "Street data",
        values: ["OpenStreetMap", "OpenStreetMap", "OpenStreetMap", NOT_LISTED.en, "OpenStreetMap", NOT_LISTED.en],
      },
    ],
    picksTitle: "Which one to pick",
    picks: [
      {
        app: "Cityfil",
        when: "if you run with an iPhone, with an Apple Watch or Strava, and want the app to plan each run through the streets you are missing and call the turns.",
      },
      {
        app: "CityStrides",
        when: "if you want the largest every-street community, a tracker other than Strava, or to count walks as well as runs.",
      },
      {
        app: "Wandrer",
        when: "if you also ride, or you explore well beyond one city: regions, trails, whole countries.",
      },
      {
        app: "MyRunMap",
        when: "if you run with an Android phone, or your runs are on Garmin and not on Strava.",
      },
      {
        app: "StreetFerret",
        when: "if you want a plain web map of your Strava runs and rides, and ten cities are enough.",
      },
      { app: "Run Your City", when: "if you want to measure an area you draw yourself rather than a whole city." },
    ],
    alternatives: { href: ALTERNATIVES_PAIR.en, label: "Looking for a CityStrides alternative? Pick by what you need" },
    limitsTitle: "What Cityfil does not do",
    limits: [
      "There is no Android app. Android runners can use the web app, without spoken directions. The iPhone app needs iOS 26 or later.",
      "The web app signs in with Strava only; the iPhone app also takes Apple. Apple Health only brings runs that hold their route, as an Apple Watch's do: a Garmin watch works through Strava.",
      "Only runs and trail runs count. Walks, hikes and rides are ignored.",
      "A city you have never run in has to be imported before it shows a percentage, and at most three of your cities are imported at a time.",
      `Cityfil is new: it had mapped ${CITY_FIGURES.importedCities} cities by ${cityFiguresDate("en")}, where CityStrides lists more than 100,000 cities and 90,000 people. Many Cityfil cities still have few runners.`,
    ],
    sourcesTitle: "Sources",
    disclaimer:
      "“Not listed” means the app's own pages do not mention the feature. CityStrides, Wandrer, MyRunMap, StreetFerret and Run Your City are trademarks of their owners; Cityfil is not affiliated with them.",
  },
  fr: {
    path: "/fr/compare",
    home: { href: "/fr", label: "Accueil" },
    other: { href: "/compare", hrefLang: "en", label: "Read in English" },
    metaTitle: "Cityfil, CityStrides, Wandrer, MyRunMap : le comparatif · Cityfil",
    metaDescription:
      "Six applis pour courir toutes les rues de sa ville, comparées sur le prix, les montres, la règle de validation d'une rue, les parcours et les classements.",
    eyebrow: "Comparatif",
    title: "Cityfil, CityStrides, Wandrer, MyRunMap, StreetFerret ou Run Your City ?",
    intro:
      "Ces six applis comptent les rues de ta ville que tu as courues. Cityfil est gratuite, marche sur iPhone et sur le web, lit tes courses d'Apple Santé ou de Strava et trace ta prochaine sortie par les rues qui te manquent. Les autres font mieux sur certains points : le tableau dit lesquels.",
    checked: {
      before: "Les informations sur les autres applis viennent de leurs propres pages publiques, lues le ",
      after: ".",
    },
    tableTitle: "Côte à côte",
    rows: [
      {
        label: "Où l'utiliser",
        values: [
          "App iPhone et app web",
          "App web",
          "App web et app iPhone",
          "Apps iPhone et Android",
          "App web",
          "App iPhone",
        ],
      },
      {
        label: "Prix",
        values: [
          "Gratuit",
          "Gratuit ; fonctions Supporter à 5 $ par mois ou 50 $ par an",
          "Gratuit pour 50 activités passées ; offre payante pour tout l'historique",
          "Gratuit ; Premium à partir de 2,99 $ par mois ou 29,99 $ par an",
          "Gratuit pour 10 villes ; Pro à 4 $ par mois",
          "Gratuit ; achats intégrés PRO à partir de 4,99 $",
        ],
      },
      {
        label: "D'où viennent tes sorties",
        values: [
          "Strava, Apple Santé, et les courses enregistrées dans l'app iPhone",
          "Strava, Garmin, Coros, Polar, Suunto, Runkeeper, MapMyFitness",
          "Strava, Garmin, RideWithGPS",
          "Strava ou Garmin, et les courses enregistrées dans l'app",
          "Strava",
          "Strava",
        ],
      },
      {
        label: "Sports comptés",
        values: [
          "Course et trail",
          "Course et marche",
          "À pied et à vélo, notés séparément",
          "Course",
          "Course et vélo",
          "Course",
        ],
      },
      {
        label: "Quand une rue compte",
        values: [
          `Les rues sont découpées en tronçons de ${maxSegmentMeters} m au plus ; un tronçon compte quand ${coveredPercent} % de sa longueur est à moins de ${matchDistanceMeters} m de ta course, avec un crédit partiel en dessous`,
          "Une rue compte à 90 % de ses nœuds, ou 100 % en Hard Mode",
          "1 point par mile de route nouvelle, et un pourcentage par ville ou quartier",
          NOT_LISTED.fr,
          NOT_LISTED.fr,
          "Un pourcentage des rues dans une zone que tu dessines",
        ],
      },
      {
        label: "Préparer la prochaine sortie",
        values: [
          "Donne une distance : Cityfil trace une boucle depuis là où tu es, par des rues jamais courues",
          "Route Builder, où tu dessines toi-même le parcours (Supporter)",
          "Cartes des routes non parcourues pour compteurs Garmin Edge, Wahoo et Karoo ; un générateur de parcours, sur ordinateur seulement (offre payante)",
          "Route builder par les rues jamais courues, à exporter vers une montre (Premium)",
          NOT_LISTED.fr,
          NOT_LISTED.fr,
        ],
      },
      {
        label: "Guidage vocal virage par virage",
        values: [
          "Oui, sur iPhone, écran verrouillé",
          NOT_LISTED.fr,
          NOT_LISTED.fr,
          NOT_LISTED.fr,
          NOT_LISTED.fr,
          NOT_LISTED.fr,
        ],
      },
      {
        label: "Compétition",
        values: [
          "Un classement par ville et trois titres de ville : Fondateur, Conquérant, Gardien",
          "Classements par ville ; défis et Road Royalty (Supporter)",
          "Succès ; défis mensuels et annuels (offre payante)",
          "Classements par ville, défis et succès",
          "Classements locaux et mondiaux",
          "Cartes de couverture à partager",
        ],
      },
      {
        label: "Données des rues",
        values: ["OpenStreetMap", "OpenStreetMap", "OpenStreetMap", NOT_LISTED.fr, "OpenStreetMap", NOT_LISTED.fr],
      },
    ],
    picksTitle: "Laquelle choisir",
    picks: [
      {
        app: "Cityfil",
        when: "si tu cours avec un iPhone, une Apple Watch ou Strava, et que tu veux que l'app trace chaque sortie par les rues qui te manquent et annonce les virages.",
      },
      {
        app: "CityStrides",
        when: "si tu veux la plus grande communauté de coureurs de rues, une autre source que Strava, ou compter aussi tes marches.",
      },
      {
        app: "Wandrer",
        when: "si tu roules aussi, ou si tu explores bien au-delà d'une ville : régions, sentiers, pays entiers.",
      },
      {
        app: "MyRunMap",
        when: "si tu cours avec un téléphone Android, ou si tes sorties sont sur Garmin et pas sur Strava.",
      },
      {
        app: "StreetFerret",
        when: "si tu veux une simple carte web de tes sorties Strava, à pied et à vélo, et que dix villes te suffisent.",
      },
      { app: "Run Your City", when: "si tu veux mesurer une zone que tu dessines plutôt qu'une ville entière." },
    ],
    alternatives: {
      href: ALTERNATIVES_PAIR.fr,
      label: "Tu cherches une alternative à CityStrides ? Choisis selon ton besoin",
    },
    limitsTitle: "Ce que Cityfil ne fait pas",
    limits: [
      "Il n'y a pas d'app Android. Sur Android, l'app web fonctionne, sans guidage vocal. L'app iPhone demande iOS 26 ou plus récent.",
      "L'app web ne s'ouvre qu'avec Strava ; l'app iPhone accepte aussi Apple. Apple Santé n'apporte que les courses qui contiennent leur tracé, comme celles d'une Apple Watch : une montre Garmin passe par Strava.",
      "Seules la course et le trail comptent. Marches, randonnées et sorties vélo sont ignorées.",
      "Une ville où tu n'as jamais couru doit être importée avant d'afficher un pourcentage, et trois de tes villes au plus sont importées à la fois.",
      `Cityfil est récent : ${CITY_FIGURES.importedCities} villes cartographiées au ${cityFiguresDate("fr")}, quand CityStrides annonce plus de 100 000 villes et 90 000 personnes. Beaucoup de villes Cityfil ont encore peu de coureurs.`,
    ],
    sourcesTitle: "Sources",
    disclaimer:
      "« Non indiqué » signifie que les pages de l'appli ne mentionnent pas cette fonction. CityStrides, Wandrer, MyRunMap, StreetFerret et Run Your City sont des marques de leurs propriétaires ; Cityfil n'a aucun lien avec eux.",
  },
};

/** Each source with its link text in the page's language. */
export const comparisonSources = (locale: LandingLocale) => sourceLinks(SOURCES, locale);
