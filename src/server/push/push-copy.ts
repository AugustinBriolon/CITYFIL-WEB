import { formatPushDistance, formatPushShare } from "./push-format";

/**
 * Every notification's words, written here rather than in the app: a new kind then reaches devices running an
 * older app, which would otherwise show a raw string key. French for a French device, English otherwise.
 * The emoji leads every title: iOS cuts a long title at its end.
 */
export type PushCopy = { title: string; body: string };

const isFrench = (locale: string) => locale.toLowerCase().startsWith("fr");

export function analysisCompleteCopy(locale: string): PushCopy {
  return isFrench(locale)
    ? {
        title: "🗺️ Ta carte est prête",
        body: "Toutes tes courses sont posées. Viens voir les rues qui t'appartiennent déjà 👀",
      }
    : { title: "🗺️ Your map is ready", body: "Every run is on the map. Come see which streets are already yours 👀" };
}

export function runSyncedCopy(gain: { gainedMeters: number; name: string; share: number }, locale: string): PushCopy {
  const distance = formatPushDistance(gain.gainedMeters, locale);
  const share = formatPushShare(gain.share, locale);
  return isFrench(locale)
    ? {
        title: `🔥 +${distance} conquis à ${gain.name}`,
        body: `Ta course est passée : ${share} de la ville est à toi. On remet ça ?`,
      }
    : {
        title: `🔥 +${distance} conquered in ${gain.name}`,
        body: `Your run is in: ${share} of the city is yours. Go again?`,
      };
}

/** What a quiet runner can win in one run. */
export type QuietGoal = { name: string; remainingMeters: number; share: number } & (
  { kind: "city" } | { kind: "neighbourhood"; cityName: string }
);

/**
 * A runner who stopped running: a win within one run, with what is left of it, beats a generic "come back". `goal` is
 * null when none is that close.
 */
export function quietRunnerCopy(goal: QuietGoal | null, daysQuiet: number, locale: string): PushCopy {
  const fr = isFrench(locale);
  if (!goal)
    return fr
      ? { title: "👟 Tes rues t'attendent", body: `${daysQuiet} jours sans course. Une sortie et la carte se remplit.` }
      : {
          title: "👟 Your streets are waiting",
          body: `${daysQuiet} days without a run. One run and the map fills in.`,
        };
  const left = formatPushDistance(goal.remainingMeters, locale);
  const share = formatPushShare(goal.share, locale);
  if (goal.kind === "neighbourhood") {
    // A small city is one neighbourhood, named after it.
    const city = goal.cityName === goal.name ? null : goal.cityName;
    return fr
      ? {
          title: `🏁 Plus que ${left} pour conquérir ${goal.name}`,
          body: `${city ? `Quartier de ${city} : tu` : "Tu"} en es à ${share}, et ça fait ${daysQuiet} jours. On y retourne ?`,
        }
      : {
          title: `🏁 Only ${left} left to conquer ${goal.name}`,
          body: `${city ? `Part of ${city}: you're` : "You're"} at ${share}, and it's been ${daysQuiet} days. Back at it?`,
        };
  }
  return fr
    ? {
        title: `🏁 Plus que ${left} pour finir ${goal.name}`,
        body: `Tu en es à ${share}, et ça fait ${daysQuiet} jours. On y retourne ?`,
      }
    : {
        title: `🏁 Only ${left} left to finish ${goal.name}`,
        body: `You're at ${share}, and it's been ${daysQuiet} days. Back at it?`,
      };
}

/** "2e" / "2nd": the place a runner drops to. */
function place(rank: number, locale: string): string {
  if (isFrench(locale)) return rank === 1 ? "1re" : `${rank}e`;
  const suffix = { one: "st", two: "nd", few: "rd", other: "th" }[
    new Intl.PluralRules("en", { type: "ordinal" }).select(rank) as "one" | "two" | "few" | "other"
  ];
  return `${rank}${suffix}`;
}

/** Drama: someone took your place. `name` is null when the ranking would not name them (a private runner). */
export function passedCopy(pass: { name: string | null; city: string; rank: number }, locale: string): PushCopy {
  return isFrench(locale)
    ? {
        title: `😱 ${pass.name ?? "Un coureur"} t'a doublé à ${pass.city}`,
        body: `Tu tombes à la ${place(pass.rank, locale)} place. Tu vas laisser passer ça ? 👊`,
      }
    : {
        title: `😱 ${pass.name ?? "A runner"} just passed you in ${pass.city}`,
        body: `You drop to ${place(pass.rank, locale)}. Are you letting that slide? 👊`,
      };
}

