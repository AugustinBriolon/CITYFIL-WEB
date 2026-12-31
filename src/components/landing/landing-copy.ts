import { CITY_FIGURES, cityFiguresDate, cityStreetKilometersList } from "@/lib/city-figures";

export type LandingLocale = "en" | "fr";

/** One moment of the map's story: the words beside the map while it shows that state. */
export type LandingScene = {
  id: "coverage" | "remaining" | "route" | "web" | "phone" | "rivals";
  eyebrow: string;
  title: string;
  body: string;
};

export type LandingCopy = {
  metaTitle: string;
  metaDescription: string;
  /** `otherLocale` names the other language for screen readers; `otherFlag` is what the button shows. */
  nav: { support: string; signIn: string; otherLocale: string; otherFlag: string };
  /** `definition` says plainly what Cityfil is: the sentence an answer engine can quote. */
  hero: { title: string; body: string; definition: string; facts: string; mapAlt: string };
  legend: { covered: string; remaining: string; route: string };
  scenes: LandingScene[];
  /** The few words written on the map itself, in the app's own terms. */
  stage: {
    conquered: string;
    left: string;
    routeMeta: string;
    save: string;
    go: string;
    address: string;
    /** Who stands on each step, first to third. */
    podium: string[];
    city: string;
    standing: string;
  };
  titles: { eyebrow: string; title: string; body: string; items: { name: string; body: string }[] };
  answers: { title: string; items: { question: string; answer: string }[] };
  closing: { title: string; body: string };
  /** `cities` links the French city pages; there is no English version yet. */
  footer: {
    support: string;
    guide: string;
    compare: string;
    privacy: string;
    web: string;
    cities?: string;
    blog?: string;
    press: string;
  };
};

/**
 * The home page's words. French speaks to the runner as the app does ("tu"). The answers section takes the doubts
 * runners actually raise (another street app exists, nobody they know is on it, what Strava access is used for).
 */
