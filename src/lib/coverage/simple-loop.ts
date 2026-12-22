/** A stretch of street from one crossing to the next, in one direction. */
export type Stretch = {
  from: number;
  to: number;
  meters: number;
  /** What running it is worth, in metres of new street. */
  worth: number;
  /** Headings in degrees, leaving `from` and arriving at `to`. */
  headingOut: number;
  headingIn: number;
  streets: readonly number[];
  /** The other carriageways of those streets: both sides of an avenue are one street to a runner. */
  otherSides: readonly number[];
  /** Where it goes, in metres from anywhere: a point every few metres, both ends included. */
  points: readonly (readonly [number, number])[];
};

/**
 * A loop: stretches that never meet again. A start that is not on one has a way to it, `stem`, and a way `back`: by
 * other streets when there are some, else the same ones.
 */
export type SimpleLoop = { stem: number[]; ring: number[]; back: number[]; meters: number; worth: number };

/** What the way to the ring takes, which the ring must keep clear of. */
type Stem = { places: ReadonlySet<number>; conflicts: ReadonlySet<number> };

/** Crossings this near each other are one place to a runner: both sides of an avenue, the exits of a roundabout. */
const SAME_PLACE_METERS = 25;
/** Two stretches this near each other are run side by side, or cross on a bridge. */
const BESIDE_METERS = 15;
/** Two stretches that share a crossing are near each other there: looked at only past this far from it. */
const LEAVING_METERS = 45;
/** Stretches run one right after the other may be close: that is how a wide crossing is crossed. */
const ONE_AFTER_THE_OTHER_METERS = 60;
/** Within this of straight back is a turn back. */
const TURN_BACK_DEGREES = 30;
/** A stretch this short between two others does not hide a turn back: it is the crossing of a wide street. */
const CROSSED_METERS = 40;
/** New street a way round must bring per metre it adds. */
const LEAST_WORTH_PER_METER = 0.2;
/** Each metre is worth this much while the ring is short of the length asked, new street or not. */
const FILLING_WORTH = 0.6;
/** What one more turn costs, in metres of new street: a run is not a maze. */
const TURN_COST_METERS = 35;
/** A change of heading this large is a turn. */
const TURN_DEGREES = 45;
/** A way round adding less than this is judged as if it added it, or the smallest would always win. */
const SHORTEST_ADDED_METERS = 100;
/** Crossings a search for a way round looks at: a few blocks in town, a few roads in the country. */
const CROSSINGS_LOOKED_AT = 180;
const MAX_ROUNDS = 60;
/** Ways round taken before the others are looked at again: they change what is left to take. */
const SWAPS_A_ROUND = 4;
const FAR_BEARINGS = 16;
const FAR_SHARES = [0.1, 0.2, 0.3, 0.4];
/** Enough rings to choose from, and tries without one after which a start is given up. */
const RINGS_FOUND = 10;
const FAR_TRIED_IN_VAIN = 24;
const RINGS_GROWN = 3;
const NEW_STREETS_AIMED_AT = 16;
/** Crossings a ring is looked for from, the start first. */
const ROOTS_TRIED = 30;
/** The way to the ring and back may take this much of the run. */
const LONGEST_STEM_SHARE = 0.8;
/** What a metre run there and back costs, in metres of new street: it looks like a mistake. */
const STEM_COST = 3;
/** Going this far, and this many times the straight line, to come out this near is a curl: a roundabout run all round. */
const CURL = { leastMeters: 60, mostMeters: 260, gapMeters: 40, timesStraight: 2.5 } as const;
/** A way back by other streets may be this many times the way there. */
const LONGEST_WAY_BACK = 3;
/** Shorter than this, the way to the ring is not worth another way back. */
const SHORT_STEM_METERS = 60;

type Heap = { push: (cost: number, item: number) => void; pop: () => number; size: () => number };

