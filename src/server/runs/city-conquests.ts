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

/** The description of the run's Strava copy: one line per city, then where it comes from. */
export function stravaNote(cities: CityConquest[], language: StravaNoteLanguage): string {
  const lines = cities.map(({ name, share, gain }) => {
    const total = formatPercent(share, language);
    const added = formatGain(gain, language);
    return language === "fr"
      ? `👑 ${name} : ${total} des rues conquises${added}`
      : `👑 ${name}: ${total} of its streets conquered${added}`;
  });
  return [...lines, "cityfil.run"].join("\n");
}

/** " (+0.31%)", or nothing when the run added too little to show at two decimals. */
function formatGain(gain: number, language: StravaNoteLanguage): string {
  if (gain < 0.0001) return "";
  const value = (gain * 100).toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return language === "fr" ? ` (+${value} %)` : ` (+${value}%)`;
}
