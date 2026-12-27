/** Below this, a district joins a neighbour: a win should ask for a run or two at least (ADR 0094). */
export const DISTRICT_MIN_METERS = 2_500;

/** Above this, a district is cut: past it, a win is out of reach of a slow runner. */
export const DISTRICT_MAX_METERS = 20_000;

/** The middle of a piece of street, in metres on a flat map, and how long the piece is. */
export type StreetPoint = { east: number; north: number; meters: number };

type Box = { west: number; south: number; east: number; north: number };

/** A part of a neighbourhood too large for one win: its share of the map, and its streets by index. */
export type ZonePart = { name: string; box: Box; members: number[] };

/** One official statistical district (INSEE's IRIS): "Roquette 7". */
export type District = { name: string; meters: number; center: readonly [number, number] };

/** Districts that touch, by index, and how long their common border is. */
export type DistrictBorder = readonly [one: number, other: number, length: number];

export type DistrictGroup = { name: string; members: number[] };

type Group = DistrictGroup & { meters: number };

/** What a planner added to a place's name: "ZAC de Charlebourg", "Roquette 7", "Gabriel Péri-Îlot 26". */
const DEVELOPMENT = /^ZAC (?:de la |de l'|du |des |de |d')?/;
const NUMBERED = /(?:-Îlot)?[\s-]+\d+$/;
const CARDINAL = /[\s-]+(?:Nord|Sud|Est|Ouest)(?:[\s-](?:Est|Ouest))?$/i;

/** Names that say where a place lies already: "Millau Ouest", "Yaiza Sud-Ouest 1", "Plaisance Centre". */
const LOCATED = /(?:^|[\s-])(?:Nord|Sud|Est|Ouest|Centre)(?: \d+)?$/i;

const stemOf = (name: string) => name.replace(CARDINAL, "");

/** Neighbourhoods as locals name them: numbered districts together, the tiny ones joined to the one beside them. */
export function groupDistricts(districts: readonly District[], borders: readonly DistrictBorder[]): DistrictGroup[] {
  const byName = new Map<string, number[]>();
  districts.forEach(({ name }, index) => {
    const base = name.replace(NUMBERED, "").replace(DEVELOPMENT, "");
    byName.set(base, [...(byName.get(base) ?? []), index]);
  });
  const metersOf = (members: readonly number[]) => members.reduce((sum, index) => sum + districts[index]!.meters, 0);
  let groups: Group[] = [...byName]
    .flatMap(([name, members]) => halve(name, members, districts))
    .map((group) => ({ ...group, meters: metersOf(group.members) }));

  while (groups.length > 1) {
    const small = groups.reduce((least, group) => (group.meters < least.meters ? group : least));
    if (small.meters >= DISTRICT_MIN_METERS) break;
    const host = closestTo(small, groups, districts, borders);
    const [larger] = host.meters >= small.meters ? [host] : [small];
    const joined: Group = {
      name: stemOf(host.name) === stemOf(small.name) ? stemOf(host.name) : larger.name,
      members: [...host.members, ...small.members],
      meters: host.meters + small.meters,
    };
    groups = [...groups.filter((group) => group !== small && group !== host), joined];
  }
  return groups.map(({ name, members }) => ({ name, members: members.sort((a, b) => a - b) }));
}

/** The group to join: the other half of the same place first, then the longest common border, then the nearest. */
function closestTo(
  small: Group,
  groups: readonly Group[],
  districts: readonly District[],
  borders: readonly DistrictBorder[],
): Group {
  const inside = new Set(small.members);
  const shared = (group: Group) => {
    const members = new Set(group.members);
    return borders.reduce(
      (sum, [one, other, length]) =>
        (inside.has(one) && members.has(other)) || (inside.has(other) && members.has(one)) ? sum + length : sum,
      0,
    );
  };
  const apart = (group: Group) =>
    Math.min(
      ...group.members.flatMap((one) =>
        small.members.map((other) => {
          const [a, b] = [districts[one]!.center, districts[other]!.center];
          return Math.hypot(a[0] - b[0], a[1] - b[1]);
        }),
      ),
    );
  return groups
    .filter((group) => group !== small)
    .map((group) => {
      const border = shared(group);
      return { group, border, same: border > 0 && stemOf(group.name) === stemOf(small.name), apart: apart(group) };
    })
    .reduce((best, next) => {
      if (best.same !== next.same) return next.same ? next : best;
      if (best.border !== next.border) return next.border > best.border ? next : best;
      return next.apart < best.apart ? next : best;
    }).group;
}