function createHeap(): Heap {
  const costs: number[] = [];
  const items: number[] = [];
  const swap = (a: number, b: number) => {
    [costs[a], costs[b]] = [costs[b]!, costs[a]!];
    [items[a], items[b]] = [items[b]!, items[a]!];
  };
  return {
    size: () => items.length,
    push(cost, item) {
      costs.push(cost);
      items.push(item);
      for (let at = items.length - 1; at > 0;) {
        const parent = (at - 1) >> 1;
        if (costs[parent]! <= costs[at]!) break;
        swap(at, parent);
        at = parent;
      }
    },
    pop() {
      swap(0, items.length - 1);
      costs.pop();
      const item = items.pop()!;
      for (let at = 0; ;) {
        let least = at;
        for (const child of [2 * at + 1, 2 * at + 2])
          if (child < items.length && costs[child]! < costs[least]!) least = child;
        if (least === at) return item;
        swap(at, least);
        at = least;
      }
    },
  };
}

function turnsBack(before: Stretch | undefined, after: Stretch | undefined): boolean {
  if (!before || !after) return false;
  const turn = Math.abs(((after.headingOut - before.headingIn + 540) % 360) - 180);
  return turn > 180 - TURN_BACK_DEGREES;
}

function turnsIn(walk: readonly (Stretch | undefined)[]): number {
  let turns = 0;
  for (let step = 1; step < walk.length; step++) {
    const [before, after] = [walk[step - 1], walk[step]];
    if (!before || !after) continue;
    if (Math.abs(((after.headingOut - before.headingIn + 540) % 360) - 180) > TURN_DEGREES) turns++;
  }
  return turns;
}

/** A walk that turns back somewhere, at a crossing or over a short stretch. */
function hasTurnBack(walk: readonly (Stretch | undefined)[]): boolean {
  return walk.some(
    (stretch, place) =>
      turnsBack(walk[place - 1], stretch) ||
      ((walk[place - 1]?.meters ?? Infinity) < CROSSED_METERS && turnsBack(walk[place - 2], stretch)),
  );
}

/** Number of the place each crossing belongs to: crossings joined by a short stretch are one place. */
function placesOf(stretches: readonly Stretch[], crossings: number): Int32Array {
  const place = Int32Array.from({ length: crossings }, (_, crossing) => crossing);
  const rootOf = (crossing: number) => {
    let root = crossing;
    while (place[root] !== root) root = place[root] = place[place[root]!]!;
    return root;
  };
  for (const { from, to, meters } of stretches) if (meters < SAME_PLACE_METERS) place[rootOf(from)] = rootOf(to);
  for (let crossing = 0; crossing < crossings; crossing++) place[crossing] = rootOf(crossing);
  return place;
}

