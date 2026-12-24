import type { LandingLocale } from "@/components/landing/landing-copy";
import { CITY_FIGURES, cityFiguresDate } from "@/lib/city-figures";
import { COVERAGE_RULES } from "@/server/coverage/coverage-rules";

/** Column order of the comparison: Cityfil first, then the apps runners most often already use. */
export const COMPARED_APPS = ["Cityfil", "CityStrides", "Wandrer", "Run Your City"] as const;
type ComparedApp = (typeof COMPARED_APPS)[number];

type PerApp = readonly [cityfil: string, cityStrides: string, wandrer: string, runYourCity: string];

/** The day the other apps' public pages were last read. Every claim about them dates from then. */
export const COMPARISON_CHECKED_ON = "2026-12-24";

/** The public pages each claim about another app was read from: the same for every language. */
const SOURCE_LINKS = [
  "https://citystrides.com/pricing",
  "https://citystrides.com/supporter-features",
  "https://wandrer.earth/faq",
  "https://apps.apple.com/app/id6741329078",
  "https://news.wandrer.earth/2026/04/02/chinese-postman-routing.html",
  "https://apps.apple.com/app/id1612829967",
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
  limitsTitle: string;
  /** What Cityfil does not do, said as plainly as what it does. */
  limits: readonly string[];
  sourcesTitle: string;
  /** Link texts, in the order of `SOURCE_LINKS`. */
  sourceLabels: readonly [string, string, string, string, string, string];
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
    metaTitle: "Cityfil vs CityStrides vs Wandrer vs Run Your City · Cityfil",
    metaDescription:
      "Four apps for running every street in your city, compared on price, trackers, how a street counts, route planning and leaderboards.",
    eyebrow: "Compare",
    title: "Cityfil vs CityStrides, Wandrer and Run Your City",
    intro:
      "All four track which streets of your city you have run. Cityfil is free, works on iPhone and the web, reads your Strava history and plans your next run through the streets you are missing. The others do more in places: the table says where.",
    checked: { before: "Facts about the other apps come from their own public pages, last read on ", after: "." },
    tableTitle: "Side by side",
    rows: [
      {
        label: "Where you use it",
        values: ["iPhone app and web app", "Web app", "Web app and iPhone app", "iPhone app"],
      },
      {
        label: "Price",
        values: [
          "Free",
          "Free; Supporter features for $5 a month or $50 a year",
          "Free for 50 past activities; paid upgrade for the full history",
          "Free; PRO in-app purchases from $4.99",
        ],
      },
      {
        label: "Where your runs come from",
        values: [
          "Strava",
          "Strava, Garmin, Coros, Polar, Suunto, Runkeeper, MapMyFitness",
          "Strava, Garmin, RideWithGPS",
          "Strava",
        ],
      },
      {
        label: "Sports counted",
        values: ["Runs and trail runs", "Running and walking", "Foot and bike, scored separately", "Running"],
      },
      {
        label: "When a street counts",
        values: [
          `Streets are cut into pieces of ${maxSegmentMeters} m at most; a piece counts once ${coveredPercent}% of it lies within ${matchDistanceMeters} m of your run, with partial credit below that`,
          "A street counts at 90% of its nodes, or 100% in Hard Mode",
          "1 point for each new mile of road, and a percentage for each town or neighbourhood",
          "A percentage of the streets inside a boundary you draw",
        ],
      },
      {
        label: "Planning the next run",
        values: [
          "Give a distance: Cityfil draws a loop from where you stand through streets you haven't run",
          "Route Builder, where you draw the route yourself (Supporter)",
          "Maps of untraveled roads for Garmin Edge, Wahoo and Karoo computers; a route generator, on desktop only (paid upgrade)",
          NOT_LISTED.en,
        ],
      },
      {
        label: "Spoken turn-by-turn directions",
        values: ["Yes, on iPhone, with the screen locked", NOT_LISTED.en, NOT_LISTED.en, NOT_LISTED.en],
      },
      {
        label: "Competition",
        values: [
          "A leaderboard for each city and three city titles: Founder, Conqueror, Keeper",
          "City leaderboards; challenges and Road Royalty (Supporter)",
          "Achievements; monthly and yearly challenges (paid upgrade)",
          "Coverage maps to share",
        ],
      },
      { label: "Street data", values: ["OpenStreetMap", "OpenStreetMap", "OpenStreetMap", NOT_LISTED.en] },
    ],
    picksTitle: "Which one to pick",
    picks: [
      {
        app: "Cityfil",
        when: "if you run with an iPhone and Strava, and want the app to plan each run through the streets you are missing and call the turns.",
      },
      {
        app: "CityStrides",
        when: "if you want the largest every-street community, a tracker other than Strava, or to count walks as well as runs.",
      },
      {
        app: "Wandrer",
        when: "if you also ride, or you explore well beyond one city: regions, trails, whole countries.",
      },
      { app: "Run Your City", when: "if you want to measure an area you draw yourself rather than a whole city." },
    ],
    limitsTitle: "What Cityfil does not do",
    limits: [
      "There is no Android app. Android runners can use the web app, without spoken directions. The iPhone app needs iOS 26 or later.",
      "A Strava account is required. Garmin, Coros, Polar and other trackers only work through Strava.",
      "Only runs and trail runs count. Walks, hikes and rides are ignored.",
      "A city you have never run in has to be imported before it shows a percentage, and at most three of your cities are imported at a time.",
      `Cityfil is new: it had mapped ${CITY_FIGURES.importedCities} cities by ${cityFiguresDate("en")}, where CityStrides lists more than 100,000 cities and 90,000 people. Many Cityfil cities still have few runners.`,
    ],
    sourcesTitle: "Sources",
    sourceLabels: [
      "CityStrides pricing",
      "CityStrides Supporter features",
      "Wandrer frequently asked questions",
      "Run Your City on the App Store",
      "Wandrer's route generator",
      "Wandrer on the App Store",
    ],
    disclaimer:
      "“Not listed” means the app's own pages do not mention the feature. CityStrides, Wandrer and Run Your City are trademarks of their owners; Cityfil is not affiliated with them.",
  },
  fr: {
    path: "/fr/compare",
    home: { href: "/fr", label: "Accueil" },
    other: { href: "/compare", hrefLang: "en", label: "Read in English" },
    metaTitle: "Cityfil, CityStrides, Wandrer ou Run Your City : le comparatif · Cityfil",
    metaDescription:
      "Quatre applis pour courir toutes les rues de sa ville, comparées sur le prix, les montres, la règle de validation d'une rue, les parcours et les classements.",
    eyebrow: "Comparatif",
    title: "Cityfil, CityStrides, Wandrer ou Run Your City ?",
    intro:
      "Ces quatre applis comptent les rues de ta ville que tu as courues. Cityfil est gratuite, marche sur iPhone et sur le web, lit ton historique Strava et trace ta prochaine sortie par les rues qui te manquent. Les autres font mieux sur certains points : le tableau dit lesquels.",
    checked: {
      before: "Les informations sur les autres applis viennent de leurs propres pages publiques, lues le ",
      after: ".",
    },
    tableTitle: "Côte à côte",
    rows: [
      { label: "Où l'utiliser", values: ["App iPhone et app web", "App web", "App web et app iPhone", "App iPhone"] },
      {
        label: "Prix",
        values: [
          "Gratuit",
          "Gratuit ; fonctions Supporter à 5 $ par mois ou 50 $ par an",
          "Gratuit pour 50 activités passées ; offre payante pour tout l'historique",
          "Gratuit ; achats intégrés PRO à partir de 4,99 $",
        ],
      },
      {
        label: "D'où viennent tes sorties",
        values: [
          "Strava",
          "Strava, Garmin, Coros, Polar, Suunto, Runkeeper, MapMyFitness",
          "Strava, Garmin, RideWithGPS",
          "Strava",
        ],
      },
      {
        label: "Sports comptés",
        values: ["Course et trail", "Course et marche", "À pied et à vélo, notés séparément", "Course"],
      },
      {
        label: "Quand une rue compte",
        values: [
          `Les rues sont découpées en tronçons de ${maxSegmentMeters} m au plus ; un tronçon compte quand ${coveredPercent} % de sa longueur est à moins de ${matchDistanceMeters} m de ta course, avec un crédit partiel en dessous`,
          "Une rue compte à 90 % de ses nœuds, ou 100 % en Hard Mode",
          "1 point par mile de route nouvelle, et un pourcentage par ville ou quartier",
          "Un pourcentage des rues dans une zone que tu dessines",
        ],
      },
      {
        label: "Préparer la prochaine sortie",
        values: [
          "Donne une distance : Cityfil trace une boucle depuis là où tu es, par des rues jamais courues",
          "Route Builder, où tu dessines toi-même le parcours (Supporter)",
          "Cartes des routes non parcourues pour compteurs Garmin Edge, Wahoo et Karoo ; un générateur de parcours, sur ordinateur seulement (offre payante)",
          NOT_LISTED.fr,
        ],
      },
      {
        label: "Guidage vocal virage par virage",
        values: ["Oui, sur iPhone, écran verrouillé", NOT_LISTED.fr, NOT_LISTED.fr, NOT_LISTED.fr],
      },
      {
        label: "Compétition",
        values: [
          "Un classement par ville et trois titres de ville : Fondateur, Conquérant, Gardien",
          "Classements par ville ; défis et Road Royalty (Supporter)",
          "Succès ; défis mensuels et annuels (offre payante)",
          "Cartes de couverture à partager",
        ],
      },
      { label: "Données des rues", values: ["OpenStreetMap", "OpenStreetMap", "OpenStreetMap", NOT_LISTED.fr] },
    ],
    picksTitle: "Laquelle choisir",
    picks: [
      {
        app: "Cityfil",
        when: "si tu cours avec un iPhone et Strava, et que tu veux que l'app trace chaque sortie par les rues qui te manquent et annonce les virages.",
      },
      {
        app: "CityStrides",
        when: "si tu veux la plus grande communauté de coureurs de rues, une autre source que Strava, ou compter aussi tes marches.",
      },
      {
        app: "Wandrer",
        when: "si tu roules aussi, ou si tu explores bien au-delà d'une ville : régions, sentiers, pays entiers.",
      },
      { app: "Run Your City", when: "si tu veux mesurer une zone que tu dessines plutôt qu'une ville entière." },
    ],
    limitsTitle: "Ce que Cityfil ne fait pas",
    limits: [
      "Il n'y a pas d'app Android. Sur Android, l'app web fonctionne, sans guidage vocal. L'app iPhone demande iOS 26 ou plus récent.",
      "Un compte Strava est obligatoire. Garmin, Coros, Polar et les autres montres ne passent que par Strava.",
      "Seules la course et le trail comptent. Marches, randonnées et sorties vélo sont ignorées.",
      "Une ville où tu n'as jamais couru doit être importée avant d'afficher un pourcentage, et trois de tes villes au plus sont importées à la fois.",
      `Cityfil est récent : ${CITY_FIGURES.importedCities} villes cartographiées au ${cityFiguresDate("fr")}, quand CityStrides annonce plus de 100 000 villes et 90 000 personnes. Beaucoup de villes Cityfil ont encore peu de coureurs.`,
    ],
    sourcesTitle: "Sources",
    sourceLabels: [
      "Tarifs de CityStrides (en anglais)",
      "Fonctions Supporter de CityStrides (en anglais)",
      "Questions fréquentes de Wandrer (en anglais)",
      "Run Your City sur l'App Store",
      "Le générateur de parcours de Wandrer (en anglais)",
      "Wandrer sur l'App Store",
    ],
    disclaimer:
      "« Non indiqué » signifie que les pages de l'appli ne mentionnent pas cette fonction. CityStrides, Wandrer et Run Your City sont des marques de leurs propriétaires ; Cityfil n'a aucun lien avec eux.",
  },
};

/** Each source with its link text in the page's language. */
export function comparisonSources(locale: LandingLocale): { label: string; href: string }[] {
  return SOURCE_LINKS.map((href, index) => ({ href, label: comparisonCopy[locale].sourceLabels[index] ?? href }));
}