/** "Janvier" / "January": the month a season id names, ready to open a sentence. */
function monthName(seasonId: string, locale: string): string {
  const name = new Intl.DateTimeFormat(isFrench(locale) ? "fr" : "en", { month: "long", timeZone: "UTC" }).format(
    new Date(`${seasonId}-01T00:00:00Z`),
  );
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The 1st: every board starts again, so anyone can lead. */
export function monthStartedCopy(seasonId: string, locale: string): PushCopy {
  const month = monthName(seasonId, locale);
  return isFrench(locale)
    ? { title: "🏁 Nouveau mois, tout le monde à 0", body: `${month} commence. Cours une rue et prends la tête.` }
    : { title: "🏁 New month, everyone's at 0", body: `${month} starts now. Run a street and take the lead.` };
}

/** The 8th, once the month is final: where the runner finished. */
export function monthFinishedCopy(
  result: { seasonId: string; rank: number; total: number; meters: number },
  locale: string,
): PushCopy {
  const month = monthName(result.seasonId, locale);
  const emoji = result.rank === 1 ? "👑" : "🏆";
  const distance = formatPushDistance(result.meters, locale);
  return isFrench(locale)
    ? {
        title: `${emoji} ${month} : ${place(result.rank, locale)} place sur ${result.total}`,
        body: `Le mois est terminé. Tu as couru ${distance} de rues.`,
      }
    : {
        title: `${emoji} ${month}: ${place(result.rank, locale)} of ${result.total}`,
        body: `The month is over. You ran ${distance} of streets.`,
      };
}

/** A neighbourhood taken, and how many more came with it in the same refresh. */
export function zoneConqueredCopy(zone: { name: string; cityName: string }, others: number, locale: string): PushCopy {
  const fr = isFrench(locale);
  const more =
    others === 0 ? "" : fr ? ` Et ${others} autre${others > 1 ? "s" : ""} avec.` : ` And ${others} more with it.`;
  return fr
    ? { title: `🏁 ${zone.name}, c'est chez toi`, body: `Un quartier de ${zone.cityName} conquis.${more} Le suivant ?` }
    : { title: `🏁 ${zone.name} is yours`, body: `You conquered a part of ${zone.cityName}.${more} Next one?` };
}

/** The badge a notification leads with: its family, the figure struck on it, and its city for a Conquest badge. */
export type HeadlineBadge =
  { family: "explorer" | "season" | "communes"; figure: number } | { family: "conquest"; cityName: string | null };

/** A new badge, and how many more came with it in the same refresh: one notification per batch, never one each. */
export function badgeEarnedCopy(badge: HeadlineBadge, others: number, locale: string): PushCopy {
  const fr = isFrench(locale);
  const more =
    others === 0
      ? ""
      : fr
        ? ` +${others} autre${others > 1 ? "s" : ""} badge${others > 1 ? "s" : ""} débloqué${others > 1 ? "s" : ""}.`
        : ` +${others} more badge${others > 1 ? "s" : ""} unlocked.`;
  switch (badge.family) {
    case "conquest": {
      const city = badge.cityName ?? (fr ? "Une ville" : "A city");
      return fr
        ? { title: `🏆 ${city} conquise à 100 %`, body: `Chaque rue est à toi. Ta médaille t'attend.${more}` }
        : { title: `🏆 ${city} conquered at 100%`, body: `Every street is yours. Your medal is waiting.${more}` };
    }
    case "explorer":
      return fr
        ? {
            title: `🏅 Badge Explorateur : ${badge.figure} km`,
            body: `${badge.figure} km de rues courues, chacune comptée une fois.${more}`,
          }
        : {
            title: `🏅 Explorer badge: ${badge.figure} km`,
            body: `${badge.figure} km of streets run, each counted once.${more}`,
          };
    case "season":
      return fr
        ? {
            title: `🏅 Badge de saison : ${badge.figure} km`,
            body: `${badge.figure} km de nouvelles rues ce mois-ci. Continue !${more}`,
          }
        : {
            title: `🏅 Season badge: ${badge.figure} km`,
            body: `${badge.figure} km of new streets this month. Keep going!${more}`,
          };
    case "communes":
      return fr
        ? { title: `🏅 Badge Communes : ${badge.figure}`, body: `Tu as couru dans ${badge.figure} communes.${more}` }
        : { title: `🏅 Towns badge: ${badge.figure}`, body: `You have run in ${badge.figure} towns.${more}` };
  }
}

/** The account a new runner signed up with. */
export type SignUpWay = "apple" | "strava";

/** What the owner of Cityfil is told: what is broken, and who arrives (ADR 0108). */
export type OwnerAlert =
  | { kind: "stuck-import"; runners: number }
  | { kind: "silent-sync"; days: number }
  | { kind: "strava-refused" }
  | { kind: "new-runner"; way: SignUpWay };

export function ownerAlertCopy(alert: OwnerAlert, locale: string): PushCopy {
  const french = isFrench(locale);
  switch (alert.kind) {
    case "stuck-import":
      return french
        ? {
            title: "🛠️ Import bloqué",
            body: `Coureurs sans leur carte depuis plus d'une heure : ${alert.runners}. Regarde la console admin.`,
          }
        : {
            title: "🛠️ Import stuck",
            body: `Runners without their map for over an hour: ${alert.runners}. Check the admin console.`,
          };
    case "silent-sync":
      return french
        ? {
            title: "🛠️ Plus aucune course de Strava",
            body: `Rien reçu depuis ${alert.days} jours. Vérifie les webhooks Strava.`,
          }
        : {
            title: "🛠️ No more runs from Strava",
            body: `Nothing received for ${alert.days} days. Check the Strava webhooks.`,
          };
    case "strava-refused":
      return french
        ? { title: "🛠️ Strava refuse Cityfil", body: "Plus aucune course n'arrive. Regarde ta page API Strava." }
        : { title: "🛠️ Strava refuses Cityfil", body: "No run arrives any more. Check your Strava API page." };
    case "new-runner": {
      const account = alert.way === "apple" ? "Apple" : "Strava";
      return french
        ? { title: "🎉 Nouveau coureur", body: `Quelqu'un vient de rejoindre Cityfil avec ${account}.` }
        : { title: "🎉 New runner", body: `Someone just joined Cityfil with ${account}.` };
    }
  }
}