/** For each stretch, those that cannot be in a loop with it: beside it, or across it on a bridge. */
function conflictsOf(
  stretches: readonly Stretch[],
  backwards: readonly number[],
  place: Int32Array,
): readonly (readonly number[])[] {
  const conflicts: Set<number>[] = stretches.map(() => new Set());
  const cells = new Map<number, { stretch: number; point: number }[]>();
  const cellOf = (x: number, y: number) =>
    (Math.floor(x / BESIDE_METERS) + 2 ** 20) * 2 ** 21 + Math.floor(y / BESIDE_METERS) + 2 ** 20;
  const isNearEnd = ({ points }: Stretch, point: number, crossing: number, stretch: Stretch) => {
    const [x, y] = points[point]!;
    const [endX, endY] = crossing === stretch.from ? points[0]! : points.at(-1)!;
    return Math.hypot(x - endX, y - endY) < LEAVING_METERS;
  };
  stretches.forEach((stretch, index) => {
    if (backwards[index]! < index) return;
    for (const [point, [x, y]] of stretch.points.entries()) {
      for (const dx of [-BESIDE_METERS, 0, BESIDE_METERS])
        for (const dy of [-BESIDE_METERS, 0, BESIDE_METERS])
          for (const near of cells.get(cellOf(x + dx, y + dy)) ?? []) {
            if (near.stretch === index || conflicts[index]!.has(near.stretch)) continue;
            const other = stretches[near.stretch]!;
            const [otherX, otherY] = other.points[near.point]!;
            if (Math.hypot(x - otherX, y - otherY) >= BESIDE_METERS) continue;
            const ends = [place[other.from], place[other.to]];
            const shared = [stretch.from, stretch.to].filter((end) => ends.includes(place[end]));
            if (shared.some((end) => isNearEnd(stretch, point, end, stretch))) continue;
            for (const a of [index, backwards[index]!])
              for (const b of [near.stretch, backwards[near.stretch]!]) {
                conflicts[a]!.add(b);
                conflicts[b]!.add(a);
              }
          }
    }
    for (const [point, [x, y]] of stretch.points.entries()) {
      const cell = cellOf(x, y);
      const here = cells.get(cell);
      if (here) here.push({ stretch: index, point });
      else cells.set(cell, [{ stretch: index, point }]);
    }
  });
  const running = new Map<number, number[]>();
  for (const [index, { streets }] of stretches.entries())
    for (const street of streets) running.set(street, [...(running.get(street) ?? []), index]);
  for (const [index, { otherSides }] of stretches.entries())
    for (const street of otherSides)
      for (const other of running.get(street) ?? []) {
        if (other === index || backwards[index] === other) continue;
        conflicts[index]!.add(other);
        conflicts[other]!.add(index);
      }
  return conflicts.map((each) => [...each]);
}

/**
 * Loops that never meet themselves (ADR 0099): no crossing passed twice, no street beside another, no bridge over the
 * way out. A start that is on no loop, at the end of a lane, gets the shortest way to one, there and back.
 *
 * Two ways with nothing in common are found from the start to a far crossing; the ring they make then grows, part of
 * it swapped for a way round that brings new street or, while it is short, just length. Best first.
 */
