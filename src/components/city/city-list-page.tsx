import Link from "next/link";

import { BackLink } from "@/components/app/back-link";
import { PROSE_BODY, PROSE_LINK, PROSE_MAIN, PROSE_SECTION_TITLE } from "@/components/app/prose";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import type { CityListing } from "@/server/cities/public-city-pages";

import { CITIES_PATH, cityPath, count, departmentPath, GENERATOR_PATH, kilometres, RANKINGS_PATH } from "./city-copy";
import { toCity } from "@/lib/typography/french-places";
import { frenchSpacing } from "@/lib/typography/french-spacing";

export type CityGroup = { title: string; href?: string; cities: CityListing[] };

/** A list of city pages (all of them, or one département's), grouped under headings. Props only. */
export function CityListPage(props: {
  title: string;
  intro: string;
  groups: CityGroup[];
  back: { href: string; label: string };
  /** Every département with a page, when the cities are too many to list on one page. */
  departments?: DepartmentEntry[];
}) {
  return (
    <main className={PROSE_MAIN}>
      <header className="flex items-center justify-between gap-4">
        <CityfilLogo className="text-base" />
        <BackLink href={props.back.href} label={props.back.label} />
      </header>
      <div className="flex flex-col gap-3">
        <p className="eyebrow text-ember">Courir en ville</p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance">{frenchSpacing(props.title)}</h1>
        <p className={PROSE_BODY}>{frenchSpacing(props.intro)}</p>
        <p className="text-sm">
          <Link href={GENERATOR_PATH} className={PROSE_LINK}>
            Générer un parcours de 5, 10 ou 15 km
          </Link>
          {" · "}
          <Link href={RANKINGS_PATH} className={PROSE_LINK}>
            Le classement des villes par longueur de rues
          </Link>
        </p>
      </div>
      {props.groups.map((group) => (
        <section key={group.title} className="flex flex-col gap-3">
          <h2 className={PROSE_SECTION_TITLE}>
            {group.href ? (
              <Link href={group.href} className={PROSE_LINK}>
                {group.title}
              </Link>
            ) : (
              group.title
            )}
          </h2>
          <ul className="flex flex-col">
            {group.cities.map((city) => (
              <li key={city.slug} className="flex justify-between gap-4 border-b border-border py-2 text-sm">
                <Link href={cityPath(city.slug)} className={PROSE_LINK}>
                  Courir {toCity(city.name)}
                </Link>
                <span className="text-muted-foreground tabular-nums">
                  {kilometres(city.streetLengthMeters)} km · {count(city.streetCount)} rues
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {props.departments && props.departments.length > 0 && (
        <section aria-labelledby="departements" className="flex flex-col gap-3">
          <h2 id="departements" className={PROSE_SECTION_TITLE}>
            Par département
          </h2>
          <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            {props.departments.map((department) => (
              <li key={department.href} className="flex justify-between gap-4 border-b border-border py-2 text-sm">
                <Link href={department.href} className={PROSE_LINK}>
                  {department.name}
                </Link>
                <span className="text-muted-foreground tabular-nums">
                  {department.cityCount} {department.cityCount > 1 ? "villes" : "ville"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

/** Cities grouped by département (alphabetical), then the cities outside France. */
export function groupByDepartment(cities: CityListing[]): CityGroup[] {
  const groups = new Map<string, CityGroup>();
  for (const city of cities) {
    const key = city.department?.code ?? "~";
    const group = groups.get(key) ?? {
      title: city.department?.name ?? "Hors de France",
      href: city.department ? departmentPath(city.department.slug) : undefined,
      cities: [],
    };
    group.cities.push(city);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => (a.href ? 0 : 1) - (b.href ? 0 : 1) || a.title.localeCompare(b.title, "fr"),
  );
}

export type DepartmentEntry = { name: string; href: string; cityCount: number };

/** Every département that has cities, alphabetical, with its city count. */
export function departmentDirectory(cities: readonly CityListing[]): DepartmentEntry[] {
  const byCode = new Map<string, DepartmentEntry>();
  for (const { department } of cities) {
    if (!department) continue;
    const entry = byCode.get(department.code) ?? {
      name: `${department.name} (${department.code})`,
      href: departmentPath(department.slug),
      cityCount: 0,
    };
    entry.cityCount += 1;
    byCode.set(department.code, entry);
  }
  return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/** The largest street networks first, cut to `limit`. */
export function largestCities(cities: readonly CityListing[], limit: number): CityListing[] {
  return [...cities].sort((a, b) => b.streetLengthMeters - a.streetLengthMeters).slice(0, limit);
}

export const ALL_CITIES = { href: CITIES_PATH, label: "Toutes les villes" };
