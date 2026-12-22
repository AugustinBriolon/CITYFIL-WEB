import { NumberTable } from "./number-table";

/** A stretch of street from one crossing to the next, in one direction. */
export type Stretch = {
  from: number;
  to: number;
  meters: number;
  /** What running it is worth, in metres of new street. */
  worth: number;
  /** The streets it runs, other carriageways included: no two stretches of a loop share one. */
  streets: readonly number[];
  /** Headings in degrees, leaving `from` and arriving at `to`. */
  headingOut: number;
  headingIn: number;
};

/** What passing a crossing again costs, in metres of new street: a line that keeps crossing itself cannot be read. */
export const CROSSING_COST_METERS = 80;
/** How long a way round may be, and the part of the loop it stands in for: a few blocks. */
const WAY_ROUND_METERS = 900;
/** New street a way round must bring per metre it adds: under that, the run is longer for nothing. */
const LEAST_WORTH_PER_METER = 0.25;
/** Ways round smaller than this are not worth another turn. */
const LEAST_GAIN_METERS = 30;
/** A way round adding less than this is judged as if it added it, or the smallest would always win. */
const SHORTEST_ADDED_METERS = 100;
/** Out of a crossing and back to it. */
const LONGEST_ROUND_TRIP_METERS = 1_200;
/** Ways round taken before the others are looked at again: they change what is left to take. */
const TAKEN_PER_ROUND = 4;
const MAX_ROUNDS = 40;
/** Within this of straight back is a turn back. */
const TURN_BACK_DEGREES = 30;

/** A stretch this short between two others does not hide a turn back: it is the crossing of a wide street. */
const CROSSED_METERS = 40;

function turnsBack(before: Stretch | undefined, after: Stretch | undefined): boolean {
  if (!before || !after) return false;
  const turn = Math.abs(((after.headingOut - before.headingIn + 540) % 360) - 180);
  return turn > 180 - TURN_BACK_DEGREES;
}

/** A walk that turns back somewhere, at a crossing or over a short stretch. */
function hasTurnBack(walk: readonly (Stretch | undefined)[]): boolean {
  return walk.some(
    (stretch, place) =>
      turnsBack(walk[place - 1], stretch) ||
      ((walk[place - 1]?.meters ?? Infinity) < CROSSED_METERS && turnsBack(walk[place - 2], stretch)),
  );
}

type WayRound = { first: number; end: number; stretches: number[]; addedMeters: number; score: number };

/**
 * Makes a loop longer without running a street twice: part of it is swapped for another way between the same two
 * crossings, round a block or a few, where that brings new street. Over and over, the best swaps first, until the
 * length is reached or nothing is worth it. What was swapped out is free to be taken again.
 *
 * `loop` and the result are places in `stretches`; the loop keeps its start.
 */