export function simpleLoops(
  stretches: readonly Stretch[],
  { crossings, home, meters: asked }: { crossings: number; home: number; meters: number },
): SimpleLoop[] {
  const waysFrom: number[][] = Array.from({ length: crossings }, () => []);
  const backwards = stretches.map(() => -1);
  const waiting = new Map<string, number[]>();
  stretches.forEach((stretch, index) => {
    waysFrom[stretch.from]!.push(index);
    const [x, y] = stretch.points[stretch.points.length >> 1]!;
    // Two stretches between the same crossings are told apart by their length and where they pass.
    const others = waiting.get(`${stretch.to},${stretch.from}`) ?? [];
    const twin = others.findIndex((other) => {
      const there = stretches[other]!;
      const [otherX, otherY] = there.points[(there.points.length - 1) >> 1]!;
      return Math.abs(there.meters - stretch.meters) < 0.01 && Math.hypot(x - otherX, y - otherY) < 12;
    });
    if (twin >= 0) {
      const [other] = others.splice(twin, 1);
      backwards[index] = other!;
      backwards[other!] = index;
      return;
    }
    const key = `${stretch.from},${stretch.to}`;
    waiting.set(key, [...(waiting.get(key) ?? []), index]);
  });
  const isWhole = backwards.map((other) => other >= 0);
  const place = placesOf(stretches, crossings);
  const conflicts = conflictsOf(
    stretches,
    backwards.map((other, index) => (other < 0 ? index : other)),
    place,
  );
  const at = new Float64Array(crossings * 2);
  for (const { from, points } of stretches) [at[from * 2], at[from * 2 + 1]] = [points[0]![0], points[0]![1]];

  const lengthOf = (path: readonly number[]) => path.reduce((sum, index) => sum + stretches[index]!.meters, 0);
  const worthOf = (path: readonly number[]) => path.reduce((sum, index) => sum + stretches[index]!.worth, 0);

  /** Whether the ring goes round something small and comes out beside where it went in. */
  const hasCurl = (ring: readonly number[]): boolean =>
    ring.some((first, step) => {
      const { from } = stretches[first]!;
      let meters = 0;
      for (let next = step; next < ring.length; next++) {
        const { to, meters: length } = stretches[ring[next]!]!;
        meters += length;
        if (meters > CURL.mostMeters || (step === 0 && next === ring.length - 1)) return false;
        const gap = Math.hypot(at[from * 2]! - at[to * 2]!, at[from * 2 + 1]! - at[to * 2 + 1]!);
        if (meters >= CURL.leastMeters && gap < CURL.gapMeters && meters > gap * CURL.timesStraight) return true;
      }
      return false;
    });

  /** Every place once, in one go, and no two stretches beside each other. */
  const isSimple = (ring: readonly number[]): boolean => {
    if (hasCurl(ring)) return false;
    const visited = new Set<number>();
    const homePlace = place[stretches[ring[0]!]!.from]!;
    let current = homePlace;
    let left = false;
    for (const index of ring) {
      const next = place[stretches[index]!.to]!;
      if (next === current) continue;
      if (visited.has(current)) return false;
      if (left && current === homePlace) return false;
      if (current !== homePlace || left) visited.add(current);
      left = true;
      current = next;
    }
    if (current !== homePlace) return false;
    const startOf = new Map<number, number>();
    let total = 0;
    for (const index of ring) {
      startOf.set(index, total);
      total += stretches[index]!.meters;
    }
    return ring.every((index) =>
      conflicts[index]!.every((other) => {
        const start = startOf.get(other);
        if (start == null) return true;
        const [before, after] = [start, startOf.get(index)!].sort((a, b) => a - b) as [number, number];
        const earlier = start === before ? other : index;
        const later = earlier === index ? other : index;
        const between = after - before - stretches[earlier]!.meters;
        return Math.min(between, total - after - stretches[later]!.meters + before) < ONE_AFTER_THE_OTHER_METERS;
      }),
    );
  };

  /** A way's stretches and all that runs beside them, but near its end, where the next stretch may; its start too. */
  const besideOf = (way: readonly number[], startToo: boolean): ReadonlySet<number> => {
    const total = lengthOf(way);
    let soFar = 0;
    return new Set(
      way.flatMap((index) => {
        const start = soFar;
        soFar += stretches[index]!.meters;
        const isNearAnEnd =
          (startToo && start < ONE_AFTER_THE_OTHER_METERS) || total - soFar < ONE_AFTER_THE_OTHER_METERS;
        return [index, backwards[index]!, ...(isNearAnEnd ? [] : conflicts[index]!)];
      }),
    );
  };

  const distances = (from: number, costOf: (index: number) => number) => {
    const cost = new Float64Array(crossings).fill(Infinity);
    const via = new Int32Array(crossings).fill(-1);
    const done = new Uint8Array(crossings);
    const heap = createHeap();
    cost[from] = 0;
    heap.push(0, from);
    while (heap.size() > 0) {
      const crossing = heap.pop();
      if (done[crossing]) continue;
      done[crossing] = 1;
      for (const index of waysFrom[crossing]!) {
        const { to } = stretches[index]!;
        const next = cost[crossing]! + costOf(index);
        if (!isWhole[index] || next >= cost[to]!) continue;
        cost[to] = next;
        via[to] = index;
        heap.push(next, to);
      }
    }
    const pathTo = (crossing: number) => {
      const path: number[] = [];
      for (let node = crossing; node !== from; node = stretches[via[node]!]!.from) path.push(via[node]!);
      return path.reverse();
    };
    return { cost, pathTo };
  };

  // Shorter where the streets are new: the ring starts out worth something.
  // Never less than nothing, though an avenue is worth both its sides.
  const costOf = (index: number) => {
    const { meters, worth } = stretches[index]!;
    return meters * 1.05 - Math.min(worth, meters) / 2;
  };

  /** The two cheapest ways from `root` to `far` with no crossing in common (Suurballe), as one ring; null without. */
  const ringThrough = (root: number, far: number, first: ReturnType<typeof distances>): number[] | null => {
    if (first.cost[far] === Infinity) return null;
    const out = first.pathTo(far);
    const outInto = new Map(out.map((index) => [stretches[index]!.to, index]));
    const outFrom = new Map(out.map((index) => [stretches[index]!.from, index]));
    const isInside = (crossing: number) => crossing !== root && crossing !== far && outInto.has(crossing);
    // State 2n + 1: on the way out at crossing n, arrived from outside, so only able to go back along it.
    const cost = new Map<number, number>([[root * 2, 0]]);
    const cameBy = new Map<number, { state: number; stretch: number; undoes: boolean }>();
    const done = new Set<number>();
    const heap = createHeap();
    heap.push(0, root * 2);
    const reach = (state: number, next: number, from: number, stretch: number, undoes: boolean) => {
      if (next >= (cost.get(state) ?? Infinity) - 1e-9) return;
      cost.set(state, next);
      cameBy.set(state, { state: from, stretch, undoes });
      heap.push(next, state);
    };
    while (heap.size() > 0) {
      const state = heap.pop();
      if (done.has(state)) continue;
      done.add(state);
      const crossing = state >> 1;
      if (crossing === far) break;
      const soFar = cost.get(state)!;
      const back = outInto.get(crossing);
      if (back != null && crossing !== root) reach(stretches[back]!.from * 2, soFar, state, back, true);
      if (state % 2 === 1) continue;
      for (const index of waysFrom[crossing]!) {
        const { to } = stretches[index]!;
        if (!isWhole[index] || outFrom.get(crossing) === index || outInto.get(crossing) === backwards[index]) continue;
        if (first.cost[to] === Infinity || to === root) continue;
        const reduced = Math.max(0, costOf(index) + first.cost[crossing]! - first.cost[to]!);
        reach(isInside(to) ? to * 2 + 1 : to * 2, soFar + reduced, state, index, false);
      }
    }
    if (!done.has(far * 2)) return null;
    const kept = new Set(out);
    for (let state = far * 2; state !== root * 2;) {
      const step = cameBy.get(state)!;
      if (step.undoes) kept.delete(step.stretch);
      else kept.add(step.stretch);
      state = step.state;
    }
    const nextFrom = new Map<number, number[]>();
    for (const index of kept) {
      const { from } = stretches[index]!;
      nextFrom.set(from, [...(nextFrom.get(from) ?? []), index]);
    }
    const walk = (start: number) => {
      const path = [start];
      while (stretches[path.at(-1)!]!.to !== far) {
        const next = nextFrom.get(stretches[path.at(-1)!]!.to)?.[0];
        if (next == null || path.length > kept.size) return null;
        path.push(next);
      }
      return path;
    };
    const starts = nextFrom.get(root) ?? [];
    if (starts.length !== 2) return null;
    const [there, back] = [walk(starts[0]!), walk(starts[1]!)];
    return there && back && [...there, ...back.reverse().map((index) => backwards[index]!)];
  };

  /** The cheapest way to `far`, then the cheapest back that keeps clear of it; null when there is none. */
  const ringBackFrom = (root: number, far: number, first: ReturnType<typeof distances>): number[] | null => {
    if (first.cost[far] === Infinity) return null;
    const out = first.pathTo(far);
    const passed = new Set(out.map((index) => place[stretches[index]!.to]!));
    const beside = besideOf(out, true);
    const [start, end] = [place[far]!, place[root]!];
    const back = distances(far, (index) => {
      const to = place[stretches[index]!.to]!;
      return beside.has(index) || (passed.has(to) && to !== start && to !== end) ? Infinity : costOf(index);
    });
    return back.cost[root] === Infinity ? null : [...out, ...back.pathTo(root)];
  };

  const seenIn = new Uint32Array(crossings);
  const doneIn = new Uint32Array(crossings);
  const cost = new Float64Array(crossings);
  const pathMeters = new Float64Array(crossings);
  const pathWorth = new Float64Array(crossings);
  const via = new Int32Array(crossings);
  const isFree = new Uint8Array(stretches.length);
  const isBusy = new Uint8Array(crossings);
  let search = 0;

  /** Swaps parts of the ring for ways round, the best first, until it is as long as asked or nothing is worth it. */
  const grow = (start: readonly number[], maxMeters: number, stem: Stem): number[] => {
    let ring = [...start];
    for (let round = 0, filling = false; round < MAX_ROUNDS; round++) {
      isFree.fill(1);
      isBusy.fill(0);
      for (const passed of stem.places) isBusy[passed] = 1;
      for (const beside of stem.conflicts) isFree[beside] = 0;
      for (const index of ring) {
        isBusy[place[stretches[index]!.from]!] = 1;
        for (const taken of [index, backwards[index]!]) isFree[taken] = 0;
        for (const other of conflicts[index]!) isFree[other] = 0;
      }
      const metersTo = [0];
      const worthTo = [0];
      for (const [step, index] of ring.entries()) {
        metersTo.push(metersTo[step]! + stretches[index]!.meters);
        worthTo.push(worthTo[step]! + stretches[index]!.worth);
      }
      const total = metersTo.at(-1)!;
      const perMeter = filling ? FILLING_WORTH : 0;
      const found: { first: number; end: number; path: number[]; addedMeters: number; score: number }[] = [];
      for (let first = 0; first < ring.length; first++) {
        const ahead = (step: number) => stretches[ring[step]!];
        const from = ahead(first)!.from;
        search++;
        const heap = createHeap();
        [cost[from], pathMeters[from], pathWorth[from], via[from], seenIn[from]] = [0, 0, 0, -1, search];
        heap.push(0, from);
        for (let looked = 0; heap.size() > 0 && looked < CROSSINGS_LOOKED_AT;) {
          const crossing = heap.pop();
          if (doneIn[crossing] === search) continue;
          doneIn[crossing] = search;
          looked++;
          // Any other place of the ring is where a way round ends: past it, it would pass there twice.
          if (isBusy[place[crossing]!] && place[crossing] !== place[from]) continue;
          for (const index of waysFrom[crossing]!) {
            const way = stretches[index]!;
            if (!isFree[index] || !isWhole[index] || doneIn[way.to] === search) continue;
            const length = pathMeters[crossing]! + way.meters;
            if (length > asked) continue;
            const next = cost[crossing]! + 1.1 * way.meters - Math.min(way.worth, way.meters);
            if (seenIn[way.to] === search && cost[way.to]! <= next) continue;
            seenIn[way.to] = search;
            cost[way.to] = next;
            pathMeters[way.to] = length;
            pathWorth[way.to] = pathWorth[crossing]! + way.worth;
            via[way.to] = index;
            heap.push(next, way.to);
          }
        }
        for (let end = first + 1; end <= ring.length; end++) {
          const { to } = ahead(end - 1)!;
          if (doneIn[to] !== search || via[to]! < 0 || place[to] === place[from]) continue;
          const addedMeters = pathMeters[to]! - (metersTo[end]! - metersTo[first]!);
          if (total + addedMeters > maxMeters) continue;
          const more = pathWorth[to]! - (worthTo[end]! - worthTo[first]!) + perMeter * addedMeters;
          if (more <= 10 || more < LEAST_WORTH_PER_METER * addedMeters) continue;
          const path: number[] = [];
          for (let node = to; node !== from; node = stretches[via[node]!]!.from) path.push(via[node]!);
          path.reverse();
          const turnsWith = (middle: readonly number[]) =>
            turnsIn([ahead(first - 1), ...middle.map((index) => stretches[index]), ahead(end)]);
          const gain = more - TURN_COST_METERS * (turnsWith(path) - turnsWith(ring.slice(first, end)));
          if (gain <= 10 || gain < LEAST_WORTH_PER_METER * addedMeters) continue;
          found.push({ first, end, path, addedMeters, score: gain / Math.max(addedMeters, SHORTEST_ADDED_METERS) });
        }
      }
      let grown = ring;
      let left = maxMeters - total;
      const swapped: { first: number; end: number; path: number[] }[] = [];
      for (const { first, end, path, addedMeters } of found.sort((a, b) => b.score - a.score)) {
        if (swapped.length === SWAPS_A_ROUND) break;
        if (addedMeters > left || swapped.some((other) => first <= other.end && end >= other.first)) continue;
        const swaps = [...swapped, { first, end, path }].sort((a, b) => b.first - a.first);
        // From the end, so the places of the others still hold.
        const next = swaps.reduce(
          (loop, swap) => [...loop.slice(0, swap.first), ...swap.path, ...loop.slice(swap.end)],
          ring,
        );
        const around = [...ring.slice(Math.max(0, first - 2), first), ...path, ...ring.slice(end, end + 2)];
        if (hasTurnBack(around.map((index) => stretches[index]!)) || !isSimple(next)) continue;
        swapped.push({ first, end, path });
        grown = next;
        left -= addedMeters;
      }
      if (swapped.length > 0) ring = grown;
      else if (!filling && total < asked * 0.95) filling = true;
      else break;
    }
    return ring;
  };

  /** From the end of the way to a ring to the start, keeping clear of that way; null when there is no other. */
  const otherWayBack = (stem: readonly number[], stemMeters: number): number[] | null => {
    if (stemMeters < SHORT_STEM_METERS) return null;
    const root = stretches[stem.at(-1)!]!.to;
    const beside = besideOf(stem, true);
    const passed = new Set(stem.map((index) => place[stretches[index]!.to]!));
    const back = distances(root, (index) => {
      const to = place[stretches[index]!.to]!;
      return beside.has(index) || (passed.has(to) && to !== place[root]) ? Infinity : stretches[index]!.meters;
    });
    const mostMeters = Math.min(stemMeters * LONGEST_WAY_BACK, asked * 0.5);
    return back.cost[home]! <= mostMeters ? back.pathTo(home) : null;
  };

  const fromHome = distances(home, (index) => stretches[index]!.meters);
  /** Where a ring can start: the start itself, else the nearest crossings that are on one. */
  const roots = [...Array(crossings).keys()]
    .filter((crossing) => fromHome.cost[crossing]! <= (asked * LONGEST_STEM_SHARE) / 2)
    .sort((a, b) => fromHome.cost[a]! - fromHome.cost[b]!);

  let best: SimpleLoop[] = [];
  let tried = 0;
  let lastStem = 0;
  const triedPlaces = new Set<number>();
  for (const root of roots) {
    if (tried === ROOTS_TRIED) break;
    if (waysFrom[root]!.filter((index) => isWhole[index]).length < 2) continue;
    const stem = fromHome.pathTo(root);
    const stemMeters = lengthOf(stem);
    if (best.some((loop) => loop.meters >= asked * 0.7)) break;
    // A few metres from the last one tried, the same rings again.
    if (triedPlaces.has(place[root]!) || (best.length > 0 && stemMeters < lastStem + 60)) continue;
    triedPlaces.add(place[root]!);
    lastStem = stemMeters;
    tried++;
    const wanted = asked - 2 * stemMeters;
    const reach = distances(root, costOf);
    const [rootX, rootY] = [at[root * 2]!, at[root * 2 + 1]!];
    const far = new Set<number>();
    for (const share of FAR_SHARES)
      for (let step = 0; step < FAR_BEARINGS; step++) {
        const angle = (2 * Math.PI * step) / FAR_BEARINGS;
        const [x, y] = [rootX + Math.sin(angle) * wanted * share, rootY + Math.cos(angle) * wanted * share];
        let nearest = -1;
        let gap = wanted * share * 0.5;
        for (let crossing = 0; crossing < crossings; crossing++) {
          const away = Math.hypot(at[crossing * 2]! - x, at[crossing * 2 + 1]! - y);
          if (away < gap && reach.cost[crossing]! < Infinity) [nearest, gap] = [crossing, away];
        }
        if (nearest >= 0 && nearest !== root) far.add(nearest);
      }
    // Where new street is, when there is little: no ring found by chance would pass there.
    const isInReach = ({ to }: Stretch) => Math.hypot(at[to * 2]! - rootX, at[to * 2 + 1]! - rootY) < wanted * 0.45;
    [...stretches]
      .filter((stretch) => stretch.worth > 0 && stretch.to !== root && isInReach(stretch))
      .sort((a, b) => b.worth - a.worth)
      .slice(0, NEW_STREETS_AIMED_AT)
      .forEach(({ to }) => far.add(to));
    const loopsBackBy = (back: readonly number[]): SimpleLoop[] => {
      const wanted = asked - stemMeters - lengthOf(back);
      const ways = [...stem, ...back.map((index) => backwards[index]!)];
      const passed: Stem = {
        places: new Set(ways.map((index) => place[stretches[index]!.from]!).filter((each) => each !== place[root])),
        conflicts: new Set([...besideOf(stem, false), ...besideOf([...back].reverse(), false)]),
      };
      const rings = new Map<string, number[]>();
      let looked = 0;
      // Every which way first: the crossings come bearing after bearing.
      const spread = [...far].map((crossing, order) => ({ crossing, order: (order * 7) % far.size }));
      for (const { crossing } of spread.sort((a, b) => a.order - b.order)) {
        if (rings.size === RINGS_FOUND || (rings.size === 0 && looked++ === FAR_TRIED_IN_VAIN)) break;
        const ring = [ringThrough, ringBackFrom]
          .map((find) => find(root, crossing, reach))
          .find((found) => found && lengthOf(found) <= wanted * 1.08 && isSimple(found));
        if (!ring) continue;
        if (ring.some((index) => passed.conflicts.has(index) || passed.places.has(place[stretches[index]!.to]!)))
          continue;
        if (hasTurnBack(ring.map((index) => stretches[index]!))) continue;
        rings.set([...ring].sort((a, b) => a - b).join(), ring);
      }
      const value = (ring: readonly number[]) => worthOf(ring) - 0.7 * Math.max(0, wanted - lengthOf(ring));
      const byValue = [...rings.values()].sort((a, b) => value(b) - value(a));
      // The longest too: what is new may only be on small rings, which cannot always grow to the length asked.
      const longest = [...byValue].sort((a, b) => lengthOf(b) - lengthOf(a)).slice(0, 1);
      const starts = new Set([...byValue.slice(0, RINGS_GROWN), ...longest]);
      const loops = new Map<string, SimpleLoop>();
      for (const start of starts) {
        const ring = grow(start, wanted * 1.05, passed);
        const walk = new Set([...stem, ...ring, ...back.filter((index) => !stem.includes(backwards[index]!))]);
        const meters = lengthOf(ring) + stemMeters + lengthOf(back);
        const key = [...ring].sort((a, b) => a - b).join();
        loops.set(key, { stem, ring, back: [...back], meters, worth: worthOf([...walk]) });
      }
      return [...loops.values()];
    };
    const elsewhere = otherWayBack(stem, stemMeters);
    const loops = elsewhere ? loopsBackBy(elsewhere) : [];
    if (loops.length === 0) loops.push(...loopsBackBy([...stem].reverse().map((index) => backwards[index]!)));
    best = [...best, ...loops];
  }
  const twice = ({ stem, back }: SimpleLoop) => lengthOf(stem.filter((index) => back.includes(backwards[index]!)));
  const value = (loop: SimpleLoop) => loop.worth - 0.7 * Math.max(0, asked - loop.meters) - STEM_COST * twice(loop);
  return best.sort((a, b) => value(b) - value(a));
}
