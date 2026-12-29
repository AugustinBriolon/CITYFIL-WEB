import { toCoverageShare, type CityCoverage } from "@/lib/coverage/street-coverage";
import { formatPercent } from "@/lib/format";

/** What one run did to one city: the runner's share of its streets now, and how much of it the run added. */
export type CityConquest = { areaId: number; name: string; share: number; gain: number };
export type StravaNoteLanguage = "en" | "fr";

/** Below this a run only grazed a street at a city's edge. */
const MIN_GAINED_METERS = 50;

/** Every city a run conquered streets in, the most first. A city whose streets are still importing is left out. */
export function cityConquests(before: CityCoverage[], after: CityCoverage[]): CityConquest[] {
  const previous = new Map(before.map((city) => [city.areaId, city.coveredMeters]));
  return after
    .map((city) => ({
      city,
      gained: city.coveredMeters - (previous.get(city.areaId) ?? 0),
      share: toCoverageShare(city),
    }))
    .filter(({ gained, share }) => share != null && gained >= MIN_GAINED_METERS)
    .sort((a, b) => b.gained - a.gained)
    .map(({ city, gained, share }) => ({
      areaId: city.areaId,
      name: city.name,
      share: share!,
      gain: gained / city.totalMeters,
    }));
}

/** The address every Strava copy ends with: short, ours, and it opens the App Store (next.config.ts). */
const APP_LINK = "https://cityfil.run/app";

/**
 * The title and description of a run's Strava copy, kept short: friends read it on every run. The crown opens the title
 * and the last line, always, so a run by Cityfil is recognised without naming it in the title.
 */
export function stravaNote(
  runName: string,
  cities: CityConquest[],
  language: StravaNoteLanguage,
): { title: string; description: string } {
  const french = language === "fr";
  const lines = cities.map(({ name, share, gain }) => {
    const added = formatGain(gain, language);
    const total = `${formatPercent(share, language)} ${french ? "des rues" : "of its streets"}`;
    return `${name}${french ? " :" : ":"} ${total}${added && ` (${added})`}`;
  });
  return {
    title: `👑 ${titleSubject(runName, cities[0], language)}`,
    description: [...lines, `👑 Cityfil · ${APP_LINK}`].join("\n"),
  };
}

/** The city the run conquered most in and what it added there; the run's city alone when it conquered nothing. */
function titleSubject(runName: string, first: CityConquest | undefined, language: StravaNoteLanguage): string {
  if (!first) return runName.replace(/^Cityfil · /, "");
  const added = formatGain(first.gain, language);
  return added ? `${first.name} ${added} ${language === "fr" ? "conquis" : "conquered"}` : first.name;
}

/** "+0.31%", or nothing when the run added too little to show at two decimals. */
function formatGain(gain: number, language: StravaNoteLanguage): string {
  if (gain < 0.0001) return "";
  const value = (gain * 100).toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return language === "fr" ? `+${value} %` : `+${value}%`;
}