export function growLoop(
  stretches: readonly Stretch[],
  loop: readonly number[],
  {
    crossings,
    maxMeters,
    crossingCost = CROSSING_COST_METERS,
  }: { crossings: number; maxMeters: number; crossingCost?: number },
): number[] {
  const waysFrom: number[][] = Array.from({ length: crossings }, () => []);
  stretches.forEach((stretch, index) => waysFrom[stretch.from]!.push(index));
  const nameOf = (from: number, to: number, { streets }: Stretch) => `${from},${to},${[...streets].sort().join()}`;
  const byName = new Map(stretches.map((stretch, index) => [nameOf(stretch.from, stretch.to, stretch), index]));
  const backwards = stretches.map((stretch) => byName.get(nameOf(stretch.to, stretch.from, stretch)) ?? -1);
  // What the search knows of a crossing holds for one search only, told by its number.
  const seenIn = new Uint32Array(crossings);
  const doneIn = new Uint32Array(crossings);
  const cost = new Float64Array(crossings);
  const meters = new Float64Array(crossings);
  const worth = new Float64Array(crossings);
  const met = new Uint16Array(crossings);
  const via = new Int32Array(crossings);
  /** The first stretch of the way there: two crossings with different ones are on different sides of the start. */
  const side = new Int32Array(crossings);
  let reached: number[] = [];
  let search = 0;

  /**
   * The cheapest ways from a crossing over streets the loop does not run: new street is cheap, a crossing dear.
   * `arrivedBy`: the two stretches that lead there, the last one last.
   */
  const searchFrom = (
    from: number,
    arrivedBy: readonly [Stretch | undefined, Stretch | undefined],
    isFree: Uint8Array,
    passes: Uint16Array,
  ) => {
    search++;
    [cost[from], meters[from], worth[from], met[from], via[from]] = [0, 0, 0, 0, -1];
    seenIn[from] = search;
    side[from] = -1;
    reached = [];
    const heap: number[] = [from];
    const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b]!, heap[a]!]);
    while (heap.length > 0) {
      const node = heap[0]!;
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        for (let at = 0; ;) {
          let least = at;
          for (const child of [2 * at + 1, 2 * at + 2])
            if (child < heap.length && cost[heap[child]!]! < cost[heap[least]!]!) least = child;
          if (least === at) break;
          swap(at, least);
          at = least;
        }
      }
      if (doneIn[node] === search) continue;
      doneIn[node] = search;
      reached.push(node);
      const before = via[node]! >= 0 ? stretches[via[node]!] : arrivedBy[1];
      const earlier =
        via[node]! < 0 ? arrivedBy[0] : via[before!.from]! >= 0 ? stretches[via[before!.from]!] : arrivedBy[1];
      for (const index of waysFrom[node]!) {
        const way = stretches[index]!;
        if (!isFree[index] || doneIn[way.to] === search) continue;
        const length = meters[node]! + way.meters;
        if (length > WAY_ROUND_METERS || hasTurnBack([earlier, before, way])) continue;
        const crosses = passes[way.to]! > 0 ? 1 : 0;
        const next = cost[node]! + 1.1 * way.meters - way.worth + (crosses * crossingCost) / 2;
        if (seenIn[way.to] === search && cost[way.to]! <= next) continue;
        seenIn[way.to] = search;
        cost[way.to] = next;
        meters[way.to] = length;
        worth[way.to] = worth[node]! + way.worth;
        met[way.to] = met[node]! + crosses;
        via[way.to] = index;
        side[way.to] = node === from ? index : side[node]!;
        heap.push(way.to);
        for (let at = heap.length - 1; at > 0;) {
          const parent = (at - 1) >> 1;
          if (cost[heap[parent]!]! <= cost[heap[at]!]!) break;
          swap(at, parent);
          at = parent;
        }
      }
    }
  };

  const pathTo = (node: number, from: number): number[] => {
    const path: number[] = [];
    for (let at = node; at !== from; at = stretches[via[at]!]!.from) path.push(via[at]!);
    return path.reverse();
  };

  /** Both sides of one boulevard are one street to a runner. */
  const runsTwice = (path: readonly number[]) => {
    const streets = path.flatMap((index) => stretches[index]!.streets);
    return new Set(streets).size < streets.length;
  };

  /** The best way out of a crossing and back to it, round blocks the loop has not run; null when there is none. */
  const roundTripFrom = (
    from: number,
    isFree: Uint8Array,
    roomMeters: number,
    turnsBackWith: (path: readonly number[]) => boolean,
  ): Omit<WayRound, "first" | "end"> | null => {
    let best: Omit<WayRound, "first" | "end"> | null = null;
    for (const node of reached) {
      for (const index of waysFrom[node]!) {
        const way = stretches[index]!;
        // The two ways from the start meet across this stretch: each pair is seen from both ends, either way round.
        if (!isFree[index] || node === from || way.to === from || doneIn[way.to] !== search) continue;
        if (side[node] === side[way.to]) continue;
        const addedMeters = meters[node]! + way.meters + meters[way.to]!;
        if (addedMeters > roomMeters || addedMeters > LONGEST_ROUND_TRIP_METERS) continue;
        const gain = worth[node]! + way.worth + worth[way.to]! - crossingCost * (met[node]! + met[way.to]! + 1);
        if (gain < Math.max(LEAST_GAIN_METERS, LEAST_WORTH_PER_METER * addedMeters)) continue;
        const score = gain / Math.max(addedMeters, SHORTEST_ADDED_METERS);
        if (best && score <= best.score) continue;
        const home = pathTo(way.to, from)
          .reverse()
          .map((there) => backwards[there]!);
        const path = [...pathTo(node, from), index, ...home];
        if (home.includes(-1)) continue;
        if (runsTwice(path) || turnsBackWith(path)) continue;
        best = { stretches: path, addedMeters, score };
      }
    }
    return best;
  };

  const taken = new NumberTable(stretches.length);
  const isFree = new Uint8Array(stretches.length);
  const passes = new Uint16Array(crossings);
  let current = [...loop];
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    for (const index of current) for (const street of stretches[index]!.streets) taken.set(street, round);
    stretches.forEach(({ streets }, index) => {
      isFree[index] = streets.some((street) => taken.get(street) === round) ? 0 : 1;
    });
    passes.fill(0);
    const metersTo = [0];
    const worthTo = [0];
    for (const [place, index] of current.entries()) {
      const stretch = stretches[index]!;
      passes[stretch.to]! += 1;
      metersTo.push(metersTo[place]! + stretch.meters);
      worthTo.push(worthTo[place]! + stretch.worth);
    }
    let total = metersTo.at(-1)!;

    const found: WayRound[] = [];
    for (let first = 0; first < current.length; first++) {
      const from = stretches[current[first]!]!.from;
      const at = (place: number) => stretches[current[place]!];
      searchFrom(from, [at(first - 2), at(first - 1)], isFree, passes);
      /** With `path` in place of the loop's stretches up to `end`. */
      const turnsBackWith = (path: readonly number[], end: number) =>
        hasTurnBack([at(first - 2), at(first - 1), ...path.map((index) => stretches[index]!), at(end), at(end + 1)]);
      const round = roundTripFrom(from, isFree, maxMeters - total, (path) => turnsBackWith(path, first));
      if (round) found.push({ first, end: first, ...round });
      let passesLost = 0;
      for (let end = first + 1; end <= current.length && metersTo[end]! - metersTo[first]! <= WAY_ROUND_METERS; end++) {
        if (end > first + 1 && passes[stretches[current[end - 1]!]!.from]! > 1) passesLost++;
        const to = stretches[current[end - 1]!]!.to;
        if (seenIn[to] !== search || via[to]! < 0) continue;
        const addedMeters = meters[to]! - (metersTo[end]! - metersTo[first]!);
        // The crossing it comes back to was passed before too.
        const crossingsAdded = met[to]! - 1 - passesLost;
        const gain = worth[to]! - (worthTo[end]! - worthTo[first]!) - crossingCost * crossingsAdded;
        if (gain < Math.max(LEAST_GAIN_METERS, LEAST_WORTH_PER_METER * addedMeters)) continue;
        if (total + addedMeters > maxMeters) continue;
        const path = pathTo(to, from);
        if (runsTwice(path) || turnsBackWith(path, end)) continue;
        found.push({
          first,
          end,
          stretches: path,
          addedMeters,
          score: gain / Math.max(addedMeters, SHORTEST_ADDED_METERS),
        });
      }
    }

    const chosen: WayRound[] = [];
    const claimed = new Set<number>();
    for (const way of found.sort((a, b) => b.score - a.score)) {
      if (chosen.length === TAKEN_PER_ROUND) break;
      if (total + way.addedMeters > maxMeters) continue;
      if (chosen.some((other) => way.first <= other.end && way.end >= other.first)) continue;
      const streets = way.stretches.flatMap((index) => stretches[index]!.streets);
      if (streets.some((street) => claimed.has(street))) continue;
      for (const street of streets) claimed.add(street);
      chosen.push(way);
      total += way.addedMeters;
    }
    if (chosen.length === 0) break;
    // From the end, so the places of the others still hold.
    for (const { first, end, stretches: path } of chosen.sort((a, b) => b.first - a.first))
      current = [...current.slice(0, first), ...path, ...current.slice(end)];
  }
  return current;
}