export const landingCopy: Record<LandingLocale, LandingCopy> = {
  en: {
    metaTitle: "Cityfil · Every street you've run, on one map",
    metaDescription:
      "Bring your runs from Apple Health or Strava: Cityfil shows how much of each city you've already run, then plans a route through the streets you haven't.",
    nav: { support: "Support", signIn: "Sign in", otherLocale: "Français", otherFlag: "🇫🇷" },
    hero: {
      title: "Every street you've run, on one map.",
      body: "Bring your runs from Apple Health or Strava, and Cityfil turns them into streets you own. Then it plans the run that takes the ones you're missing.",
      definition:
        "Cityfil is a free iPhone and web app for running every street in your city, from the runs in your Apple Health or Strava.",
      facts: "Free · iPhone · Apple Health and Strava",
      mapAlt: "The streets of Montreuil, some lit in orange where a runner has been",
    },
    legend: { covered: "Streets you've run", remaining: "Streets still to take", route: "Your next route" },
    scenes: [
      {
        id: "coverage",
        eyebrow: "Your cities",
        title: "Each city, as a percentage.",
        body: "Cityfil reads your past runs from Apple Health or Strava and finds every street they went through. Nothing to log twice: your first map is already years old.",
      },
      {
        id: "remaining",
        eyebrow: "Your map",
        title: "Orange is yours. Gold is left.",
        body: "See exactly which streets you've run and which you haven't, down to the dead end you always skip.",
      },
      {
        id: "route",
        eyebrow: "Your next run",
        title: "Your usual 8 km, through streets you've never run.",
        body: "Give a distance. Cityfil draws a loop from where you stand, through streets you haven't run yet. Same effort, and your city moves: +2.3% on this one. When little is left, it tells you how far one run must go to finish it.",
      },
      {
        id: "web",
        eyebrow: "On the web",
        title: "Plan it on a big screen.",
        body: "On app.cityfil.run you see the whole city at once: choose where the run starts, how long it is, and save the route to your profile.",
      },
      {
        id: "phone",
        eyebrow: "On your iPhone",
        title: "Pocket the phone. It tells you where to turn.",
        body: "The route you planned on the web is waiting in the app. A voice calls every turn, screen locked, music playing: no more stopping at each corner to check the map. No route ready? Draw one with a finger.",
      },
      {
        id: "rivals",
        eyebrow: "Rivals",
        title: "Every city has a podium.",
        body: "See where you stand among the runners of the same streets, and invite the friend who always beats you on segments.",
      },
    ],
    stage: {
      conquered: "of Montreuil conquered",
      left: "86.9 km left to take",
      routeMeta: "8.7 km · 52 min · +2.3% of the city",
      save: "Save for my phone",
      go: "Go",
      address: "app.cityfil.run/plan",
      podium: ["Anonymous", "Anonymous", "You"],
      city: "Montreuil",
      standing: "Example",
    },
    titles: {
      eyebrow: "City titles",
      title: "Three titles. Only one is forever.",
      body: "The first to run every street marks the city for good. The other two have to be defended.",
      items: [
        { name: "Founder", body: "First to run every street. Nobody can take it from you after that." },
        { name: "Conqueror", body: "Finished the city in the fewest kilometres. Someone more efficient takes it." },
        { name: "Keeper", body: "Ran the most of the city this month. Back up for grabs every month." },
      ],
    },
    answers: {
      title: "Before you ask",
      items: [
        {
          question: "I already track my streets elsewhere.",
          answer:
            "Then your runs from Apple Health or Strava give you the same map here in a few minutes. What Cityfil adds is the run itself: the route through what is left, spoken turn by turn, and runners to beat.",
        },
        {
          question: "Nobody I know is on Cityfil.",
          answer:
            "Cityfil is young: your city's board may still be empty. One invite link makes a friend your rival there, and nearly every city is still waiting for its Founder.",
        },
        {
          question: "Do I need Strava?",
          answer:
            "Not on iPhone: sign in with Apple, then bring your runs from Apple Health or record them in the app. Apple Health must hold each run's route, as it does with an Apple Watch; Garmin does not send it there, so a Garmin watch goes through Strava. The web app signs in with Strava only.",
        },
        {
          question: "What does Cityfil do with my Strava account?",
          answer:
            "On the web it only reads your runs. The iPhone app can also send a run you recorded with it to Strava, when you end it. It never posts anything else.",
        },
        {
          question: "Does Cityfil work on Android?",
          answer:
            "There is no Android app. The web app, app.cityfil.run, works in an Android browser: it shows your streets and plans your runs, without spoken directions. It needs a Strava account, and Strava limits how many new runners can connect. The iPhone app needs iOS 26 or later.",
        },
        {
          question: "Is my city on Cityfil?",
          answer: `Cityfil imports a city's streets from OpenStreetMap the first time one of your runs goes through it. By ${cityFiguresDate("en")} it had mapped ${CITY_FIGURES.importedCities} cities, among them ${cityStreetKilometersList("en")}.`,
        },
        {
          question: "Who sees me?",
          answer:
            "On leaderboards you are an anonymous runner until you choose a public profile. You can leave rankings entirely, and delete your account and data at any time.",
        },
      ],
    },
    closing: {
      title: "See how much of your city is already yours.",
      body: "It takes an iPhone and about two minutes, with Apple or with Strava.",
    },
    footer: {
      support: "Support",
      guide: "Run every street",
      press: "Press",
      compare: "Compare",
      privacy: "Privacy",
      web: "Web app",
    },
  },
  fr: {
    metaTitle: "Cityfil · Toutes les rues que tu as courues, sur une carte",
    metaDescription:
      "Ramène tes courses d'Apple Santé ou de Strava : Cityfil te montre la part de chaque ville que tu as déjà courue, puis trace un parcours par les rues qui te manquent.",
    nav: { support: "Aide", signIn: "Connexion", otherLocale: "English", otherFlag: "🇬🇧" },
    hero: {
      title: "Toutes les rues que tu as courues, sur une seule carte.",
      body: "Ramène tes courses d'Apple Santé ou de Strava : Cityfil en fait des rues qui t'appartiennent. Puis il trace la sortie qui prend celles qui te manquent.",
      definition:
        "Cityfil est une app gratuite, sur iPhone et sur le web, pour courir toutes les rues de ta ville à partir de tes courses Apple Santé ou Strava.",
      facts: "Gratuit · iPhone · Apple Santé et Strava",
      mapAlt: "Les rues de Montreuil, certaines allumées en orange là où un coureur est passé",
    },
    legend: { covered: "Rues courues", remaining: "Rues à prendre", route: "Ton prochain parcours" },
    scenes: [
      {
        id: "coverage",
        eyebrow: "Tes villes",
        title: "Chaque ville, en pourcentage.",
        body: "Cityfil reprend tes anciennes courses d'Apple Santé ou de Strava et retrouve chaque rue où elles sont passées. Rien à saisir deux fois : ta première carte a déjà des années.",
      },
      {
        id: "remaining",
        eyebrow: "Ta carte",
        title: "L'orange est à toi. Le doré reste à prendre.",
        body: "Vois exactement quelles rues tu as courues et lesquelles il te reste, jusqu'à l'impasse que tu évites toujours.",
      },
      {
        id: "route",
        eyebrow: "Ta prochaine sortie",
        title: "Tes 8 km habituels, par des rues jamais courues.",
        body: "Donne une distance. Cityfil trace une boucle depuis là où tu es, par des rues que tu n'as jamais courues. Même effort, mais ta ville avance : +2,3 % sur celle-ci. Et quand il reste peu, la distance exacte pour la finir d'une traite.",
      },
      {
        id: "web",
        eyebrow: "Sur le web",
        title: "Prépare-la sur grand écran.",
        body: "Sur app.cityfil.run tu vois toute la ville d'un coup : choisis d'où part la sortie, sa longueur, et enregistre le parcours sur ton profil.",
      },
      {
        id: "phone",
        eyebrow: "Sur ton iPhone",
        title: "Range ton téléphone. Il te dit où tourner.",
        body: "Le parcours préparé sur le web t'attend dans l'app. Une voix annonce chaque virage, écran verrouillé, musique dans les oreilles : tu ne t'arrêtes plus à chaque carrefour pour regarder la carte. Pas de parcours prêt ? Dessine-le au doigt.",
      },
      {
        id: "rivals",
        eyebrow: "Rivaux",
        title: "Chaque ville a son podium.",
        body: "Vois ta place parmi ceux qui courent les mêmes rues, et invite l'ami qui te bat toujours sur les segments.",
      },
    ],
    stage: {
      conquered: "de Montreuil conquis",
      left: "86,9 km à prendre",
      routeMeta: "8,7 km · 52 min · +2,3 % de la ville",
      save: "Enregistrer pour mon téléphone",
      go: "Go",
      address: "app.cityfil.run/plan",
      podium: ["Anonyme", "Anonyme", "Toi"],
      city: "Montreuil",
      standing: "Exemple",
    },
    titles: {
      eyebrow: "Titres de ville",
      title: "Trois titres. Un seul est à vie.",
      body: "Le premier à courir toutes les rues marque la ville pour toujours. Les deux autres se défendent.",
      items: [
        { name: "Fondateur", body: "Le premier à courir toutes les rues. Personne ne te le reprendra." },
        {
          name: "Conquérant",
          body: "A fini la ville avec le moins de kilomètres. Plus efficace que toi ? Il te le prend.",
        },
        { name: "Gardien", body: "A le plus couru la ville ce mois-ci. Remis en jeu chaque mois." },
      ],
    },
    answers: {
      title: "Avant que tu demandes",
      items: [
        {
          question: "Je suis déjà mes rues ailleurs.",
          answer:
            "Alors tes courses Apple Santé ou Strava te donnent la même carte ici en quelques minutes. Ce que Cityfil ajoute, c'est la sortie elle-même : le parcours par ce qui reste, annoncé virage par virage, et des coureurs à battre.",
        },
        {
          question: "Personne que je connais n'est sur Cityfil.",
          answer:
            "Cityfil est jeune : le classement de ta ville est peut-être encore vide. Un lien d'invitation suffit à faire d'un ami ton rival, et presque toutes les villes attendent encore leur Fondateur.",
        },
        {
          question: "Faut-il un compte Strava ?",
          answer:
            "Pas sur iPhone : connecte-toi avec Apple, puis ramène tes courses d'Apple Santé ou enregistre-les dans l'app. Apple Santé doit contenir le tracé de chaque course, comme avec une Apple Watch ; Garmin ne l'y envoie pas, donc une montre Garmin passe par Strava. L'app web, elle, ne s'ouvre qu'avec Strava.",
        },
        {
          question: "Que fait Cityfil de mon compte Strava ?",
          answer:
            "Sur le web, il lit seulement tes courses. L'app iPhone peut aussi envoyer sur Strava une course enregistrée avec elle, quand tu la termines. Elle ne publie rien d'autre.",
        },
        {
          question: "Cityfil est-il sur Android ?",
          answer:
            "Il n'y a pas d'app Android. L'app web, app.cityfil.run, marche dans un navigateur Android : elle montre tes rues et trace tes sorties, sans guidage vocal. Elle demande un compte Strava, et Strava limite le nombre de nouveaux coureurs. L'app iPhone demande iOS 26 ou plus récent.",
        },
        {
          question: "Ma ville est-elle sur Cityfil ?",
          answer: `Cityfil importe les rues d'une ville depuis OpenStreetMap dès qu'une de tes courses y passe. Au ${cityFiguresDate("fr")}, ${CITY_FIGURES.importedCities} villes étaient cartographiées, dont ${cityStreetKilometersList("fr")}.`,
        },
        {
          question: "Qui me voit ?",
          answer:
            "Dans les classements, tu es un coureur anonyme tant que tu ne choisis pas un profil public. Tu peux quitter les classements, et supprimer ton compte et tes données à tout moment.",
        },
      ],
    },
    closing: {
      title: "Vois quelle part de ta ville est déjà à toi.",
      body: "Il te faut un iPhone et environ deux minutes, avec Apple ou avec Strava.",
    },
    footer: {
      support: "Aide",
      guide: "Courir toutes les rues",
      cities: "Villes",
      blog: "Blog",
      press: "Presse",
      compare: "Comparatif",
      privacy: "Confidentialité",
      web: "App web",
    },
  },
};
