import type { LandingLocale } from "@/components/landing/landing-copy";
import { cityFiguresDate, cityStreetKilometersList } from "@/lib/city-figures";
import { PRESS_PAIR } from "@/lib/language-alternates";
import { typesetFrench } from "@/lib/typography/french-spacing";

export type PressCopy = {
  path: string;
  home: { href: string; label: string };
  other: { href: string; hrefLang: LandingLocale; label: string };
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  title: string;
  intro: string;
  factsTitle: string;
  /** Facts a journalist can quote as they are: each one checked, the dated ones dated. */
  facts: readonly string[];
  figuresTitle: string;
  figures: { pages: string; list: string; streets: string; rankings: string; reuse: string };
  quoteTitle: string;
  visualsTitle: string;
  visuals: { logo: string; screenshot: { href: string; label: string }; store: string };
  contactTitle: string;
  contact: { who: string; delay: string };
};

export const pressCopy: Record<LandingLocale, PressCopy> = {
  en: {
    path: PRESS_PAIR.en,
    home: { href: "/", label: "Home" },
    other: { href: PRESS_PAIR.fr, hrefLang: "fr", label: "Lire en français" },
    metaTitle: "What is Cityfil? Facts, figures and press kit · Cityfil",
    metaDescription:
      "Cityfil is a free running app for iPhone and the web that shows which streets of a city you have run. Facts, figures, founder's quote, visuals and contact.",
    eyebrow: "Press",
    title: "What is Cityfil?",
    intro:
      "Everything needed to write about Cityfil: facts, figures, a quote, visuals and a contact. All of it may be reused as it is.",
    factsTitle: "Cityfil in brief",
    facts: [
      "Cityfil is a free running app, on iPhone and on the web.",
      "It reads a runner's history, from Strava or from Apple Health on iPhone, and shows, city by city, the percentage of the streets they have run.",
      "It draws a loop of the chosen distance through streets they have never run, and calls the turns aloud on iPhone.",
      "Each city has a leaderboard and three titles: Founder, Conqueror and Keeper.",
      "Streets come from OpenStreetMap; a street counts when 85% of each 50 m piece lies within 20 m of a run.",
      "Cityfil was started in Paris in 2026, without outside funding.",
      "Limits: there is no Android app (the web app works on Android, without spoken directions), the iPhone app needs iOS 26 or later, and the web app needs a Strava account.",
      "The name is one word, Cityfil. It has no link with CityStrides, another every-street app, or with Cityflo, a bus service.",
    ],
    figuresTitle: "Figures",
    figures: {
      pages: "cities have a page on Cityfil today",
      list: "list, in French",
      streets: `Street length on ${cityFiguresDate("en")}: ${cityStreetKilometersList("en")}.`,
      rankings: "The ranking of the most-run cities",
      reuse: "is recomputed every day; its figures may be reused, crediting Cityfil and OpenStreetMap.",
    },
    quoteTitle: "Quote",
    visualsTitle: "Visuals",
    visuals: {
      logo: "Logo (the app's icon, SVG)",
      screenshot: {
        href: "/marketing/en/iphone-route.webp",
        label: "iPhone screenshot: a loop through streets never run",
      },
      store: "App Store page, with every screenshot",
    },
    contactTitle: "Contact",
    contact: { who: "Augustin, founder:", delay: "Answer within 48 hours." },
  },
  fr: {
    path: PRESS_PAIR.fr,
    home: { href: "/fr", label: "Accueil" },
    other: { href: PRESS_PAIR.en, hrefLang: "en", label: "Read in English" },
    metaTitle: "Presse : Cityfil en bref, chiffres et visuels · Cityfil",
    metaDescription:
      "Cityfil pour la presse : ce que fait l’app, ses chiffres, une citation du fondateur, les visuels et un contact.",
    eyebrow: "Presse",
    title: "Cityfil pour la presse",
    intro: typesetFrench(
      "Tout ce qu’il faut pour parler de Cityfil : les faits, les chiffres, une citation, les visuels et un contact. Tout peut être repris tel quel.",
    ),
    factsTitle: "Cityfil en bref",
    facts: typesetFrench([
      "Cityfil est une application gratuite de course à pied, sur iPhone et sur le web.",
      "Elle lit l’historique d’un coureur, depuis Strava ou depuis Apple Santé sur iPhone, et affiche, ville par ville, le pourcentage des rues qu’il a courues.",
      "Elle trace une boucle de la distance choisie par les rues qu’il n’a jamais courues, et annonce les virages à voix haute sur iPhone.",
      "Chaque ville a son classement et trois titres : Fondateur, Conquérant et Gardien.",
      "Les rues viennent d’OpenStreetMap ; une rue compte quand 85 % de chaque tronçon de 50 m passe à moins de 20 m d’une sortie.",
      "Cityfil est né à Paris en 2026, sans financement extérieur.",
      "Limites : pas d’app Android (l’app web fonctionne sur Android, sans guidage vocal), l’app iPhone demande iOS 26 ou plus récent, et l’app web demande un compte Strava.",
      "Le nom s’écrit en un mot, Cityfil. L’app n’a aucun lien avec CityStrides, une autre appli de rues, ni avec Cityflo, un service de bus.",
    ]),
    figuresTitle: "Chiffres",
    figures: {
      pages: "villes ont une page sur Cityfil aujourd’hui",
      list: "liste",
      streets: typesetFrench(`Longueur des rues au ${cityFiguresDate("fr")} : ${cityStreetKilometersList("fr")}.`),
      rankings: "Le classement des villes les plus courues",
      reuse: typesetFrench(
        "est recalculé chaque jour ; ses chiffres peuvent être repris en citant Cityfil et OpenStreetMap.",
      ),
    },
    quoteTitle: "Citation",
    visualsTitle: "Visuels",
    visuals: {
      logo: "Logo (icône de l’app, SVG)",
      screenshot: {
        href: "/marketing/fr/iphone-route.webp",
        label: typesetFrench("Capture iPhone : une boucle par les rues jamais courues"),
      },
      store: "Fiche App Store, avec toutes les captures",
    },
    contactTitle: "Contact",
    contact: { who: typesetFrench("Augustin, fondateur :"), delay: "Réponse sous 48 heures." },
  },
};
