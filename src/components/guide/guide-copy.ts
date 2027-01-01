import type { LandingLocale } from "@/components/landing/landing-copy";
import { CITY_FIGURES, cityFiguresDate } from "@/lib/city-figures";
import { COVERAGE_RULES } from "@/server/coverage/coverage-rules";
import { GUIDE_PAIR } from "@/lib/language-alternates";

export type GuideCopy = {
  /** Where this language's page lives, and where its home and its twin in the other language are. */
  path: string;
  home: { href: string; label: string };
  other: { href: string; hrefLang: LandingLocale; label: string };
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  title: string;
  intro: string;
  stepsTitle: string;
  /** The method, in order. Also the steps of the page's HowTo structured data. */
  steps: readonly { name: string; text: string }[];
  /** The question runners ask most once a city is half done, answered with and without Cityfil. */
  planTitle: string;
  plan: readonly string[];
  timeTitle: string;
  timeText: string;
  toolsTitle: string;
  tools: readonly { name: string; text: string; href: string }[];
  compare: { href: string; label: string };
};

const { maxSegmentMeters, matchDistanceMeters, minCoveredShare, softCreditFloor } = COVERAGE_RULES;
const covered = minCoveredShare * 100;
const partial = softCreditFloor * 100;

/** A steady weekly volume, all of it on new streets: the best case the estimate states. */
const WEEKLY_KILOMETERS = 30;
const paris = CITY_FIGURES.streetKilometers[0];
const parisWeeks = Math.round(paris.kilometers / WEEKLY_KILOMETERS);
const number = { en: new Intl.NumberFormat("en-GB"), fr: new Intl.NumberFormat("fr-FR") };