/** Two halves of equal street length across the longer side, when a place is too large to be one win. */
function halve(name: string, members: number[], districts: readonly District[]): DistrictGroup[] {
  const total = members.reduce((sum, index) => sum + districts[index]!.meters, 0);
  if (total <= DISTRICT_MAX_METERS || members.length < 2 || CARDINAL.test(name)) return [{ name, members }];
  const along = (axis: 0 | 1) => members.map((index) => districts[index]!.center[axis]);
  const span = (axis: 0 | 1) => Math.max(...along(axis)) - Math.min(...along(axis));
  // A degree of longitude is about two thirds of one of latitude in France.
  const axis = span(0) * 0.67 > span(1) ? 0 : 1;
  const sorted = [...members].sort((a, b) => districts[a]!.center[axis] - districts[b]!.center[axis]);
  let reached = 0;
  const cut = sorted.findIndex((index) => (reached += districts[index]!.meters) >= total / 2);
  const at = Math.min(Math.max(cut + 1, 1), sorted.length - 1);
  const [low, high] = axis === 0 ? ["Ouest", "Est"] : ["Sud", "Nord"];
  return [
    { name: `${name} ${low}`, members: sorted.slice(0, at) },
    { name: `${name} ${high}`, members: sorted.slice(at) },
  ];
}

const EVERYWHERE: Box = { west: -Infinity, south: -Infinity, east: Infinity, north: Infinity };

/**
 * Halves of equal street length, across the longer side, until each is a win within reach (ADR 0104). INSEE gives a
 * small town's whole countryside to one district, which has nothing smaller to be cut along.
 */
export function splitLargeZone(name: string, streets: readonly StreetPoint[]): ZonePart[] {
  const parts = halveStreets(
    streets.map((_, index) => index),
    EVERYWHERE,
    streets,
  );
  if (parts.length < 2) return parts.map((part) => ({ ...part, name }));
  const middles = parts.map(({ members }) => ({
    east: members.reduce((sum, index) => sum + streets[index]!.east, 0) / members.length,
    north: members.reduce((sum, index) => sum + streets[index]!.north, 0) / members.length,
  }));
  const middle = {
    east: middles.reduce((sum, { east }) => sum + east, 0) / middles.length,
    north: middles.reduce((sum, { north }) => sum + north, 0) / middles.length,
  };
  const compass = () =>
    compassNames(middles.map(({ east, north }) => ({ east: east - middle.east, north: north - middle.north })));
  // Two halves are named by the line between them: "Nord-Est" would promise a third.
  const halves = parts[0]!.box.east < Infinity ? ["Ouest", "Est"] : ["Sud", "Nord"];
  const sides = parts.length === 2 ? halves : compass();
  // "Millau Ouest Nord" would be read as north-west: a name that already says a side gets letters instead.
  const saysSide = LOCATED.test(name);
  return parts.map((part, index) => ({
    ...part,
    name: saysSide
      ? `${name}${/\d$/.test(name) ? "" : " "}${String.fromCharCode(65 + index)}`
      : `${name} ${sides[index]!}`,
  }));
}

function halveStreets(members: number[], box: Box, streets: readonly StreetPoint[]): { box: Box; members: number[] }[] {
  const total = members.reduce((sum, index) => sum + streets[index]!.meters, 0);
  if (total <= DISTRICT_MAX_METERS || members.length < 2) return [{ box, members }];
  // The middle half of them: one road through the woods must not decide how a town is cut.
  const span = (axis: "east" | "north") => {
    const along = members.map((index) => streets[index]![axis]).sort((a, b) => a - b);
    return along[Math.floor(along.length * 0.75)]! - along[Math.floor(along.length * 0.25)]!;
  };
  const axis = span("east") > span("north") ? "east" : "north";
  const sorted = [...members].sort((a, b) => streets[a]![axis] - streets[b]![axis]);
  let reached = 0;
  const half = sorted.findIndex((index) => (reached += streets[index]!.meters) >= total / 2);
  const at = streets[sorted[Math.min(half + 1, sorted.length - 1)]!]![axis];
  const [low, high] = [
    sorted.filter((index) => streets[index]![axis] < at),
    sorted.filter((index) => streets[index]![axis] >= at),
  ];
  // Every street on one line across: nothing to cut between.
  if (low.length === 0) return [{ box, members }];
  const [before, after] =
    axis === "east"
      ? [
          { ...box, east: at },
          { ...box, west: at },
        ]
      : [
          { ...box, north: at },
          { ...box, south: at },
        ];
  return [...halveStreets(low, before, streets), ...halveStreets(high, after, streets)];
}

const SIDES = ["Est", "Nord-Est", "Nord", "Nord-Ouest", "Ouest", "Sud-Ouest", "Sud", "Sud-Est"] as const;

/** Where each place lies around the middle: the closest is the centre, from three on. Two on one side are numbered. */
export function compassNames(places: readonly { east: number; north: number }[]): string[] {
  const distances = places.map(({ east, north }) => Math.hypot(east, north));
  const centre = places.length > 2 ? distances.indexOf(Math.min(...distances)) : -1;
  const sides = places.map(({ east, north }, index) =>
    index === centre ? "Centre" : SIDES[(Math.round(Math.atan2(north, east) / (Math.PI / 4)) + 8) % 8]!,
  );
  return sides.map((side, index) => {
    if (sides.indexOf(side) === sides.lastIndexOf(side)) return side;
    return `${side} ${sides.slice(0, index + 1).filter((other) => other === side).length}`;
  });
}