export const guideCopy: Record<LandingLocale, GuideCopy> = {
  en: {
    path: "/run-every-street",
    home: { href: "/", label: "Home" },
    other: { href: GUIDE_PAIR.fr, hrefLang: "fr", label: "Lire en français" },
    metaTitle: "How to run every street in your city · Cityfil",
    metaDescription:
      "A step-by-step method for running every street of a city: set the boundary, decide what counts, start from the runs you already have and plan each run through the streets left.",
    eyebrow: "Guide",
    title: "How to run every street in your city",
    intro:
      "Running every street means covering each street inside a city's boundary at least once. The method works with any tool; each step says what Cityfil does for you. Cityfil is a free app for iPhone and the web that reads your runs from Apple Health or Strava and plans new ones through the streets you have not run.",
    stepsTitle: "The method",
    steps: [
      {
        name: "Pick the boundary",
        text: "Choose one city and use its official limits, not a neighbourhood you draw by eye: the goal stays fixed and others can compare. Cityfil uses each city's administrative boundary from OpenStreetMap.",
      },
      {
        name: "Decide what counts as a street",
        text: `Agree on the rules before you start. In Cityfil, streets are cut into pieces of ${maxSegmentMeters} m at most, and a piece counts once ${covered}% of it lies within ${matchDistanceMeters} m of your run, the far pavement included. From ${partial}% you get partial credit. Strava hides the ends of a run inside your privacy zone: those streets count only from a run recorded in Cityfil or read from Apple Health.`,
      },
      {
        name: "Start from what you have already run",
        text: "Bring your runs from Apple Health or Strava, and each one is matched to the streets it went through. Your first map already holds the runs you have made, with a percentage per city.",
      },
      {
        name: "Plan each run through the streets left",
        text: "Give a distance and Cityfil draws a loop from where you stand through streets you have not run yet. When only scattered streets are left, it gathers them into one loop and tells you how far a single run must go to finish the city.",
      },
      {
        name: "Run without stopping at every corner",
        text: "On iPhone, Cityfil calls each turn aloud with the screen locked and music playing. You stop checking the map at every corner.",
      },
      {
        name: "Finish the dead ends",
        text: "The last per cent is short cul-de-sacs and side streets every loop skipped. Check the map for the gold streets left, and plan a run that collects them.",
      },
    ],
    planTitle: "How to plan a run through streets you haven't run",
    plan: [
      "You need two things: a map of the streets you have already run, and a route that joins the others. A street-completion app gives the first. Strava's heatmap shows where you ran, but not which streets are left.",
      "By hand: open that map, pick a cluster of unrun streets near home, and draw a route through them in any planner that exports GPX. Group neighbouring streets, and accept repeating a few to link them.",
      "With Cityfil, for free: give a distance, and it draws the loop from where you stand through streets you have not run. Then the iPhone calls the turns. CityStrides, Wandrer and MyRunMap also have route tools, in their paid plans.",
    ],
    timeTitle: "How long it takes",
    timeText: `It depends on the city. Cityfil's import counts ${number.en.format(paris.kilometers)} km of streets in ${paris.city} (${cityFiguresDate("en")}). At ${WEEKLY_KILOMETERS} km a week, all of it on streets you have never run, that is about ${parisWeeks} weeks. In practice it takes longer, because each run also repeats streets to link the new ones.`,
    toolsTitle: "Other ways to do it",
    tools: [
      {
        name: "CityStrides",
        text: "The established web app for this challenge since 2013. It counts runs and walks from many trackers, and its Route Builder for paying Supporters lets you draw routes yourself.",
        href: "https://citystrides.com/",
      },
      {
        name: "Wandrer",
        text: "Scores every new mile of road, on foot and by bike, across towns, regions and long-distance trails.",
        href: "https://wandrer.earth/",
      },
      {
        name: "#everystreet",
        text: "An open-source map: draw an area and it computes one route that covers every street in it.",
        href: "https://github.com/matejker/everystreet",
      },
    ],
    compare: { href: "/compare", label: "See Cityfil, CityStrides, Wandrer, MyRunMap and others compared" },
  },
  fr: {
    path: GUIDE_PAIR.fr,
    home: { href: "/fr", label: "Accueil" },
    other: { href: "/run-every-street", hrefLang: "en", label: "Read in English" },
    metaTitle: "Comment courir toutes les rues de sa ville · Cityfil",
    metaDescription:
      "La méthode pas à pas pour courir toutes les rues d'une ville : fixer la limite, décider ce qui compte, partir des courses que tu as déjà et tracer chaque sortie par les rues qui restent.",
    eyebrow: "Guide",
    title: "Comment courir toutes les rues de sa ville",
    intro:
      "Courir toutes les rues, c'est passer au moins une fois dans chaque rue à l'intérieur des limites d'une ville. La méthode marche avec n'importe quel outil ; chaque étape dit ce que Cityfil fait pour toi. Cityfil est une app gratuite, sur iPhone et sur le web, qui lit tes courses d'Apple Santé ou de Strava et trace des sorties par les rues que tu n'as jamais courues.",
    stepsTitle: "La méthode",
    steps: [
      {
        name: "Choisis la limite",
        text: "Prends une ville et ses limites officielles, pas un quartier dessiné à l'œil : l'objectif ne bouge pas et les autres peuvent comparer. Cityfil utilise la limite administrative de chaque commune dans OpenStreetMap.",
      },
      {
        name: "Décide ce qui compte comme une rue",
        text: `Fixe les règles avant de commencer. Dans Cityfil, les rues sont découpées en tronçons de ${maxSegmentMeters} m au plus, et un tronçon compte quand ${covered} % de sa longueur est à moins de ${matchDistanceMeters} m de ta course, trottoir d'en face compris. Dès ${partial} %, tu as un crédit partiel. Strava masque le début et la fin d'une course dans ta zone de confidentialité : ces rues ne comptent qu'avec une course enregistrée dans Cityfil ou lue dans Apple Santé.`,
      },
      {
        name: "Pars de ce que tu as déjà couru",
        text: "Ramène tes courses d'Apple Santé ou de Strava : chacune est rapprochée des rues où elle est passée. Ta première carte contient déjà tes anciennes sorties, avec un pourcentage par ville.",
      },
      {
        name: "Trace chaque sortie par les rues qui restent",
        text: "Donne une distance et Cityfil trace une boucle depuis là où tu es, par des rues que tu n'as jamais courues. Quand il ne reste que des rues éparpillées, il les regroupe en une boucle et te dit quelle distance une seule sortie doit faire pour finir la ville.",
      },
      {
        name: "Cours sans t'arrêter à chaque carrefour",
        text: "Sur iPhone, Cityfil annonce chaque virage à voix haute, écran verrouillé et musique dans les oreilles. Tu ne regardes plus la carte à chaque carrefour.",
      },
      {
        name: "Finis les impasses",
        text: "Le dernier pour cent, ce sont les petites impasses et les rues de côté qu'aucune boucle n'a prises. Repère sur la carte les rues dorées qui restent et trace une sortie qui les ramasse.",
      },
    ],
    planTitle: "Comment préparer une sortie par des rues jamais courues",
    plan: [
      "Il te faut deux choses : une carte des rues que tu as déjà courues, et un parcours qui relie les autres. Une appli de complétion de rues donne la première. La carte de chaleur de Strava montre où tu es passé, pas les rues qui restent.",
      "À la main : ouvre cette carte, choisis un groupe de rues jamais courues près de chez toi, et dessine un parcours qui les traverse dans un outil qui exporte en GPX. Regroupe les rues voisines, et accepte de repasser par quelques-unes pour les relier.",
      "Avec Cityfil, gratuitement : donne une distance, et il trace la boucle depuis là où tu es, par des rues que tu n'as jamais courues. L'iPhone annonce ensuite les virages. CityStrides, Wandrer et MyRunMap ont aussi des outils de parcours, dans leurs offres payantes.",
    ],
    timeTitle: "Combien de temps ça prend",
    timeText: `Ça dépend de la ville. L'import de Cityfil compte ${number.fr.format(paris.kilometers)} km de rues à ${paris.city} (au ${cityFiguresDate("fr")}). À ${WEEKLY_KILOMETERS} km par semaine, uniquement dans des rues jamais courues, cela fait environ ${parisWeeks} semaines. En pratique c'est plus long, car chaque sortie repasse aussi par des rues déjà courues pour relier les nouvelles.`,
    toolsTitle: "Les autres façons de faire",
    tools: [
      {
        name: "CityStrides",
        text: "L'app web de référence pour ce défi depuis 2013. Elle compte course et marche depuis de nombreuses montres, et son Route Builder, réservé aux Supporters payants, te laisse dessiner tes parcours.",
        href: "https://citystrides.com/",
      },
      {
        name: "Wandrer",
        text: "Donne des points pour chaque mile de route nouvelle, à pied et à vélo, sur des villes, des régions et des grands itinéraires.",
        href: "https://wandrer.earth/",
      },
      {
        name: "#everystreet",
        text: "Une carte open source : dessine une zone et elle calcule un seul parcours qui passe par toutes ses rues.",
        href: "https://github.com/matejker/everystreet",
      },
    ],
    compare: { href: "/fr/compare", label: "Voir le comparatif Cityfil, CityStrides, Wandrer, MyRunMap et les autres" },
  },
};
