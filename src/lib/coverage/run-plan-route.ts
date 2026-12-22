import type { Feature, FeatureCollection, LineString, Position } from "geojson";

import { ZONE_CONQUERED_SHARE } from "@/lib/conquest/zones";

import { CROSSING_COST_METERS, growLoop, type Stretch } from "./grow-loop";
import { NumberTable } from "./number-table";
import { packStreets, type PlanSegment, type PlanStreet } from "./plan-street";
import { TWIN_RULES } from "./twin-rules";

export type { PlanSegment } from "./plan-street";

export type PlanManeuverType = "left" | "right" | "slight-left" | "slight-right" | "u-turn" | "arrive";

/** One spoken instruction, placed on a vertex of the route so path and guidance cannot drift apart. */
export type RunPlanManeuver = {
  type: PlanManeuverType;
  /** Street taken after the maneuver; null when OSM has no name for it. */
  name: string | null;
  /** Index into `RunPlanRoute.coordinates`. */
  index: number;
};

export type RunPlanRoute = {
  /** Continuous path the athlete can follow. */
  coordinates: Position[];
  /** Uncovered length along the path — drives the conquest % estimate. */
  uncoveredMeters: number;
  /** Full path length including covered bridges and fill. */
  pathMeters: number;
  start: Position | null;
  /**
   * GPS→network entry only (anchored starts). Mid-route aerial hops stay disabled.
   * Kept for API compatibility with mobile clients that read jump diagnostics.
   */
  jumpCount: number;
  jumpMeters: number;
  /** Every unfinished street reachable from the start is on the route. */
  coversAll: boolean;
  /** Path length at the moment the last unfinished street was added; null when the route stops short. */
  completeAtMeters: number | null;
  /** Turns at real junctions, in route order, ending with the arrival. */
  maneuvers: RunPlanManeuver[];
};

export type RunPlanRouteOptions = {
  /** Target outing length in meters (clamped by the caller). */
  budgetMeters: number;
  /** Snap / junction tolerance when joining segment ends. */
  joinToleranceMeters?: number;
  /** Max length of already-covered bridging between unfinished streets. */
  maxBridgeMeters?: number;
  /**
   * Diversifies the start among central uncovered streets.
   * Same salt → same route; change it on regenerate for a different outing.
   */
  salt?: number;
  /** Anchors the route at this [lng, lat] (the athlete's position) and only grows forward from it. */
  start?: Position;
  /** Keep enough budget to run back, and end where the route starts. */
  loop?: boolean;
  /**
   * Steer a loop outward early and homeward late. Off for the finishing walk: the steer depends on the
   * budget, and the finish estimate must describe the same walk whatever budget is chosen later.
   */
  homewardSteer?: boolean;
};

/**
 * Bridge cap used when a plan must finish the city: wide enough to cross any town. The finish estimate
 * and the finishing plan share it, so a budget at or above the estimate walks the same streets.
 */
export const FINISH_BRIDGE_METERS = 4_500;
/** Longest outing the app offers; a city needing more is not finished in one run. */
export const MAX_FINISH_BUDGET_METERS = 30_000;

/** Endpoint clustering — wide enough to join real OSM junctions without inventing block shortcuts. */
/**
 * Endpoints this close are one junction. Streets are cut where they really meet ({@link cutAtJunctions}), so
 * this only absorbs rounding and the seam between two cities; a wider net merges whole squares into one point.
 */
const DEFAULT_JOIN_TOLERANCE_METERS = 1;
/** Grid used to start in the densest remaining unfinished neighbourhood. */
const DENSITY_CELL_METERS = 280;
/** Longest street walk allowed to reach the first unfinished street from an anchored start. */
const MAX_START_CONNECTOR_METERS = 2_500;
/** Regenerating an anchored plan rotates among this many nearest unfinished streets. */
const ANCHORED_SEED_CHOICES = 4;
/**
 * Max GPS→graph snap when anchoring. Beyond this, the athlete is off-network and the plan
 * refuses the start rather than drawing a long aerial chord to the seed.
 * ~1.5 km covers courtyard drift and standing just across a neighbouring commune border.
 */
export const MAX_ANCHOR_SNAP_METERS = 1_500;

/** Below this, GPS is treated as already on the snap node (no approach jump). */
const ANCHOR_JUMP_MIN_METERS = 5;
/**
 * Longest straight link drawn between the athlete and the street network: the pavement to the nearest
 * junction. Further than that there are blocks in between, and a line through them is not a route.
 */
export const MAX_STRAIGHT_LINK_METERS = 60;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** A floor of what one degree of latitude measures by {@link distanceMeters} (111 194.9 m), kept just under it. */
const METERS_PER_LATITUDE_DEGREE = 111_190;

/** Haversine distance in meters between two [lng, lat] positions. */
export function distanceMeters(from: Position, to: Position): number {
  const [lng1, lat1] = from as [number, number];
  const [lng2, lat2] = to as [number, number];
  const earthRadiusMeters = 6_371_000;
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLng = toRadians(lng2 - lng1);
  const haversine =
    Math.sin(deltaLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(deltaLng / 2) ** 2;
  return 2 * earthRadiusMeters * Math.asin(Math.sqrt(haversine));
}

/**
 * Covered-bridge budget: walk already-run streets only to reach the next unfinished pocket.
 * Generous enough to cross a neighbourhood, still bounded so a 5 km outing doesn't detour 3 km.
 */
export function bridgeBudgetMeters(budgetMeters: number, override?: number): number {
  if (override != null) return override;
  // Wider bridges so 8 / 12 km preferences can leave a local pocket via covered streets.
  return Math.min(4_500, Math.max(480, budgetMeters * 0.4));
}

function midpoint(street: PlanStreet): Position {
  return street.pointAt(Math.floor(street.pointCount / 2));
}

function centroidOf(positions: Position[]): Position {
  const lng = positions.reduce((sum, [x]) => sum + x!, 0) / positions.length;
  const lat = positions.reduce((sum, [, y]) => sum + y!, 0) / positions.length;
  return [lng, lat];
}

function endsOf(street: PlanStreet): { start: Position; end: Position } {
  return { start: street.pointAt(0), end: street.pointAt(street.pointCount - 1) };
}

function isCoverageSegment(street: PlanStreet): boolean {
  return street.countsForCoverage;
}

/**
 * One number for a grid cell: a map keyed by numbers is several times faster than one keyed by "x,y", and a city
 * is hundreds of thousands of points. Exact while both coordinates stay within ±2^25.
 */
const GRID_SPAN = 2 ** 26;
function gridKey(x: number, y: number): number {
  return (x + GRID_SPAN / 2) * GRID_SPAN + (y + GRID_SPAN / 2);
}

/**
 * One number per point, to the sixth decimal: two streets drawn through the same spot get the same one. Counted
 * from the first street's first point so that it fits a number, which holds for streets within 33° of each other.
 */
function pointKeys(streets: readonly PlanStreet[]): (street: PlanStreet, index: number) => number {
  const origin = streets.find((street) => street.pointCount > 0);
  const originX = origin ? Math.round(origin.lngAt(0) * 1e6) : 0;
  const originY = origin ? Math.round(origin.latAt(0) * 1e6) : 0;
  return (street, index) =>
    gridKey(Math.round(street.lngAt(index) * 1e6) - originX, Math.round(street.latAt(index) * 1e6) - originY);
}

type NodeId = number;

type DirectedEdge = {
  /** Place of this edge in its graph: what a search keeps its books by. */
  index: number;
  segmentId: number;
  from: NodeId;
  to: NodeId;
  lengthMeters: number;
  covered: boolean;
  countsForCoverage: boolean;
  coordinates: Position[];
  name: string | null;
  /** The other carriageways of this street ({@link twinSegments}): running one of them runs this one. */
  twins: readonly Twin[];
};
type Twin = { segmentId: number; lengthMeters: number; unfinished: boolean };

/**
 * The streets joined at their junctions, in columns: an object per street and direction, and a list per junction,
 * were most of what a plan held (ADR 0071). An edge is only made an object when someone looks at it, so two looks
 * at one edge are two objects: edges are compared by `index`.
 */
class StreetGraph {
  /** What {@link drawnMeters} worked out, by edge. */
  readonly drawnMeters = new Map<number, number>();
  readonly edgeCount: number;

  constructor(
    /** By junction: where it is. */
    readonly nodeLng: Float64Array,
    readonly nodeLat: Float64Array,
    /** Streets that join two junctions; street `n` is the edges `2n`, as it is drawn, and `2n + 1`, backwards. */
    private readonly streets: readonly PlanStreet[],
    /** By edge: the junction it leads to. The one it comes from is where its other direction leads. */
    readonly toOf: Int32Array,
    /** Edges out of junction `node`: `wayEdge[firstWay[node]]` to `wayEdge[firstWay[node + 1] - 1]`. */
    readonly firstWay: Int32Array,
    readonly wayEdge: Int32Array,
    /** Street id to its place in `startOf` and `endOf`, streets that come back to the same junction included. */
    private readonly places: NumberTable,
    private readonly startOf: Int32Array,
    private readonly endOf: Int32Array,
    private readonly twins: ReadonlyMap<number, readonly PlanStreet[]>,
  ) {
    this.edgeCount = toOf.length;
  }

  get nodeCount(): number {
    return this.nodeLng.length;
  }

  positionOf(node: NodeId): Position {
    return [this.nodeLng[node]!, this.nodeLat[node]!];
  }

  streetOf(edge: number): PlanStreet {
    return this.streets[edge >> 1]!;
  }

  edge(index: number): DirectedEdge {
    return new GraphEdge(this, index);
  }

  waysFrom(node: NodeId): DirectedEdge[] {
    const ways: DirectedEdge[] = [];
    for (let way = this.firstWay[node]!, end = this.firstWay[node + 1]!; way < end; way++)
      ways.push(this.edge(this.wayEdge[way]!));
    return ways;
  }

  /** Every junction a street leaves from, in the order the streets name them. */
  *junctions(): Generator<NodeId> {
    for (let edge = 0; edge < this.edgeCount; edge++) {
      const from = this.toOf[edge ^ 1]!;
      if (this.wayEdge[this.firstWay[from]!] === edge) yield from;
    }
  }

  /** The junctions at both ends of a street, in the order it is drawn. */
  endsOf(segmentId: number): { start: NodeId; end: NodeId } | undefined {
    const place = this.places.get(segmentId);
    return place == null ? undefined : { start: this.startOf[place]!, end: this.endOf[place]! };
  }

  twinsOf(segmentId: number): Twin[] {
    return (this.twins.get(segmentId) ?? []).map((twin) => ({
      segmentId: twin.id,
      lengthMeters: twin.lengthMeters,
      unfinished: !twin.covered && isCoverageSegment(twin),
    }));
  }
}

/** One street in one direction, read from its graph. */
class GraphEdge implements DirectedEdge {
  constructor(
    private readonly graph: StreetGraph,
    readonly index: number,
  ) {}

  get segmentId() {
    return this.graph.streetOf(this.index).id;
  }
  get from() {
    return this.graph.toOf[this.index ^ 1]!;
  }
  get to() {
    return this.graph.toOf[this.index]!;
  }
  get lengthMeters() {
    return this.graph.streetOf(this.index).lengthMeters;
  }
  get covered() {
    return this.graph.streetOf(this.index).covered;
  }
  get countsForCoverage() {
    return this.graph.streetOf(this.index).countsForCoverage;
  }
  get coordinates() {
    const { coordinates } = this.graph.streetOf(this.index);
    return this.index % 2 === 0 ? coordinates : coordinates.reverse();
  }
  get name() {
    return this.graph.streetOf(this.index).name;
  }
  get twins() {
    return this.graph.twinsOf(this.segmentId);
  }
}

/**
 * Cluster endpoints within join tolerance into shared nodes, then build a bidirectional graph.
 */
function buildStreetGraph(streets: readonly PlanStreet[], joinToleranceMeters: number): StreetGraph {
  // Never changed once built, and every walk of one request is over the same streets.
  let graphs = streetGraphs.get(streets);
  if (!graphs) streetGraphs.set(streets, (graphs = new Map()));
  let graph = graphs.get(joinToleranceMeters);
  if (!graph) graphs.set(joinToleranceMeters, (graph = joinStreets(streets, joinToleranceMeters)));
  return graph;
}
const streetGraphs = new WeakMap<readonly PlanStreet[], Map<number, StreetGraph>>();

/** The junction at each end of each street (`2n` and `2n + 1` for street `n`), and where the junctions are. */
function joinEnds(streets: readonly PlanStreet[], joinToleranceMeters: number) {
  const count = streets.length * 2;
  const lng = new Float64Array(count);
  const lat = new Float64Array(count);
  streets.forEach((street, place) => {
    const last = street.pointCount - 1;
    lng[2 * place] = street.lngAt(0);
    lat[2 * place] = street.latAt(0);
    lng[2 * place + 1] = street.lngAt(last);
    lat[2 * place + 1] = street.latAt(last);
  });

  const parent = Int32Array.from({ length: count }, (_, index) => index);
  function find(index: number): number {
    let current = index;
    while (parent[current] !== current) current = parent[current]!;
    let walk = index;
    while (parent[walk] !== walk) {
      const next = parent[walk]!;
      parent[walk] = current;
      walk = next;
    }
    return current;
  }
  function union(a: number, b: number) {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  }

  const cellDeg = joinToleranceMeters / 111_320;
  // Ends of one cell are chained: the cell knows the last one, each end the one before it.
  // Two cells given the same key only means more endpoints compared: the distance decides.
  const lastInCell = new NumberTable(count / 2);
  const before = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const key = gridKey(Math.floor(lng[i]! / cellDeg), Math.floor(lat[i]! / cellDeg));
    before[i] = lastInCell.get(key) ?? -1;
    lastInCell.set(key, i);
  }
  for (let i = 0; i < count; i++) {
    const cx = Math.floor(lng[i]! / cellDeg);
    const cy = Math.floor(lat[i]! / cellDeg);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        // Later ends come first in the chain, and an earlier one has already been compared with this one.
        for (let j = lastInCell.get(gridKey(cx + dx, cy + dy)) ?? -1; j > i; j = before[j]!) {
          // Streets that meet are nearly always drawn to the very same point: no distance to work out.
          const same = lng[i] === lng[j] && lat[i] === lat[j];
          if (same || distanceMeters([lng[i]!, lat[i]!], [lng[j]!, lat[j]!]) <= joinToleranceMeters) union(i, j);
        }
      }
    }
  }

  // A junction stands at the average of the ends it joins.
  const nodeOf = new Int32Array(count);
  const nodeOfRoot = new Int32Array(count).fill(-1);
  const ends = new Int32Array(count);
  let nodes = 0;
  const nodeLng = new Float64Array(count);
  const nodeLat = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const root = find(i);
    if (nodeOfRoot[root] === -1) nodeOfRoot[root] = nodes++;
    const node = nodeOfRoot[root]!;
    nodeOf[i] = node;
    nodeLng[node]! += lng[i]!;
    nodeLat[node]! += lat[i]!;
    ends[node]! += 1;
  }
  return {
    nodeOf,
    nodeLng: nodeLng.slice(0, nodes).map((sum, node) => sum / ends[node]!),
    nodeLat: nodeLat.slice(0, nodes).map((sum, node) => sum / ends[node]!),
  };
}

function joinStreets(segments: readonly PlanStreet[], joinToleranceMeters: number): StreetGraph {
  const drawn = segments.filter((segment) => segment.pointCount >= 2);
  const { nodeOf, nodeLng, nodeLat } = joinEnds(drawn, joinToleranceMeters);
  const startOf = nodeOf.filter((_, end) => end % 2 === 0);
  const endOf = nodeOf.filter((_, end) => end % 2 === 1);
  const places = new NumberTable(drawn.length);
  drawn.forEach((street, place) => places.set(street.id, place));

  const isEdge = (_: unknown, place: number) => startOf[place] !== endOf[place];
  const streets = drawn.filter(isEdge);
  const toOf = new Int32Array(streets.length * 2);
  let edge = 0;
  for (let place = 0; place < drawn.length; place++) {
    if (!isEdge(null, place)) continue;
    toOf[edge++] = endOf[place]!;
    toOf[edge++] = startOf[place]!;
  }

  // Counted, then laid out: each junction's edges side by side, in the order of the edges.
  const firstWay = new Int32Array(nodeLng.length + 1);
  for (const to of toOf) firstWay[to + 1]! += 1;
  for (let node = 0; node < nodeLng.length; node++) firstWay[node + 1]! += firstWay[node]!;
  const nextWay = firstWay.slice();
  const wayEdge = new Int32Array(toOf.length);
  for (let index = 0; index < toOf.length; index++) wayEdge[nextWay[toOf[index ^ 1]!]!++] = index;

  const twins = twinSegments(segments);
  return new StreetGraph(nodeLng, nodeLat, streets, toOf, firstWay, wayEdge, places, startOf, endOf, twins);
}

/**
 * For each segment, the segments of the same street running alongside it. OSM draws each carriageway of a
 * boulevard as its own line; to a runner they are one street, and running one of them has run it.
 */
function twinSegments(segments: readonly PlanStreet[]): ReadonlyMap<number, readonly PlanStreet[]> {
  const known = knownTwins.get(segments);
  if (known) return known;
  const cellDeg = 60 / 111_320;
  const keyOf = pointKeys(segments);
  // Only streets of the city itself: a neighbour's copy of a boundary street credits nothing here.
  const lines = segments.filter(
    (segment) => isCoverageSegment(segment) && segment.name != null && segment.pointCount >= 2,
  );
  const middleOf = (line: PlanStreet) => {
    const last = line.pointCount - 1;
    // The second of the two ends: where `midpoint` of a line reduced to its ends falls.
    return line.pointAt(last);
  };
  const bearing = new Float64Array(lines.length);
  const half = new Float64Array(lines.length);
  const nameOf = new Int32Array(lines.length);
  const names = new Map<string, number>();
  // Twins bear the same name: only pieces of one street are ever compared. Pieces of a cell are chained.
  const cellKey = (name: number, x: number, y: number) => gridKey(x, y) + name * 0x9e3779b1;
  const firstInCell = new NumberTable(lines.length);
  const after = new Int32Array(lines.length).fill(-1);
  const cellOf = (line: PlanStreet) => {
    const [lng, lat] = middleOf(line);
    return [Math.floor(lng! / cellDeg), Math.floor(lat! / cellDeg)] as const;
  };
  // Backwards, so that each chain reads in the order of the streets.
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]!;
    const { start, end } = endsOf(line);
    bearing[index] = bearingDegrees(start, end);
    half[index] = distanceMeters(start, end) / 2;
    let name = names.get(line.name!);
    if (name == null) names.set(line.name!, (name = names.size));
    nameOf[index] = name;
    const [x, y] = cellOf(line);
    const key = cellKey(name, x, y);
    after[index] = firstInCell.get(key) ?? -1;
    firstInCell.set(key, index);
  }
  const twins = new Map<number, PlanStreet[]>();
  lines.forEach((line, index) => {
    const last = line.pointCount - 1;
    const tip = keyOf(line, 0);
    const otherTip = keyOf(line, last);
    const middle = middleOf(line);
    const [cx, cy] = cellOf(line);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (
          let place = firstInCell.get(cellKey(nameOf[index]!, cx + dx, cy + dy)) ?? -1;
          place >= 0;
          place = after[place]!
        ) {
          const other = lines[place]!;
          if (other.id === line.id || nameOf[place] !== nameOf[index]) continue;
          // Carriageways run apart: two pieces meeting end to end are one street going round a bend.
          const from = keyOf(other, 0);
          const to = keyOf(other, other.pointCount - 1);
          if (from === tip || from === otherTip || to === tip || to === otherTip) continue;
          const angle = Math.abs(((bearing[place]! - bearing[index]! + 270) % 180) - 90);
          if (angle > TWIN_RULES.maxAngleDegrees) continue;
          const otherMiddle = middleOf(other);
          const apart = distanceMeters(middle, otherMiddle);
          const offset = toRadians(bearingDegrees(middle, otherMiddle) - bearing[index]!);
          if (Math.abs(apart * Math.sin(offset)) > TWIN_RULES.maxApartMeters) continue;
          // Alongside, not ahead: the next piece of the same street is no twin.
          if (Math.abs(apart * Math.cos(offset)) > Math.max(half[index]!, half[place]!)) continue;
          // A new list each time: one grown by `push` keeps room for sixteen more.
          twins.set(line.id, [...(twins.get(line.id) ?? []), other]);
        }
      }
    }
  });
  return twins;
}

/**
 * Cuts every street at the points it shares with another one. Imported streets are cut every 50 m, not at
 * crossings: a street met halfway along a piece has no endpoint there, and without this cut no junction.
 * The pieces of a street get ids of their own, past the highest one.
 */
function cutAtJunctions(segments: readonly PlanStreet[]): PlanStreet[] {
  const keyOf = pointKeys(segments);
  const streetsAt = new NumberTable(segments.length);
  for (const street of segments) {
    for (let index = 0; index < street.pointCount; index++) {
      const key = keyOf(street, index);
      // A street counts once at a point it passes twice.
      let before = 0;
      while (before < index && keyOf(street, before) !== key) before++;
      if (before === index) streetsAt.set(key, (streetsAt.get(key) ?? 0) + 1);
    }
  }
  let nextId = segments.reduce((highest, segment) => Math.max(highest, segment.id), 0) + 1;
  return segments.flatMap((street) => {
    const cuts: number[] = [];
    for (let index = 1; index < street.pointCount - 1; index++) {
      if (streetsAt.get(keyOf(street, index))! > 1) cuts.push(index);
    }
    if (cuts.length === 0) return [street];
    const drawn = (from: number, to: number) => {
      let meters = 0;
      for (let index = from; index < to; index++)
        meters += distanceMeters(street.pointAt(index), street.pointAt(index + 1));
      return meters;
    };
    const last = street.pointCount - 1;
    const whole = drawn(0, last) || 1;
    return [0, ...cuts].map((from, piece) => {
      const to = cuts[piece] ?? last;
      return street.piece(nextId++, from, to, (street.lengthMeters * drawn(from, to)) / whole);
    });
  });
}

/**
 * The streets as the planner needs them: one of each, twins credited, cut where they meet, then one of each and
 * twins credited again. A boundary street and the neighbour's copy of it are only drawn on the same points once
 * both are cut, and a carriageway may only run alongside its twin once cut to the same length.
 * One request asks for the same streets several times over, and a city is thousands of them: prepared once,
 * and prepared streets are handed back as they are.
 */
const preparedStreets = new WeakMap<readonly PlanStreet[], readonly PlanStreet[]>();
function streetsAsRun(segments: readonly PlanSegment[]): readonly PlanStreet[] {
  const streets = packStreets(segments);
  let prepared = preparedStreets.get(streets);
  if (!prepared) {
    prepared = withTwinsCredited(withoutCopies(cutAtJunctions(withTwinsCredited(withoutCopies(streets)))));
    preparedStreets.set(streets, prepared);
    preparedStreets.set(prepared, prepared);
  }
  return prepared;
}

/**
 * A street on the boundary is stored once per city, drawn on the same points. Left in, the copy is another
 * street to the search, and turning back onto it is not turning back. The city's own piece is the one kept.
 */
function withoutCopies(streets: readonly PlanStreet[]): PlanStreet[] {
  const keyOf = pointKeys(streets);
  /** The key of a street's nth point, read from whichever end has the lower key: a copy may be drawn backwards. */
  const drawnKey = (street: PlanStreet, index: number) => {
    const last = street.pointCount - 1;
    return keyOf(street, keyOf(street, 0) < keyOf(street, last) ? index : last - index);
  };
  const isCopy = (one: PlanStreet, other: PlanStreet) => {
    if (one.pointCount !== other.pointCount) return false;
    for (let index = 0; index < one.pointCount; index++)
      if (drawnKey(one, index) !== drawnKey(other, index)) return false;
    return true;
  };
  const kept: PlanStreet[] = [];
  // Streets that may be copies share a fingerprint, and are chained from the last one kept.
  const lastWith = new NumberTable(streets.length);
  const before: number[] = [];
  for (const street of streets) {
    let fingerprint = street.pointCount;
    for (let index = 0; index < street.pointCount; index++)
      fingerprint = (fingerprint * 31 + drawnKey(street, index)) % 0x1fffffffffff;
    let place = lastWith.get(fingerprint) ?? -1;
    while (place >= 0 && !isCopy(kept[place]!, street)) place = before[place]!;
    if (place >= 0) {
      if (isCoverageSegment(street) && !isCoverageSegment(kept[place]!)) kept[place] = street;
      continue;
    }
    before.push(lastWith.get(fingerprint) ?? -1);
    lastWith.set(fingerprint, kept.length);
    kept.push(street);
  }
  return kept;
}

/** The streets as the runner sees them: a carriageway whose twin is run needs no run of its own. */
function withTwinsCredited(segments: readonly PlanStreet[]): PlanStreet[] {
  const twins = twinSegments(segments);
  const credited = segments.map((segment) =>
    !segment.covered && twins.get(segment.id)?.some((twin) => twin.covered) ? segment.asCovered() : segment,
  );
  // Crediting moves no street: the twins found are those of the streets handed back, as they now are.
  const placeOf = new NumberTable(credited.length);
  credited.forEach((segment, place) => placeOf.set(segment.id, place));
  const creditedTwins = new Map<number, PlanStreet[]>();
  for (const [id, alongside] of twins)
    creditedTwins.set(
      id,
      alongside.map((twin) => credited[placeOf.get(twin.id)!]!),
    );
  knownTwins.set(credited, creditedTwins);
  return credited;
}
/** Twins already worked out for these very streets: finding them is the dearest part of preparing a city. */
const knownTwins = new WeakMap<readonly PlanStreet[], ReadonlyMap<number, readonly PlanStreet[]>>();

function isConquestEdge(edge: DirectedEdge): boolean {
  return !edge.covered && edge.countsForCoverage;
}

/**
 * Shortest path (by meters) from `from` to any unused uncovered edge tip, walking only unused
 * covered edges / connectors — used to bridge between unfinished pockets without breaking continuity.
 */
function findBridgeToUncovered(
  graph: StreetGraph,
  from: NodeId,
  usedSegments: ReadonlySet<number>,
  maxBridgeMeters: number,
): DirectedEdge[] | null {
  // Ranked by `cost`, capped by real `meters`: a street already run this outing costs triple, so the
  // bridge goes around the block when it can and only runs back along a dead end when it must.
  type State = { node: NodeId; path: DirectedEdge[]; meters: number; cost: number };
  const queue: State[] = [{ node: from, path: [], meters: 0, cost: 0 }];
  const best = new Map<NodeId, number>([[from, 0]]);

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;
    if (current.cost > (best.get(current.node) ?? Infinity)) continue;

    for (const edge of graph.waysFrom(current.node)) {
      const nextMeters = current.meters + edge.lengthMeters;
      if (nextMeters > maxBridgeMeters) continue;

      if (isConquestEdge(edge) && !usedSegments.has(edge.segmentId)) {
        return current.path;
      }

      const nextCost = current.cost + edge.lengthMeters * (usedSegments.has(edge.segmentId) ? 3 : 1);
      const known = best.get(edge.to);
      if (known != null && known <= nextCost) continue;
      best.set(edge.to, nextCost);
      queue.push({ node: edge.to, path: [...current.path, edge], meters: nextMeters, cost: nextCost });
    }
  }
  return null;
}

function unusedUncoveredLengthAt(graph: StreetGraph, node: NodeId, usedSegments: ReadonlySet<number>): number {
  let meters = 0;
  const seen = new Set<number>();
  for (const edge of graph.waysFrom(node)) {
    if (!isConquestEdge(edge) || usedSegments.has(edge.segmentId) || seen.has(edge.segmentId)) continue;
    seen.add(edge.segmentId);
    meters += edge.lengthMeters;
  }
  return meters;
}

/**
 * Prefer the unfinished street that unlocks the most remaining unexplored length at the far end.
 * `fits` rejects streets the budget cannot afford; `steer` adds a per-edge bonus (loop shaping).
 */
function pickUncoveredEdge(
  edges: DirectedEdge[],
  usedSegments: ReadonlySet<number>,
  graph: StreetGraph,
  fits: (edge: DirectedEdge) => boolean = () => true,
  steer: (edge: DirectedEdge) => number = () => 0,
): DirectedEdge | null {
  let best: DirectedEdge | null = null;
  let bestScore = -Infinity;
  for (const edge of edges) {
    if (usedSegments.has(edge.segmentId) || !isConquestEdge(edge) || !fits(edge)) continue;
    const usedNext = new Set(usedSegments);
    usedNext.add(edge.segmentId);
    const score = edge.lengthMeters + unusedUncoveredLengthAt(graph, edge.to, usedNext) * 0.7 + steer(edge);
    if (score > bestScore) {
      best = edge;
      bestScore = score;
    }
  }
  return best;
}

/** By junction: the cheapest walk there from `from`, Infinity where none leads, and the edge it arrives by, or -1. */
type WalkCosts = { cost: Float64Array; via: Int32Array };

/** Cheapest walk from `from` to every node (binary heap: a whole city is one pass). */
function walkCosts(graph: StreetGraph, from: NodeId, costOf: (edge: DirectedEdge) => number): WalkCosts {
  const cost = new Float64Array(graph.nodeCount).fill(Infinity);
  const via = new Int32Array(graph.nodeCount).fill(-1);
  cost[from] = 0;
  const heap: [number, NodeId][] = [[0, from]];
  while (heap.length > 0) {
    const [current, node] = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      for (let i = 0; ;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let small = i;
        if (left < heap.length && heap[left]![0] < heap[small]![0]) small = left;
        if (right < heap.length && heap[right]![0] < heap[small]![0]) small = right;
        if (small === i) break;
        [heap[i], heap[small]] = [heap[small]!, heap[i]!];
        i = small;
      }
    }
    if (current > cost[node]!) continue;
    for (const edge of graph.waysFrom(node)) {
      const next = current + costOf(edge);
      if (next >= cost[edge.to]!) continue;
      cost[edge.to] = next;
      via[edge.to] = edge.index;
      heap.push([next, edge.to]);
      for (let i = heap.length - 1; i > 0;) {
        const parent = (i - 1) >> 1;
        if (heap[parent]![0] <= heap[i]![0]) break;
        [heap[i], heap[parent]] = [heap[parent]!, heap[i]!];
        i = parent;
      }
    }
  }
  return { cost, via };
}

/** An out-and-back shorter than this is a normal cul-de-sac visit and stays in the route. */
const MIN_DETOUR_CORRIDOR_METERS = 150;

/**
 * Unfinished streets of detours that are not worth their way back: stretches where the route runs a
 * corridor out, turns around somewhere, and runs the same corridor home, for less than twice the
 * corridor in new street. Long dead ends and pockets behind a single street end up here.
 */
function wastefulDetourSegments(walked: readonly DirectedEdge[]): Set<number> {
  const wasteful = new Set<number>();
  const lastIndex = new Map<number, number>();
  for (let j = 0; j < walked.length; j++) {
    const i = lastIndex.get(walked[j]!.segmentId);
    lastIndex.set(walked[j]!.segmentId, j);
    // Only the first street of a retrace: the next ones belong to the same corridor.
    if (i == null || (j > 0 && i + 1 < j && walked[j - 1]!.segmentId === walked[i + 1]!.segmentId)) continue;
    let reach = 0;
    let corridorMeters = 0;
    while (
      i - reach >= 0 &&
      j + reach < walked.length &&
      walked[i - reach]!.segmentId === walked[j + reach]!.segmentId
    ) {
      corridorMeters += walked[j + reach]!.lengthMeters;
      reach += 1;
    }
    if (corridorMeters < MIN_DETOUR_CORRIDOR_METERS) continue;
    const gained = new Map<number, number>();
    for (const edge of walked.slice(i - reach + 1, j))
      if (isConquestEdge(edge)) gained.set(edge.segmentId, edge.lengthMeters);
    let gainedMeters = 0;
    for (const meters of gained.values()) gainedMeters += meters;
    if (gainedMeters < corridorMeters * 2) for (const segmentId of gained.keys()) wasteful.add(segmentId);
  }
  return wasteful;
}

function bearingDegrees(from: Position, to: Position): number {
  const lat1 = toRadians(from[1]!);
  const lat2 = toRadians(to[1]!);
  const deltaLng = toRadians(to[0]! - from[0]!);
  const y = Math.sin(deltaLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

/** Heading read over this many metres either side of a junction, so a kinked last vertex doesn't fake a turn. */
const TURN_SIGHT_METERS = 15;

/** First vertex at least `TURN_SIGHT_METERS` from `index` walking `step` (-1 back, +1 ahead). */
function sightVertex(coordinates: Position[], index: number, step: 1 | -1): Position {
  let walked = 0;
  let cursor = index;
  while (coordinates[cursor + step] && walked < TURN_SIGHT_METERS) {
    walked += distanceMeters(coordinates[cursor]!, coordinates[cursor + step]!);
    cursor += step;
  }
  return coordinates[cursor]!;
}

/**
 * Turn type from the change of heading at a vertex; null when the runner just keeps going.
 * Exported for the thresholds' tests.
 */
export function turnType(deltaDegrees: number): PlanManeuverType | null {
  const delta = ((((deltaDegrees + 180) % 360) + 360) % 360) - 180;
  const size = Math.abs(delta);
  if (size < 30) return null;
  if (size > 155) return "u-turn";
  const side = delta > 0 ? "right" : "left";
  return size < 55 ? `slight-${side}` : side;
}

function pickFromWindow<T>(ranked: T[], windowSize: number, salt: number): T {
  const window = Math.min(windowSize, ranked.length);
  const index = ((salt % window) + window) % window;
  return ranked[index]!;
}

function densityCellDegrees(): number {
  return DENSITY_CELL_METERS / 111_320;
}

function indexUncoveredDensity(uncovered: readonly PlanStreet[]): Map<string, number> {
  const cellDeg = densityCellDegrees();
  const metersByCell = new Map<string, number>();
  for (const segment of uncovered) {
    const mid = midpoint(segment);
    const key = `${Math.floor(mid[0]! / cellDeg)},${Math.floor(mid[1]! / cellDeg)}`;
    metersByCell.set(key, (metersByCell.get(key) ?? 0) + segment.lengthMeters);
  }
  return metersByCell;
}

function neighborhoodUncoveredMeters(point: Position, metersByCell: Map<string, number>): number {
  const cellDeg = densityCellDegrees();
  const cx = Math.floor(point[0]! / cellDeg);
  const cy = Math.floor(point[1]! / cellDeg);
  let meters = 0;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      meters += metersByCell.get(`${cx + dx},${cy + dy}`) ?? 0;
    }
  }
  return meters;
}

/**
 * Map each unfinished segment id → total uncovered metres in its on-network pocket.
 * One flood-fill pass so seed ranking stays cheap on large cities.
 */
function indexUncoveredComponentMeters(graph: StreetGraph, uncovered: readonly PlanStreet[]): Map<number, number> {
  const metersBySegment = new Map<number, number>();
  // Nodes are shared across floods: a node already flooded belongs to a pocket whose segments are
  // all ranked, so re-flooding it (from a segment missing from the graph) only repeated work —
  // on Paris that re-walked the largest pocket ~1,300 times.
  const seenNode = new Set<NodeId>();
  for (const { id: startId } of uncovered) {
    if (metersBySegment.has(startId)) continue;
    const nodes = graph.endsOf(startId);
    if (!nodes) {
      metersBySegment.set(startId, 0);
      continue;
    }
    const seenSeg = new Set<number>();
    const queue: NodeId[] = [nodes.start, nodes.end].filter((node) => !seenNode.has(node));
    for (const node of queue) seenNode.add(node);
    let meters = 0;
    while (queue.length > 0) {
      const node = queue.pop()!;
      for (const edge of graph.waysFrom(node)) {
        if (!isConquestEdge(edge) || seenSeg.has(edge.segmentId)) continue;
        seenSeg.add(edge.segmentId);
        meters += edge.lengthMeters;
        if (!seenNode.has(edge.to)) {
          seenNode.add(edge.to);
          queue.push(edge.to);
        }
      }
    }
    for (const segmentId of seenSeg) metersBySegment.set(segmentId, meters);
    if (!seenSeg.has(startId)) metersBySegment.set(startId, 0);
  }
  return metersBySegment;
}

function pickSeed(
  uncovered: PlanStreet[],
  metersByCell: Map<string, number>,
  salt: number,
  graph: StreetGraph,
): PlanStreet {
  const componentMeters = indexUncoveredComponentMeters(graph, uncovered);
  // Rank keys computed once per segment — the comparator used to recompute density per comparison.
  const ranked = uncovered
    .map((segment) => ({
      segment,
      component: componentMeters.get(segment.id) ?? 0,
      density: neighborhoodUncoveredMeters(midpoint(segment), metersByCell),
    }))
    .sort((a, b) => {
      // Prefer the largest unfinished pocket so 12 km plans do not start in a 1 km cul-de-sac.
      if (a.component !== b.component) return b.component - a.component;
      if (a.density !== b.density) return b.density - a.density;
      return a.segment.id - b.segment.id;
    })
    .map((entry) => entry.segment);
  return pickFromWindow(ranked, 8, salt);
}

/**
 * Score an unfinished street for an anchored start: enter at the end nearer the athlete,
 * and prefer the piece whose far end unlocks the most remaining uncovered length.
 */
function anchoredSeedScore(segment: PlanStreet, start: Position, graph: StreetGraph): number {
  const ends = endsOf(segment);
  const distStart = distanceMeters(start, ends.start);
  const distEnd = distanceMeters(start, ends.end);
  const nearDist = Math.min(distStart, distEnd);
  const nodes = graph.endsOf(segment.id);
  if (!nodes) return -nearDist;
  const enterAtStart = distStart <= distEnd;
  const farNode = enterAtStart ? nodes.end : nodes.start;
  const used = new Set<number>([segment.id]);
  return unusedUncoveredLengthAt(graph, farNode, used) * 10 + segment.lengthMeters - nearDist;
}

function pickAnchoredSeed(
  uncovered: PlanStreet[],
  start: Position,
  salt: number,
  graph: StreetGraph,
  /** Metres from the athlete's street to every node: one pass instead of two searches per street. A walk to either
   * end never needs the street itself: crossing it would reach its other end first. */
  fromAthlete: Float64Array,
): PlanStreet | null {
  const reachable = uncovered.filter((segment) => {
    const nodes = graph.endsOf(segment.id);
    if (!nodes) return false;
    const nearest = Math.min(fromAthlete[nodes.start]!, fromAthlete[nodes.end]!);
    return nearest <= MAX_START_CONNECTOR_METERS;
  });
  if (reachable.length === 0) return null;
  const componentMeters = indexUncoveredComponentMeters(graph, reachable);
  const ranked = [...reachable].sort((a, b) => {
    const componentDelta = (componentMeters.get(b.id) ?? 0) - (componentMeters.get(a.id) ?? 0);
    if (componentDelta !== 0) return componentDelta;
    const scoreDelta = anchoredSeedScore(b, start, graph) - anchoredSeedScore(a, start, graph);
    if (scoreDelta !== 0) return scoreDelta;
    return a.id - b.id;
  });
  return pickFromWindow(ranked, ANCHORED_SEED_CHOICES, salt);
}

function nearestNode(
  graph: StreetGraph,
  point: Position,
  maxDistanceMeters = Infinity,
): { node: NodeId; distanceMeters: number } | null {
  let best: NodeId | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < graph.nodeCount; i++) {
    const dist = distanceMeters(point, graph.positionOf(i));
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  if (best == null || bestDist > maxDistanceMeters) return null;
  return { node: best, distanceMeters: bestDist };
}

/** Shortest street walk (by meters) between two nodes over unused edges, or null beyond `maxMeters`. */
function shortestPath(
  graph: StreetGraph,
  from: NodeId,
  to: NodeId,
  usedSegments: ReadonlySet<number>,
  maxMeters: number,
): DirectedEdge[] | null {
  if (from === to) return [];
  type State = { node: NodeId; path: DirectedEdge[]; meters: number };
  const queue: State[] = [{ node: from, path: [], meters: 0 }];
  const best = new Map<NodeId, number>([[from, 0]]);

  while (queue.length > 0) {
    queue.sort((a, b) => a.meters - b.meters);
    const current = queue.shift()!;
    if (current.node === to) return current.path;
    if (current.meters > (best.get(current.node) ?? Infinity)) continue;

    for (const edge of graph.waysFrom(current.node)) {
      if (usedSegments.has(edge.segmentId)) continue;
      const nextMeters = current.meters + edge.lengthMeters;
      if (nextMeters > maxMeters) continue;
      const known = best.get(edge.to);
      if (known != null && known <= nextMeters) continue;
      best.set(edge.to, nextMeters);
      queue.push({ node: edge.to, path: [...current.path, edge], meters: nextMeters });
    }
  }
  return null;
}

/** Turns at real junctions along `walked`, then the arrival. `keptIndex` maps raw vertices to `coordinates`. */
function maneuversAlong(
  graph: StreetGraph,
  walked: readonly DirectedEdge[],
  coordinates: Position[],
  keptIndex: readonly number[],
): RunPlanManeuver[] {
  const maneuvers: RunPlanManeuver[] = [];
  let rawIndex = (walked[0]?.coordinates.length ?? 1) - 1;
  for (let i = 0; i + 1 < walked.length; i++) {
    const current = walked[i]!;
    const next = walked[i + 1]!;
    const index = keptIndex[rawIndex]!;
    rawIndex += next.coordinates.length - 1;
    const turnsBack = next.segmentId === current.segmentId;
    const branches = new Set(graph.waysFrom(current.to).map((edge) => edge.segmentId)).size;
    // Two streets meeting is a bend, not a choice: nothing to say.
    if (!turnsBack && branches < 3) continue;
    const heading =
      bearingDegrees(coordinates[index]!, sightVertex(coordinates, index, 1)) -
      bearingDegrees(sightVertex(coordinates, index, -1), coordinates[index]!);
    const type = turnsBack ? "u-turn" : turnType(heading);
    if (type) maneuvers.push({ type, name: next.name, index });
  }
  maneuvers.push({ type: "arrive", name: null, index: coordinates.length - 1 });
  return maneuvers;
}

/**
 * Counts the way from the end of a loop back to the athlete's exact position; returns the metres added. The line
 * drawn stops on the street: a straight one to a position inside a block would put the finish in a building.
 */
function closeOnAnchor(coordinates: Position[], anchor: Position): number {
  const meters = distanceMeters(coordinates[coordinates.length - 1]!, anchor);
  return meters < ANCHOR_JUMP_MIN_METERS ? 0 : meters;
}

/** Nodes left once dead-end branches are peeled off: every one of them has a way on that is not the way in. */
function throughNodes(graph: StreetGraph): NodeId[] {
  const { toOf, firstWay, wayEdge } = graph;
  const waysLeft = Int32Array.from({ length: graph.nodeCount }, (_, node) => firstWay[node + 1]! - firstWay[node]!);
  const peeled = new Uint8Array(graph.nodeCount);
  const leaves: NodeId[] = [];
  for (let node = 0; node < graph.nodeCount; node++) if (waysLeft[node]! <= 1) leaves.push(node);
  while (leaves.length > 0) {
    const leaf = leaves.pop()!;
    if (peeled[leaf]) continue;
    peeled[leaf] = 1;
    for (let way = firstWay[leaf]!, end = firstWay[leaf + 1]!; way < end; way++) {
      const far = toOf[wayEdge[way]!]!;
      if (peeled[far]) continue;
      waysLeft[far]! -= 1;
      if (waysLeft[far]! <= 1) leaves.push(far);
    }
  }
  return [...graph.junctions()].filter((node) => !peeled[node]);
}

/**
 * What a loop may spend searching, in streets visited: the one cost that grows with the city and with how
 * scattered its unfinished streets are. Counted rather than timed, so the same request always gets the same
 * route. Once spent, planning keeps the best it has. Measured on Paris and three smaller towns (ADR 0080): the
 * tour search loses nothing at a tenth of what it used to be allowed, the round trips lose new streets and length
 * below a million, so they keep it.
 */
type Effort = { left: number };
const COLLECTION_EFFORT = 250_000;
// A leg heads straight for its waypoint ({@link Walking.toward}): this draws more circles than 2.5 million did
// when every leg looked all around itself.
const ROUND_TRIP_EFFORT = 1_000_000;

/** A straight line in flat-earth metres, kept a hair short: never more than the streets between the two points. */
const STRAIGHT_LINE_FLOOR = 0.99;

/** What a metre costs the loop search: new street is cheap, a street already in this loop nearly forbidden. */
const NEW_STREET_COST = 0.45;
const REPEAT_COST = 12;

/**
 * Cheapest walks from `from`, never turning back on the street it arrives by. The search runs on directed
 * streets rather than junctions, which is what makes a U-turn unrepresentable. `turnAtDeadEnds` lifts the ban
 * where a street simply stops: there is no other way out.
 *
 * A search that answers "again" is kept between questions: asking for another destination carries on where
 * the last one stopped, and answers exactly what a fresh search would. `taken` must not change in between.
 * Null when no walk leads there; undefined when none costs less than `costBelow`, without looking further.
 */
function streetSearch(
  graph: StreetGraph,
  { from, arrivedBy, taken, maxMeters, turnAtDeadEnds = false, effort, toward }: Walking,
  answers: "once" | "again",
): (reached: (edge: DirectedEdge) => boolean, costBelow?: number) => DirectedEdge[] | null | undefined {
  // A search asked once is over before the next begins: they all write in the graph's one book.
  const book = answers === "once" ? sharedBook(graph) : newBook(graph);
  const search = (book.search += 1);
  const { cost, meters, via, seenIn } = book;
  const { firstWay, wayEdge, toOf } = graph;
  const { segmentOf, lengthOf, isNew, deadEnds, nodeX, nodeY } = streetColumns(graph);
  // Heading for one junction, the streets that lead towards it are looked at first, and those from which it
  // can no longer be reached within `maxMeters` not at all: the walk found costs the same, for far fewer visits.
  const guided = toward != null;
  const towardX = toward?.x ?? 0;
  const towardY = toward?.y ?? 0;
  const within = toward?.within ?? 0;
  const straightTo = (node: NodeId) =>
    STRAIGHT_LINE_FLOOR * Math.max(0, Math.hypot(nodeX[node]! - towardX, nodeY[node]! - towardY) - within);
  // The heap, as two columns: no street visited allocates anything.
  const heapCost: number[] = [];
  const heapEdge: number[] = [];
  const push = (edgeCost: number, edge: number) => {
    let i = heapCost.length;
    heapCost.push(edgeCost);
    heapEdge.push(edge);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapCost[parent]! <= edgeCost) break;
      heapCost[i] = heapCost[parent]!;
      heapEdge[i] = heapEdge[parent]!;
      i = parent;
    }
    heapCost[i] = edgeCost;
    heapEdge[i] = edge;
  };
  const dropTop = () => {
    const lastCost = heapCost.pop()!;
    const lastEdge = heapEdge.pop()!;
    const size = heapCost.length;
    if (size === 0) return;
    heapCost[0] = lastCost;
    heapEdge[0] = lastEdge;
    // The last entry sinks from the top, each smaller child moving up into the gap it leaves.
    let i = 0;
    for (;;) {
      const left = 2 * i + 1;
      const right = left + 1;
      let small = i;
      let smallCost = lastCost;
      if (left < size && heapCost[left]! < smallCost) {
        small = left;
        smallCost = heapCost[left]!;
      }
      if (right < size && heapCost[right]! < smallCost) {
        small = right;
        smallCost = heapCost[right]!;
      }
      if (small === i) break;
      heapCost[i] = smallCost;
      heapEdge[i] = heapEdge[small]!;
      i = small;
    }
    heapCost[i] = lastCost;
    heapEdge[i] = lastEdge;
  };
  const extend = (soFar: number, node: NodeId, by: number) => {
    const deadEnd = turnAtDeadEnds && deadEnds[node] === 1;
    // No street has NaN for an id: arriving by none rules none out.
    const arrivedOn = by < 0 ? (arrivedBy?.segmentId ?? NaN) : segmentOf[by >> 1]!;
    const metersSoFar = by < 0 ? 0 : meters[by]!;
    const noneTaken = taken.size === 0;
    for (let way = firstWay[node]!, end = firstWay[node + 1]!; way < end; way++) {
      const index = wayEdge[way]!;
      const segmentId = segmentOf[index >> 1]!;
      if (!deadEnd && segmentId === arrivedOn) continue;
      const length = lengthOf[index >> 1]!;
      const walked = metersSoFar + length;
      if (walked > maxMeters) continue;
      const ahead = guided ? straightTo(toOf[index]!) : 0;
      if (walked + ahead > maxMeters) continue;
      const weight = !noneTaken && taken.has(segmentId) ? REPEAT_COST : isNew[index >> 1] ? NEW_STREET_COST : 1;
      const next = soFar + length * weight;
      if (seenIn[index] === search && next >= cost[index]!) continue;
      seenIn[index] = search;
      cost[index] = next;
      meters[index] = walked;
      via[index] = by;
      // No street costs less than a new one: what is left to walk costs at least that much a metre.
      push(next + ahead * NEW_STREET_COST, index);
    }
  };
  const pathTo = (last: number) => {
    const path: DirectedEdge[] = [];
    for (let edge = last; edge >= 0; edge = via[edge]!) path.unshift(graph.edge(edge));
    return path;
  };
  /** Streets whose cheapest walk is known, nearest first: the order a fresh search would meet them in. */
  const settled: number[] = [];
  extend(0, from, -1);
  return (reached, costBelow = Infinity) => {
    for (const edge of settled) {
      if (cost[edge]! >= costBelow) return undefined;
      if (reached(graph.edge(edge))) return pathTo(edge);
    }
    while (heapCost.length > 0) {
      const edgeCost = heapCost[0]!;
      if (edgeCost >= costBelow) return undefined;
      const edge = heapEdge[0]!;
      dropTop();
      if (effort) effort.left -= 1;
      // Left behind by a cheaper walk to the same street found since.
      if (edgeCost > cost[edge]! + (guided ? straightTo(toOf[edge]!) * NEW_STREET_COST : 0)) continue;
      // Only a search asked again goes back over what it has settled.
      if (answers === "again") settled.push(edge);
      extend(guided ? cost[edge]! : edgeCost, toOf[edge]!, edge);
      if (reached(graph.edge(edge))) return pathTo(edge);
    }
    return null;
  };
}

/** Where a search starts and what it may walk. */
type Walking = {
  from: NodeId;
  arrivedBy: DirectedEdge | null;
  taken: ReadonlySet<number>;
  maxMeters: number;
  turnAtDeadEnds?: boolean;
  effort?: Effort;
  /** Where every street the walk is for ends. Only for a search asked once. */
  toward?: Aim;
};

/** A place a walk heads for: every junction it may end at lies within `within` metres of (x, y), in flat-earth metres. */
type Aim = { x: number; y: number; within: number };
function aimAtNode(graph: StreetGraph, node: NodeId): Aim {
  const { nodeX, nodeY } = streetColumns(graph);
  return { x: nodeX[node]!, y: nodeY[node]!, within: 0 };
}
function aimAtNodes(graph: StreetGraph, nodes: ReadonlySet<NodeId>): Aim {
  const { nodeX, nodeY } = streetColumns(graph);
  let x = 0;
  let y = 0;
  for (const node of nodes) {
    x += nodeX[node]! / nodes.size;
    y += nodeY[node]! / nodes.size;
  }
  let within = 0;
  for (const node of nodes) within = Math.max(within, Math.hypot(nodeX[node]! - x, nodeY[node]! - y));
  return { x, y, within };
}

/**
 * What a search reads of the streets, as columns: it visits millions of them, and reading a number from a column is
 * several times faster than reading it from the street. By street, so by {@link DirectedEdge.index} halved.
 */
type StreetColumns = {
  segmentOf: Float64Array;
  lengthOf: Float64Array;
  /** 1 for a street still to run: a metre of it costs a loop less. */
  isNew: Uint8Array;
  /** By junction: 1 where {@link isDeadEnd}. */
  deadEnds: Uint8Array;
  /** By junction: where it is, in flat-earth metres. Exact enough across a city to tell what lies ahead. */
  nodeX: Float64Array;
  nodeY: Float64Array;
};
const streetColumnsOf = new WeakMap<StreetGraph, StreetColumns>();
function streetColumns(graph: StreetGraph): StreetColumns {
  let columns = streetColumnsOf.get(graph);
  if (columns) return columns;
  const metersPerLng = 111_320 * Math.cos(toRadians(graph.nodeLat[0] ?? 0));
  const streetCount = graph.edgeCount / 2;
  columns = {
    segmentOf: new Float64Array(streetCount),
    lengthOf: new Float64Array(streetCount),
    isNew: new Uint8Array(streetCount),
    deadEnds: new Uint8Array(graph.nodeCount),
    nodeX: graph.nodeLng.map((lng) => lng * metersPerLng),
    nodeY: graph.nodeLat.map((lat) => lat * 111_320),
  };
  for (let place = 0; place < streetCount; place++) {
    const edge = graph.edge(2 * place);
    columns.segmentOf[place] = edge.segmentId;
    columns.lengthOf[place] = edge.lengthMeters;
    columns.isNew[place] = isConquestEdge(edge) ? 1 : 0;
  }
  for (let node = 0; node < graph.nodeCount; node++) columns.deadEnds[node] = isDeadEnd(graph, node) ? 1 : 0;
  streetColumnsOf.set(graph, columns);
  return columns;
}

/** What a search knows of each street, by {@link DirectedEdge.index}; `seenIn` tells whose entry it is. */
type SearchBook = { cost: Float64Array; meters: Float64Array; via: Int32Array; seenIn: Uint32Array; search: number };
const sharedBooks = new WeakMap<StreetGraph, SearchBook>();
function newBook({ edgeCount }: StreetGraph): SearchBook {
  return {
    cost: new Float64Array(edgeCount),
    meters: new Float64Array(edgeCount),
    via: new Int32Array(edgeCount),
    seenIn: new Uint32Array(edgeCount),
    search: 0,
  };
}
function sharedBook(graph: StreetGraph): SearchBook {
  let book = sharedBooks.get(graph);
  if (!book) sharedBooks.set(graph, (book = newBook(graph)));
  return book;
}

/** Cheapest walk from `from` to the first street `reached` accepts: one question to a {@link streetSearch}. */
function walkWithoutTurningBack(
  graph: StreetGraph,
  walking: Walking,
  reached: (edge: DirectedEdge) => boolean,
): DirectedEdge[] | null {
  return streetSearch(graph, walking, "once")(reached) ?? null;
}

/**
 * Nearest junction to the athlete that the rest of the city can be reached from. A stray piece of street
 * (a courtyard, a path cut off by the join tolerance) may be nearer, and no loop leaves it.
 */
function nearestConnectedNode(graph: StreetGraph, point: Position): NodeId | undefined {
  const near: { node: NodeId; meters: number }[] = [];
  for (let node = 0; node < graph.nodeCount; node++) {
    const meters = distanceMeters(point, graph.positionOf(node));
    if (meters <= MAX_ANCHOR_SNAP_METERS) near.push({ node, meters });
  }
  near.sort((a, b) => a.meters - b.meters);
  const stranded = new Uint8Array(graph.nodeCount);
  for (const { node } of near) {
    if (stranded[node]) continue;
    const { cost } = walkCosts(graph, node, (edge) => edge.lengthMeters);
    const reachable = cost.reduce((count, meters) => (meters < Infinity ? count + 1 : count), 0);
    if (reachable * 2 >= graph.nodeCount) return node;
    for (let other = 0; other < graph.nodeCount; other++) if (cost[other]! < Infinity) stranded[other] = 1;
  }
  return undefined;
}

/** A junction with one street out: the way in is the only way back. */
function isDeadEnd(graph: StreetGraph, node: NodeId): boolean {
  const ways = graph.waysFrom(node);
  return ways.every((edge) => edge.segmentId === ways[0]!.segmentId);
}

/** Street distance is about this much longer than the straight line between the same points. */
const STREET_DETOUR_FACTOR = 1.35;
/** What one doubling-back costs a loop when candidates are ranked: enough to lose to any clean loop. */
const HAIRPIN_PENALTY_METERS = 600;
/** Going round a roundabout or a block to come back the way you came, within this much: a U-turn too. */
const TURNAROUND_METERS = 250;
/** How close to the junction where the runner came in they must be back for a way round to count. */
const TURNAROUND_GAP_METERS = 15;
/** An unfinished dead end shorter than this is run twice for little: left for the run that finishes the city. */
const SHORT_DEAD_END_METERS = 300;

/** What a drawn loop is worth: new street, minus each street run twice and each time the runner turns back. */
function loopWorth({ newMeters, repeatMeters, hairpins }: WalkedLoop & { hairpins: number }): number {
  return newMeters - 4 * repeatMeters - HAIRPIN_PENALTY_METERS * hairpins;
}

/** Loops kept for "another route": the best ones, each a different shape. */
const ROUND_TRIP_CHOICES = 5;

/** Pockets up to this many streets have every order tried; larger ones cost too many searches. */
const POCKET_LOOKAHEAD_STREETS = 5;

/** Marks a street as run in this loop, with its other carriageways; returns the unfinished metres those add. */
function take(taken: Set<number>, edge: DirectedEdge): number {
  taken.add(edge.segmentId);
  let twinMeters = 0;
  for (const twin of edge.twins) {
    if (twin.unfinished && !taken.has(twin.segmentId)) twinMeters += twin.lengthMeters;
    taken.add(twin.segmentId);
  }
  return twinMeters;
}

type WalkedLoop = { walked: DirectedEdge[]; meters: number; newMeters: number; repeatMeters: number };
type RoundTrip = WalkedLoop & { score: number };

/** Length of the line drawn for a street; kept, as the same streets are walked over and over. */
function drawnMeters(graph: StreetGraph, edge: DirectedEdge): number {
  let meters = graph.drawnMeters.get(edge.index);
  if (meters == null) {
    meters = 0;
    const { coordinates } = edge;
    for (let i = 1; i < coordinates.length; i++) meters += distanceMeters(coordinates[i - 1]!, coordinates[i]!);
    graph.drawnMeters.set(edge.index, meters);
  }
  return meters;
}

/** A walk as the runner will see it: its length on the drawn line, what is new, what is run twice. */
function measureWalk(graph: StreetGraph, walked: DirectedEdge[]): WalkedLoop & { hairpins: number } {
  const seen = new Set<number>();
  // Measured on the line the runner will follow: street lengths miss the gaps where streets are joined.
  let meters = 0;
  let newMeters = 0;
  let repeatMeters = 0;
  let hairpins = 0;
  let tip: Position | undefined;
  let heading: number | undefined;
  const legs: Leg[] = [];
  for (const edge of walked) {
    const points = edge.coordinates;
    if (tip) meters += distanceMeters(tip, points[0]!);
    const startMeters = meters;
    meters += drawnMeters(graph, edge);
    // A waypoint on a small triangle of streets is left by doubling back along its other side:
    // not a U-turn on one street, but it runs like one.
    // Read from where the runner stands, as the maneuvers are: joined streets rarely share an exact vertex.
    if (tip && heading != null && turnType(bearingDegrees(tip, points[1]!) - heading) === "u-turn") hairpins += 1;
    heading = bearingDegrees(points[points.length - 2]!, points[points.length - 1]!);
    tip = points[points.length - 1];
    legs.push({
      from: points[0]!,
      to: tip!,
      headingIn: bearingDegrees(points[0]!, points[1]!),
      headingOut: heading,
      startMeters,
      endMeters: meters,
    });
    if (seen.has(edge.segmentId)) repeatMeters += edge.lengthMeters;
    else if (isConquestEdge(edge)) newMeters += edge.lengthMeters;
    newMeters += take(seen, edge);
  }
  return { walked, meters, newMeters, repeatMeters, hairpins: hairpins + waysRoundAndBack(legs) };
}

/** One street of a walk: where it starts and ends, the heading in and out, and how far into the walk. */
export type Leg = {
  from: Position;
  to: Position;
  headingIn: number;
  headingOut: number;
  startMeters: number;
  endMeters: number;
};

/**
 * Times a walk goes round a roundabout or a small block only to come back out where it went in, heading back
 * the way it came. No single turn is a U-turn, but it runs as one, and the runner sees it as one.
 */
export function waysRoundAndBack(legs: readonly Leg[]): number {
  let count = 0;
  let countedUpTo = -1;
  for (const [index, leg] of legs.entries()) {
    // Back at the junction a street brought them to, leaving it the way they came. At least one street in
    // between: leaving straight back down the same street is a hairpin, counted as such.
    for (let back = index - 2; back > countedUpTo; back--) {
      const arrival = legs[back]!;
      if (leg.startMeters - arrival.endMeters > TURNAROUND_METERS) break;
      if (distanceMeters(arrival.to, leg.from) > TURNAROUND_GAP_METERS) continue;
      if (turnType(leg.headingIn - arrival.headingOut) !== "u-turn") continue;
      count += 1;
      countedUpTo = index;
      break;
    }
  }
  return count;
}

/**
 * Loops drawn before they are filled: for each direction and size, two waypoints are set on a circle around
 * the start and joined start → A → B → start by {@link walkWithoutTurningBack}. Deciding the shape first is
 * what keeps a loop from doubling back; the cost of a metre is what steers it onto unfinished streets.
 */
function roundTrips(graph: StreetGraph, home: NodeId, budgetMeters: number, effortShare = 1): RoundTrip[] {
  const through = throughNodes(graph);
  const origin = graph.positionOf(home);
  const metersPerLng = 111_320 * Math.cos(toRadians(origin[1]!));
  const nearestThrough = (point: Position, reach: number): NodeId | null => {
    let best: NodeId | null = null;
    let bestMeters = reach;
    for (const node of through) {
      // No two points are nearer than their latitudes are apart: most junctions are ruled out without the trigonometry.
      if (Math.abs(graph.nodeLat[node]! - point[1]!) * METERS_PER_LATITUDE_DEGREE >= bestMeters) continue;
      const meters = distanceMeters(point, graph.positionOf(node));
      if (meters < bestMeters) {
        best = node;
        bestMeters = meters;
      }
    }
    return best;
  };

  // Every loop leaves home on untaken streets: one search answers the first leg of all of them.
  const effort: Effort = { left: ROUND_TRIP_EFFORT * effortShare };
  const fromHome = streetSearch(
    graph,
    { from: home, arrivedBy: null, taken: new Set(), maxMeters: budgetMeters, effort },
    "again",
  );
  const drawn = new Set<string>();
  const trips = new Map<string, RoundTrip>();
  // The circles likeliest to give the distance asked are drawn first: they are the ones a search short of
  // effort must not miss.
  for (const scale of [1, 0.9, 1.1, 0.8, 1.2, 0.7, 1.35, 0.6]) {
    for (const spread of [30, 50, 75]) {
      // Triangle start → A → B → start: two sides of `radius` and the chord between the waypoints.
      const straightLine = 2 + 2 * Math.sin(toRadians(spread));
      const radius = (budgetMeters / STREET_DETOUR_FACTOR / straightLine) * scale;
      for (let bearing = 0; bearing < 360 && effort.left > 0; bearing += 30) {
        const waypoint = (offset: number) => {
          const angle = toRadians(bearing + offset);
          const point = [
            origin[0]! + (radius * Math.sin(angle)) / metersPerLng,
            origin[1]! + (radius * Math.cos(angle)) / 111_320,
          ];
          // Past the edge of the city there is no junction near the circle: that direction has no loop.
          return nearestThrough(point, radius * 0.5);
        };
        const first = waypoint(-spread);
        const second = waypoint(spread);
        if (first == null || second == null || first === second || first === home || second === home) continue;
        // Waypoints that snap to the same two junctions as an earlier circle draw the same loop again.
        const waypoints = `${first},${second}`;
        if (drawn.has(waypoints)) continue;
        drawn.add(waypoints);

        const walked: DirectedEdge[] = [];
        const taken = new Set<number>();
        // Only a loop within a tenth of the distance asked is kept: a leg that cannot fit is not searched.
        let roomMeters = budgetMeters * 1.1;
        let complete = true;
        for (const [from, to] of [
          [home, first],
          [first, second],
          [second, home],
        ] as const) {
          const reached = (edge: DirectedEdge) => edge.to === to;
          const arrivedBy = walked[walked.length - 1] ?? null;
          const leg = arrivedBy
            ? walkWithoutTurningBack(
                graph,
                {
                  from,
                  arrivedBy,
                  taken,
                  maxMeters: Math.min(budgetMeters, roomMeters),
                  effort,
                  toward: aimAtNode(graph, to),
                },
                reached,
              )
            : fromHome(reached);
          for (const edge of leg ?? []) {
            walked.push(edge);
            take(taken, edge);
            roomMeters -= drawnMeters(graph, edge);
          }
          if (leg == null || roomMeters < 0) {
            complete = false;
            break;
          }
        }
        if (!complete || walked.length === 0) continue;

        const measured = measureWalk(graph, walked);
        const { meters, newMeters, repeatMeters } = measured;
        // A runner forgives a loop a little short or long far more easily than a street run twice.
        const score = loopWorth(measured) - 1.5 * Math.abs(meters - budgetMeters);
        const shape = walked
          .map((edge) => edge.segmentId)
          .sort((a, b) => a - b)
          .join(",");
        if (score > (trips.get(shape)?.score ?? -Infinity))
          trips.set(shape, { walked, meters, newMeters, repeatMeters, score });
      }
    }
  }
  return [...trips.values()].sort((a, b) => b.score - a.score);
}

/** Unfinished streets that touch each other: one stop of a collection loop. */
type Pocket = { segments: Set<number>; nodes: Set<NodeId>; center: Position; meters: number };

function unfinishedPockets(graph: StreetGraph, isReachable: (node: NodeId) => boolean = () => true): Pocket[] {
  const pockets: Pocket[] = [];
  const pocketed = new Set<number>();
  for (const node of graph.junctions()) {
    if (!isReachable(node)) continue;
    for (const first of graph.waysFrom(node)) {
      if (!isConquestEdge(first) || pocketed.has(first.segmentId)) continue;
      const pocket: Pocket = { segments: new Set(), nodes: new Set(), center: [0, 0], meters: 0 };
      let lng = 0;
      let lat = 0;
      let ends = 0;
      const queue = [first];
      pocketed.add(first.segmentId);
      while (queue.length > 0) {
        const edge = queue.pop()!;
        pocket.segments.add(edge.segmentId);
        pocket.meters += edge.lengthMeters;
        pocket.nodes.add(edge.from).add(edge.to);
        for (const node of [edge.from, edge.to]) {
          lng += graph.nodeLng[node]!;
          lat += graph.nodeLat[node]!;
          ends += 1;
          for (const next of graph.waysFrom(node)) {
            if (!isConquestEdge(next) || pocketed.has(next.segmentId)) continue;
            pocketed.add(next.segmentId);
            queue.push(next);
          }
        }
      }
      pocket.center = [lng / ends, lat / ends];
      pockets.push(pocket);
    }
  }
  return pockets;
}

/**
 * Visiting order for a closed tour from `home`: nearest neighbour, then 2-opt until no swap shortens it.
 * A 2-opt tour never crosses itself as the crow flies, which is what keeps the streets from crossing.
 */
function tourOrder<T extends { center: Position }>(home: Position, stops: readonly T[]): T[] {
  // Stops by number, home last. The chord through the earth is never longer than the arc `distanceMeters`
  // measures and costs no trigonometry: a pair whose chord already loses is skipped, and every comparison that
  // could win is made on the arc, exactly as before.
  const places = [...stops.map((stop) => stop.center), home];
  const homeAt = stops.length;
  const { chord, arc } = placeDistances(places);
  const left = stops.map((_, index) => index);
  const tour: number[] = [];
  let at = homeAt;
  while (left.length > 0) {
    let nearest = 0;
    let best = arc(at, left[0]!);
    for (let i = 1; i < left.length; i++) {
      if (chord(at, left[i]!) - CHORD_SLACK_METERS >= best) continue;
      const meters = arc(at, left[i]!);
      if (meters < best) [nearest, best] = [i, meters];
    }
    at = left.splice(nearest, 1)[0]!;
    tour.push(at);
  }
  const point = (index: number) => (index < 0 || index >= tour.length ? homeAt : tour[index]!);
  // `edge[k]` runs from stop k - 1 (home before the first) to stop k (home after the last).
  const edges = () => Array.from({ length: tour.length + 1 }, (_, k) => arc(point(k - 1), point(k)));
  let edge = edges();
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 0; i < tour.length - 1; i++) {
      for (let j = i + 1; j < tour.length; j++) {
        const before = edge[i]! + edge[j + 1]!;
        const atLeast = chord(point(i - 1), point(j)) + chord(point(i), point(j + 1));
        if (atLeast - CHORD_SLACK_METERS + 1e-6 >= before) continue;
        const after = arc(point(i - 1), point(j)) + arc(point(i), point(j + 1));
        if (after + 1e-6 >= before) continue;
        tour.splice(i, j - i + 1, ...tour.slice(i, j + 1).reverse());
        edge = edges();
        improved = true;
      }
    }
  }
  return tour.map((index) => stops[index]!);
}

/** Far more than the rounding between a chord and its arc, far less than any gap that decides an order. */
/** Loops grown start from the best few drawn at these shares of the length asked. */
const GROWN_FROM_SHARES = [0.35, 0.6];
const GROWN_FROM_EACH = 3;
/** Pieces of the two sides of a boulevard are told apart badly at crossings: this much run twice is none. */
const HARDLY_TWICE_SHARE = 0.03;
const GROWN_FROM_EFFORT = 0.1;
/** Of the small loops drawn for a place, the one that takes much of it and little else is grown. */
const SEED_METER_COST = 0.3;
/** Passing a crossing again is forgiven more easily where the runner asked to run every street. */
const PLACE_CROSSING_COST_METERS = 40;

/** New street elsewhere is worth this much of the same in the place asked for. */
const ELSEWHERE_WORTH = 0.5;

/** The graph as {@link growLoop} reads it: whole stretches from one crossing to the next, home being one. */
function stretchesOf(graph: StreetGraph, home: NodeId, reachMeters: number, worthOf: (street: number) => number) {
  const { toOf, firstWay, wayEdge } = graph;
  const waysAt = (node: NodeId) => firstWay[node + 1]! - firstWay[node]!;
  const origin = graph.positionOf(home);
  const isCrossing = (node: NodeId) => node === home || waysAt(node) > 2;
  const crossings = new Map<NodeId, number>();
  const placeOf = (node: NodeId) => {
    if (!crossings.has(node)) crossings.set(node, crossings.size);
    return crossings.get(node)!;
  };
  const stretches: Stretch[] = [];
  const edgesOf: DirectedEdge[][] = [];
  /** The stretch that starts with an edge. */
  const startingWith = new Map<number, number>();
  for (const node of graph.junctions()) {
    if (!isCrossing(node) || distanceMeters(origin, graph.positionOf(node)) > reachMeters) continue;
    for (const first of graph.waysFrom(node)) {
      const edges = [first];
      let last = first.index;
      while (!isCrossing(toOf[last]!) && waysAt(toOf[last]!) === 2) {
        const [one, other] = [wayEdge[firstWay[toOf[last]!]!]!, wayEdge[firstWay[toOf[last]!]! + 1]!];
        last = one === (last ^ 1) ? other : one;
        edges.push(graph.edge(last));
      }
      // A dead end, or a way round that comes back where it left: neither joins two crossings.
      if (!isCrossing(toOf[last]!) || toOf[last]! === node) continue;
      const coordinates = edges.flatMap((edge, index) => (index === 0 ? edge.coordinates : edge.coordinates.slice(1)));
      const end = coordinates.length - 1;
      const twins = edges.flatMap((edge) => edge.twins);
      const streets = new Set([...edges.map((edge) => edge.segmentId), ...twins.map((twin) => twin.segmentId)]);
      let worth = 0;
      for (const edge of edges) if (isConquestEdge(edge)) worth += edge.lengthMeters * worthOf(edge.segmentId);
      for (const twin of new Map(twins.map((twin) => [twin.segmentId, twin])).values())
        if (twin.unfinished) worth += twin.lengthMeters * worthOf(twin.segmentId);
      startingWith.set(first.index, stretches.length);
      edgesOf.push(edges);
      stretches.push({
        from: placeOf(node),
        to: placeOf(toOf[last]!),
        meters: edges.reduce((sum, edge) => sum + drawnMeters(graph, edge), 0),
        worth,
        streets: [...streets],
        headingOut: bearingDegrees(coordinates[0]!, sightVertex(coordinates, 0, 1)),
        headingIn: bearingDegrees(sightVertex(coordinates, end, -1), coordinates[end]!),
      });
    }
  }
  /** Null when the walk does something no loop of stretches does, as turning back halfway. */
  const read = (walked: readonly DirectedEdge[]): number[] | null => {
    const loop: number[] = [];
    for (let at = 0; at < walked.length; at += edgesOf[loop.at(-1)!]!.length) {
      const stretch = startingWith.get(walked[at]!.index);
      if (stretch == null) return null;
      loop.push(stretch);
    }
    return loop;
  };
  return { stretches, crossings: crossings.size, read, edgesOf };
}

/**
 * Loops that take as much new street as they can without running one twice: small ones drawn around the start, then
 * grown block by block ({@link growLoop}, ADR 0097). Best first.
 */
function grownLoops(
  graph: StreetGraph,
  home: NodeId,
  budgetMeters: number,
  effortShare = 1,
  focus?: ReadonlySet<number>,
): WalkedLoop[] {
  const { stretches, crossings, read, edgesOf } = stretchesOf(graph, home, budgetMeters / 2, (street) =>
    !focus || focus.has(street) ? 1 : ELSEWHERE_WORTH,
  );
  // The place first: nothing else is worth anything until it has no more to give.
  const inPlace =
    focus && stretchesOf(graph, home, budgetMeters / 2, (street) => (focus.has(street) ? 1 : 0)).stretches;
  const worthIn = (trip: WalkedLoop) =>
    (read(trip.walked) ?? []).reduce((sum, stretch) => sum + inPlace![stretch]!.worth, 0) -
    trip.meters * SEED_METER_COST;
  const seeds = GROWN_FROM_SHARES.flatMap((share) => {
    const trips = roundTrips(graph, home, budgetMeters * share, GROWN_FROM_EFFORT * effortShare);
    if (inPlace) trips.sort((a, b) => worthIn(b) - worthIn(a));
    return trips.slice(0, GROWN_FROM_EACH);
  });
  const loops = new Map<string, WalkedLoop & { score: number }>();
  for (const seed of seeds) {
    const loop = read(seed.walked);
    if (!loop) continue;
    const maxMeters = budgetMeters * 1.05;
    const first = inPlace
      ? growLoop(inPlace, loop, { crossings, maxMeters, crossingCost: PLACE_CROSSING_COST_METERS })
      : loop;
    const grown = growLoop(stretches, first, { crossings, maxMeters });
    const measured = measureWalk(
      graph,
      grown.flatMap((stretch) => edgesOf[stretch]!),
    );
    const worth = grown.reduce((sum, stretch) => sum + stretches[stretch]!.worth, 0);
    const again = junctionsPassedAgain({ coordinates: measured.walked.flatMap((edge) => edge.coordinates) });
    const score =
      loopWorth({ ...measured, newMeters: worth }) -
      again * CROSSING_COST_METERS -
      Math.max(0, budgetMeters - measured.meters) / 2;
    loops.set([...grown].sort((a, b) => a - b).join(), { ...measured, score });
  }
  return [...loops.values()].sort((a, b) => b.score - a.score);
}

const CHORD_SLACK_METERS = 0.01;

/** Distances between numbered places: `arc` as {@link distanceMeters} gives it, `chord` straight through the earth. */
function placeDistances(places: readonly Position[]) {
  const x = new Float64Array(places.length);
  const y = new Float64Array(places.length);
  const z = new Float64Array(places.length);
  places.forEach(([lng, lat], index) => {
    const lambda = toRadians(lng!);
    const phi = toRadians(lat!);
    x[index] = Math.cos(phi) * Math.cos(lambda);
    y[index] = Math.cos(phi) * Math.sin(lambda);
    z[index] = Math.sin(phi);
  });
  return {
    chord: (a: number, b: number) =>
      6_371_000 * Math.sqrt((x[a]! - x[b]!) ** 2 + (y[a]! - y[b]!) ** 2 + (z[a]! - z[b]!) ** 2),
    arc: (a: number, b: number) => distanceMeters(places[a]!, places[b]!),
  };
}

/**
 * A loop for a city that is mostly finished: what is left is scraps, and no circle drawn around the start
 * strings them together. The scraps are put in tour order, then joined by {@link walkWithoutTurningBack};
 * the ones that cost the most detour for the least new street are dropped until the loop fits the budget.
 * Null when one unfinished pocket alone outgrows the budget: that city wants a round trip.
 */
function collectionLoop(
  graph: StreetGraph,
  home: NodeId,
  budgetMeters: number,
  reversed: boolean,
  leaveOut: (pocket: Pocket) => boolean = () => false,
  effortShare = 1,
): (WalkedLoop & { coversAll: boolean }) | null {
  const { cost: metersTo } = walkCosts(graph, home, (edge) => edge.lengthMeters);
  const origin = graph.positionOf(home);
  const everyStop = tourOrder(
    origin,
    unfinishedPockets(graph, (node) => metersTo[node]! < Infinity).filter((pocket) => !leaveOut(pocket)),
  );
  const limitMeters = budgetMeters * 1.1;
  const effort: Effort = { left: COLLECTION_EFFORT * effortShare };
  const pocketOf = new Map<number, Pocket>();
  for (const pocket of everyStop) for (const id of pocket.segments) pocketOf.set(id, pocket);

  /** `takenIn` counts each pocket's streets already run, so what is left of one is never counted again. */
  type Walk = {
    walked: DirectedEdge[];
    taken: Set<number>;
    takenIn: Map<Pocket, number>;
    cost: number;
    meters: number;
  };
  const copyOf = (walk: Walk): Walk => ({
    ...walk,
    walked: [...walk.walked],
    taken: new Set(walk.taken),
    takenIn: new Map(walk.takenIn),
  });
  const leftOf = (pocket: Pocket, walk: Walk) => pocket.segments.size - (walk.takenIn.get(pocket) ?? 0);
  const step = (walk: Walk, edge: DirectedEdge) => {
    const weight = walk.taken.has(edge.segmentId) ? REPEAT_COST : isConquestEdge(edge) ? NEW_STREET_COST : 1;
    walk.cost += edge.lengthMeters * weight;
    // The length the runner will see, summed as measureWalk does: it is what the budget is held against.
    const tip = walk.walked[walk.walked.length - 1]?.coordinates.at(-1);
    walk.meters += (tip ? distanceMeters(tip, edge.coordinates[0]!) : 0) + drawnMeters(graph, edge);
    walk.walked.push(edge);
    for (const id of [edge.segmentId, ...edge.twins.map((twin) => twin.segmentId)]) {
      if (walk.taken.has(id)) continue;
      walk.taken.add(id);
      const pocket = pocketOf.get(id);
      if (pocket) walk.takenIn.set(pocket, (walk.takenIn.get(pocket) ?? 0) + 1);
    }
  };
  const searchFrom = (walk: Walk, answers: "once" | "again", toward?: Aim) => {
    const arrivedBy = walk.walked[walk.walked.length - 1] ?? null;
    const from = arrivedBy?.to ?? home;
    const walking = { from, arrivedBy, taken: walk.taken, maxMeters: Infinity, turnAtDeadEnds: true, effort, toward };
    return streetSearch(graph, walking, answers);
  };
  /** Somewhere to walk to: the streets that end the walk, and where they all lie. */
  type Goal = { reached: (edge: DirectedEdge) => boolean; toward: Aim };
  const walkTo = (walk: Walk, { reached, toward }: Goal): boolean => {
    const leg = searchFrom(walk, "once", toward)(reached);
    for (const edge of leg ?? []) step(walk, edge);
    return leg != null;
  };
  const homeward: Goal = { reached: (edge) => edge.to === home, toward: aimAtNode(graph, home) };
  const aims = new Map<Pocket, Aim>();
  const aimAt = (pocket: Pocket) => {
    let aim = aims.get(pocket);
    if (!aim) aims.set(pocket, (aim = aimAtNodes(graph, pocket.nodes)));
    return aim;
  };
  // Two orders through the same streets cost the same to the last bit or so: a search is only cut short
  // where it is over by more than rounding, so the order kept is the one comparing whole walks keeps.
  const clearlyOver = (cost: number) => cost + 1e-6;
  const leftIn = (pocket: Pocket, walk: Walk): Goal => ({
    reached: (edge) => pocket.segments.has(edge.segmentId) && !walk.taken.has(edge.segmentId),
    toward: aimAt(pocket),
  });

  /**
   * Cheapest way through what is left of a pocket, counting the leg that leaves it. The nearest street first
   * can strand the others behind a repeat, so every order and direction is tried; `bound` prunes the rest.
   */
  const throughPocket = (
    walk: Walk,
    pocket: Pocket,
    leave: (walk: Walk) => Goal | null,
    bound: number,
  ): { walk: Walk; cost: number } | null => {
    const left = [...pocket.nodes]
      .flatMap((node) => graph.waysFrom(node))
      .filter((edge) => pocket.segments.has(edge.segmentId) && !walk.taken.has(edge.segmentId));
    if (left.length === 0) {
      // The way out costs at least what the search says: past the bound, it is not worth walking.
      const next = leave(walk);
      const wayOut = next ? searchFrom(walk, "once", next.toward)(next.reached, clearlyOver(bound - walk.cost)) : null;
      if (wayOut === undefined) return null;
      const onward = copyOf(walk);
      for (const edge of wayOut ?? []) step(onward, edge);
      return onward.cost < bound ? { walk, cost: onward.cost } : null;
    }
    let best: { walk: Walk; cost: number } | null = null;
    let cheapest = bound;
    // Every street tried next is reached from the same place: one search finds them all.
    const search = searchFrom(walk, "again");
    for (const target of left) {
      if (effort.left <= 0) break;
      const leg = search((edge) => edge.index === target.index, clearlyOver(cheapest - walk.cost));
      if (!leg) continue;
      const trial = copyOf(walk);
      for (const edge of leg) step(trial, edge);
      if (trial.cost >= cheapest) continue;
      const through = throughPocket(trial, pocket, leave, cheapest);
      if (!through) continue;
      best = through;
      cheapest = through.cost;
    }
    return best;
  };

  /**
   * What the pocket costs taking the nearest street each time. It is one of the orders tried, so the best
   * order costs no more: searching under it from the first try leaves every dearer walk unexplored.
   */
  const nearestFirstCost = (walk: Walk, pocket: Pocket, leave: (walk: Walk) => Goal | null): number => {
    const greedy = copyOf(walk);
    while (leftOf(pocket, greedy) > 0) if (!walkTo(greedy, leftIn(pocket, greedy))) return Infinity;
    const next = leave(greedy);
    if (next) walkTo(greedy, next);
    return clearlyOver(greedy.cost);
  };

  /** "too-long" as soon as the walk outgrows the budget: the rest of it could only make it longer. */
  type Tour = (WalkedLoop & { taken: Set<number> }) | "too-long" | null;
  const walkTour = (stops: readonly Pocket[]): Tour => {
    let walk: Walk = { walked: [], taken: new Set(), takenIn: new Map(), cost: 0, meters: 0 };
    const order = reversed ? [...stops].reverse() : stops;
    for (const [index, pocket] of order.entries()) {
      const after = order[index + 1];
      // Nowhere to go when the next stop was run in passing: a search cut short must not read as "too far".
      const leave = (from: Walk) => {
        if (!after) return homeward;
        return leftOf(after, from) > 0 ? leftIn(after, from) : null;
      };
      for (;;) {
        if (walk.meters > limitMeters) return "too-long";
        const left = leftOf(pocket, walk);
        // Nothing left here: searching the whole city for one more street would only say so.
        if (left === 0) break;
        if (left >= 2 && left <= POCKET_LOOKAHEAD_STREETS && effort.left > 0) {
          const through = throughPocket(walk, pocket, leave, nearestFirstCost(walk, pocket, leave));
          // Out of effort before one order was walked to its end: the nearest street first, as larger pockets.
          if (!through && effort.left <= 0) continue;
          walk = through?.walk ?? walk;
          break;
        }
        if (!walkTo(walk, leftIn(pocket, walk))) break;
      }
    }
    if (walk.meters > limitMeters) return "too-long";
    const { walked, taken } = walk;
    if (walked.length === 0) return null;
    if (walked[walked.length - 1]!.to !== home && !walkTo(walk, homeward)) return null;
    return { ...measureWalk(graph, walked), taken };
  };
  const fits = (tour: Tour): tour is WalkedLoop & { taken: Set<number> } =>
    tour != null && tour !== "too-long" && tour.meters <= limitMeters;

  // Over budget, stops are dropped least worthy first. That order is known before any walk, and fewer
  // stops make a shorter loop: halving finds the first tour that fits in a dozen walks, not one per stop.
  const dropped = leastWorthFirst(origin, everyStop);
  const stopsAfter = (drops: number) => {
    const gone = new Set(dropped.slice(0, drops));
    return everyStop.filter((stop) => !gone.has(stop));
  };
  const tours = new Map<number, Tour>();
  const tourAfter = (drops: number): Tour => {
    if (!tours.has(drops)) tours.set(drops, walkTour(stopsAfter(drops)));
    return tours.get(drops)!;
  };
  // Every tour keeps the stop given up last. When that one alone is too long a run, none fits: halving would
  // walk a dozen tours to find that out, in every city with more left to run than scraps.
  if (everyStop.length > 0 && tourAfter(everyStop.length - 1) === "too-long") return null;
  let tooFew = 0;
  let enough = everyStop.length;
  while (tooFew < enough) {
    const drops = (tooFew + enough) >> 1;
    const tour = tourAfter(drops);
    // A tour that cannot be walked at all ends the search as one that fits does.
    if (tour == null || fits(tour)) enough = drops;
    else tooFew = drops + 1;
  }
  let tour = tourAfter(enough);
  if (!fits(tour)) return null;

  // A dropped street the loop runs past looks forgotten: take it back while the loop still fits.
  let stops = new Set(stopsAfter(enough));
  let passed = new Set(tour.walked.map((edge) => edge.to));
  const isPassed = (pocket: Pocket) => {
    const [few, many] = pocket.nodes.size < passed.size ? [pocket.nodes, passed] : [passed, pocket.nodes];
    for (const node of few) if (many.has(node)) return true;
    return false;
  };
  for (const pocket of everyStop) {
    if (effort.left <= 0) break;
    if (stops.has(pocket) || !isPassed(pocket)) continue;
    const withIt = everyStop.filter((stop) => stop === pocket || stops.has(stop));
    const longer = walkTour(withIt);
    if (fits(longer)) {
      stops = new Set(withIt);
      tour = longer;
      passed = new Set(tour.walked.map((edge) => edge.to));
    }
  }
  const { taken, ...loop } = tour;
  return { ...loop, coversAll: unfinishedIn(graph).every((id) => taken.has(id)) };
}

/**
 * The order a tour's stops are given up in when it is over budget: each time, the one that buys the least
 * new street per metre of detour between its neighbours still on the tour.
 */
function leastWorthFirst(home: Position, stops: readonly Pocket[]): Pocket[] {
  const before = stops.map((_, index) => index - 1);
  const after = stops.map((_, index) => index + 1);
  const center = (index: number) => (index < 0 || index >= stops.length ? home : stops[index]!.center);
  const worthOf = (index: number) => {
    const pocket = stops[index]!;
    const detour =
      distanceMeters(center(before[index]!), pocket.center) +
      distanceMeters(pocket.center, center(after[index]!)) -
      distanceMeters(center(before[index]!), center(after[index]!));
    return pocket.meters / (pocket.meters + detour * STREET_DETOUR_FACTOR + 1);
  };
  const worth = stops.map((_, index) => worthOf(index));
  const onTour = stops.map(() => true);
  const order: Pocket[] = [];
  while (order.length < stops.length) {
    let worst = -1;
    let leastWorth = Infinity;
    for (let index = 0; index < stops.length; index++) {
      if (!onTour[index]) continue;
      if (worst < 0) worst = index;
      if (worth[index]! < leastWorth) {
        worst = index;
        leastWorth = worth[index]!;
      }
    }
    order.push(stops[worst]!);
    onTour[worst] = false;
    const [previous, next] = [before[worst]!, after[worst]!];
    if (previous >= 0) {
      after[previous] = next;
      worth[previous] = worthOf(previous);
    }
    if (next < stops.length) {
      before[next] = previous;
      worth[next] = worthOf(next);
    }
  }
  return order;
}

/** Unfinished streets in short dead ends: what a run that does not finish the city leaves out. */
function shortDeadEndStreets(segments: readonly PlanStreet[], options: RunPlanRouteOptions): Set<number> {
  const graph = buildStreetGraph(segments, options.joinToleranceMeters ?? DEFAULT_JOIN_TOLERANCE_METERS);
  const streets = new Set<number>();
  for (const pocket of unfinishedPockets(graph))
    if (isShortDeadEnd(graph, pocket)) for (const id of pocket.segments) streets.add(id);
  return streets;
}

/** A short unfinished street the runner can only leave by turning back. */
function isShortDeadEnd(graph: StreetGraph, pocket: Pocket): boolean {
  if (pocket.meters >= SHORT_DEAD_END_METERS) return false;
  for (const node of pocket.nodes) if (isDeadEnd(graph, node)) return true;
  return false;
}

function unfinishedIn(graph: StreetGraph): number[] {
  const ids: number[] = [];
  for (let index = 0; index < graph.edgeCount; index += 2) {
    const edge = graph.edge(index);
    if (isConquestEdge(edge)) ids.push(edge.segmentId);
  }
  return ids;
}

/**
 * A loop from the athlete's position (or from the densest unfinished pocket) sized to the budget, or null
 * when the streets around offer no loop of that size: a single street, a village of dead ends.
 */
/** `effortShare` scales the search budgets: below 1 for a second look that only replaces a better answer. */
function planLoop(segments: readonly PlanStreet[], options: RunPlanRouteOptions, effortShare = 1): RunPlanRoute | null {
  const budgetMeters = Math.max(0, options.budgetMeters);
  const unfinished = segments.filter(
    (segment) => !segment.covered && isCoverageSegment(segment) && segment.pointCount >= 2,
  );
  if (unfinished.length === 0 || budgetMeters <= 0) return null;
  const graph = buildStreetGraph(segments, options.joinToleranceMeters ?? DEFAULT_JOIN_TOLERANCE_METERS);
  const anchor = options.start;
  let home: NodeId | undefined;
  if (anchor) {
    home = nearestConnectedNode(graph, anchor);
  } else {
    const seed = pickSeed(unfinished, indexUncoveredDensity(unfinished), options.salt ?? 0, graph);
    home = graph.endsOf(seed.id)?.start;
  }
  if (home == null) return null;

  const salt = options.salt ?? 0;
  const reversed = salt % 2 === 1;
  const collection = collectionLoop(graph, home, budgetMeters, reversed, undefined, effortShare);
  // Finishing the city is the point of the game: a loop that does it is the answer, whatever its length.
  if (collection?.coversAll) return routeFromLoop(graph, collection, anchor, true);
  const grownChoices = grownLoops(graph, home, budgetMeters, effortShare).filter(
    (loop) => loop.meters >= budgetMeters * 0.7,
  );
  const grown = grownChoices[Math.max(0, salt - 1) % Math.max(1, grownChoices.length)];
  // A loop of the length asked that runs hardly anything twice: the searches below have nothing better.
  if (grown && grown.repeatMeters <= grown.meters * HARDLY_TWICE_SHARE && grown.meters >= budgetMeters * 0.85)
    return routeFromLoop(graph, grown, anchor, false);
  // Not finishing anyway: the same tour without the short dead ends, each one a turn back for a few metres;
  // they are left for the run that finishes the city.
  const tidy = collection
    ? collectionLoop(graph, home, budgetMeters, reversed, (pocket) => isShortDeadEnd(graph, pocket), effortShare)
    : null;

  // Half the distance asked, or nothing new on it, is not the run that was asked for: let the street walk try.
  const trips = roundTrips(graph, home, budgetMeters, effortShare).filter(
    (trip) => trip.newMeters > 0 && trip.meters >= budgetMeters * 0.7 && trip.meters <= budgetMeters * 1.1,
  );
  // The first request gets the best loop; "another route" walks down the list.
  const trip = trips[Math.max(0, salt - 1) % Math.max(1, Math.min(ROUND_TRIP_CHOICES, trips.length))];
  // Not finishing anyway: the tour without its short dead ends, when it has any stop left.
  const collected = tidy ?? collection;
  const worth = (loop: WalkedLoop) => loopWorth(measureWalk(graph, loop.walked));
  const [loop] = [grown, trip, collected].filter((each) => each != null).sort((a, b) => worth(b) - worth(a));
  return loop ? routeFromLoop(graph, loop, anchor, false) : null;
}

function routeFromLoop(
  graph: StreetGraph,
  { walked, meters, newMeters }: WalkedLoop,
  anchor: Position | undefined,
  coversAll: boolean,
): RunPlanRoute | null {
  const coordinates: Position[] = [];
  const keptIndex: number[] = [];
  walked.forEach((edge, index) => {
    const piece = index === 0 ? edge.coordinates : edge.coordinates.slice(1);
    for (const point of piece) {
      const last = coordinates[coordinates.length - 1];
      if (!last || last[0] !== point[0] || last[1] !== point[1]) coordinates.push(point);
      keptIndex.push(coordinates.length - 1);
    }
  });
  if (coordinates.length < 2) return null;

  const maneuvers = maneuversAlong(graph, walked, coordinates, keptIndex);
  let jumpCount = 0;
  let jumpMeters = 0;
  if (anchor) {
    const networkEntry = coordinates[0]!;
    const approachMeters = distanceMeters(anchor, networkEntry);
    if (approachMeters >= ANCHOR_JUMP_MIN_METERS && approachMeters <= MAX_STRAIGHT_LINK_METERS) {
      jumpCount = 1;
      jumpMeters = approachMeters + closeOnAnchor(coordinates, anchor);
    }
  }
  const pathMeters = meters + jumpMeters;
  return {
    coordinates,
    uncoveredMeters: newMeters,
    pathMeters,
    start: jumpCount > 0 ? anchor! : coordinates[0]!,
    jumpCount,
    jumpMeters,
    coversAll,
    completeAtMeters: coversAll ? pathMeters : null,
    maneuvers,
  };
}

function emptyRoute(): RunPlanRoute {
  return {
    coordinates: [],
    uncoveredMeters: 0,
    pathMeters: 0,
    start: null,
    jumpCount: 0,
    jumpMeters: 0,
    coversAll: false,
    completeAtMeters: null,
    maneuvers: [],
  };
}

/**
 * Walk the street graph into one continuous outing sized to `budgetMeters`.
 * Prefers unfinished streets in dense remaining pockets; bridges through covered streets
 * only to reach more unexplored length; fills with already-run streets last so distance still matches.
 * Stays strictly on OSM / connector edges — never invents aerial shortcuts through blocks.
 * Long continuous OSM LineStrings are walked in full (any length is fine when on-network).
 */
export function buildRunPlanRoute(streets: readonly PlanSegment[], options: RunPlanRouteOptions): RunPlanRoute {
  const segments = streetsAsRun(streets);
  // The finishing walk has to take every street, dead ends included.
  if (options.homewardSteer === false) return walkPlan(segments, options, new Set()).route;
  if (!options.loop) {
    // A one-way run that does not finish the city leaves short dead ends to the one that does, as loops do.
    const tidy = walkPlan(segments, options, shortDeadEndStreets(segments, options)).route;
    return tidy.uncoveredMeters > 0 ? tidy : walkPlan(segments, options, new Set()).route;
  }
  return loopOrSmaller(segments, options);
}

/**
 * A loop well short of the length asked found nothing of that size, and a longer ask must never get a shorter
 * outing that conquers less (ADR 0080). The winning smaller ask can be anywhere between the loop found and the ask
 * (plan quality is jagged in the ask), so asks step down by a quarter while the loop found is short of the last one.
 */
function loopOrSmaller(segments: readonly PlanStreet[], options: RunPlanRouteOptions): RunPlanRoute {
  let best = loopOrWalk(segments, options);
  // A loop that finishes the city leaves nothing for a smaller one to conquer; the finish estimate's longest walk
  // asks what finishes, not what conquers most.
  if (best.coversAll || options.budgetMeters >= MAX_FINISH_BUDGET_METERS) return best;
  for (let budgetMeters = options.budgetMeters, tried = 0; best.pathMeters < budgetMeters * 0.7; tried++) {
    budgetMeters *= 0.75;
    if (budgetMeters < MIN_SMALLER_LOOP_METERS || tried === MAX_SMALLER_ASKS) break;
    const smaller = loopOrWalk(segments, { ...options, budgetMeters }, SMALLER_ASK_EFFORT);
    if (smaller.uncoveredMeters > best.uncoveredMeters) best = smaller;
  }
  return best;
}

/** Below this no smaller loop is tried: the shortest outing the apps offer is 2 km. */
const MIN_SMALLER_LOOP_METERS = 500;
/** At most this many smaller asks: on a city the size of Paris each one is a large plan of its own (ADR 0080). */
const MAX_SMALLER_ASKS = 3;
/** Each smaller ask searches a quarter as long: it only stands in for the answer when it conquers more. */
const SMALLER_ASK_EFFORT = 0.25;

function loopOrWalk(segments: readonly PlanStreet[], options: RunPlanRouteOptions, effortShare = 1): RunPlanRoute {
  const roundTrip = planLoop(segments, options, effortShare);
  if (roundTrip) return roundTrip;
  // No loop of that size around here: walk the streets out and back.
  const first = walkPlan(segments, options, new Set());
  // Re-plan without the detours that cost more than they conquer; the freed budget goes to other streets.
  // A re-plan is kept only when it is worth more: where everything left is a dead end, the first walk wins.
  const skipped = new Set<number>();
  let best = first;
  let candidate = first;
  for (let round = 0; round < 4; round++) {
    const wasteful = wastefulDetourSegments(candidate.walked);
    if (wasteful.size === 0) break;
    for (const segmentId of wasteful) skipped.add(segmentId);
    candidate = walkPlan(segments, options, skipped);
    // On a tie the cleaner loop wins, unless it conquers nothing or runs well past the distance asked
    // (the walk to a far first street is not budgeted).
    const acceptable = candidate.route.uncoveredMeters > 0 && candidate.route.pathMeters <= options.budgetMeters * 1.1;
    if (acceptable && planWorth(candidate) >= planWorth(best)) best = candidate;
  }
  return best.route;
}

/** New street gained, minus every metre run a second time. */
function planWorth(plan: { route: RunPlanRoute; walked: DirectedEdge[] }): number {
  const seen = new Set<number>();
  let repeatedMeters = 0;
  for (const edge of plan.walked) {
    if (seen.has(edge.segmentId)) repeatedMeters += edge.lengthMeters;
    seen.add(edge.segmentId);
  }
  return plan.route.uncoveredMeters - repeatedMeters;
}

/**
 * Where an anchored walk starts: the street nearest the athlete, unless too little is left to run from there. The
 * nearest can be a stranded square (Place Marcel Cerdan, Paris): a one-way run from it stopped after 32 m. The walk
 * then starts, as a loop does, from the nearest street joined to the rest of the city.
 */
function anchorNode(
  graph: StreetGraph,
  anchor: Position,
  uncovered: readonly PlanStreet[],
  budgetMeters: number,
): { node: NodeId; cost: Float64Array } | null {
  const nearest = nearestNode(graph, anchor, MAX_ANCHOR_SNAP_METERS)?.node;
  if (nearest == null) return null;
  const { cost } = walkCosts(graph, nearest, (edge) => edge.lengthMeters);
  let reachableMeters = 0;
  for (const segment of uncovered) {
    const ends = graph.endsOf(segment.id);
    if (ends && cost[ends.start]! < Infinity) reachableMeters += segment.lengthMeters;
    if (reachableMeters >= budgetMeters) return { node: nearest, cost };
  }
  const joined = nearestConnectedNode(graph, anchor);
  if (joined == null || joined === nearest) return { node: nearest, cost };
  return { node: joined, cost: walkCosts(graph, joined, (edge) => edge.lengthMeters).cost };
}

function walkPlan(
  segments: readonly PlanStreet[],
  options: RunPlanRouteOptions,
  skipped: ReadonlySet<number>,
): { route: RunPlanRoute; walked: DirectedEdge[] } {
  const budgetMeters = Math.max(0, options.budgetMeters);
  const joinToleranceMeters = options.joinToleranceMeters ?? DEFAULT_JOIN_TOLERANCE_METERS;
  const maxBridgeMeters = bridgeBudgetMeters(budgetMeters, options.maxBridgeMeters);
  const salt = options.salt ?? 0;

  const unfinished = segments.filter(
    (segment) => !segment.covered && isCoverageSegment(segment) && segment.pointCount >= 2,
  );
  if (unfinished.length === 0 || budgetMeters <= 0) {
    return { route: emptyRoute(), walked: [] };
  }

  const graph = buildStreetGraph(segments, joinToleranceMeters);
  const uncovered = unfinished.filter((segment) => !skipped.has(segment.id));
  if (uncovered.length === 0) return { route: emptyRoute(), walked: [] };
  const focus = centroidOf(uncovered.map((segment) => midpoint(segment)));
  const metersByCell = indexUncoveredDensity(uncovered);
  const anchor = options.start;
  /** Unfinished streets that exist as graph edges: the ones a route can actually walk. */
  const walkableUnfinished = new Set(unfinishedIn(graph));

  let seed: PlanStreet;
  let snapNode: NodeId | null = null;
  if (anchor) {
    const snap = anchorNode(graph, anchor, uncovered, budgetMeters);
    if (snap == null) return { route: emptyRoute(), walked: [] };
    snapNode = snap.node;
    const anchored = pickAnchoredSeed(uncovered, anchor, salt, graph, snap.cost);
    if (anchored == null) return { route: emptyRoute(), walked: [] };
    seed = anchored;
  } else {
    seed = pickSeed(uncovered, metersByCell, salt, graph);
  }

  // Prefer the exit that unlocks more unfinished street (avoids walking into a cul-de-sac).
  // Anchored starts instead enter at the end nearer the athlete so the approach stays on-network.
  const seedNodes = graph.endsOf(seed.id);
  const seedUsed = new Set<number>([seed.id]);
  const forwardUnlock = seedNodes == null ? 0 : unusedUncoveredLengthAt(graph, seedNodes.end, seedUsed);
  const reverseUnlock = seedNodes == null ? 0 : unusedUncoveredLengthAt(graph, seedNodes.start, seedUsed);
  let startAtFirst = forwardUnlock >= reverseUnlock;
  if (anchor) {
    const seedEnds = endsOf(seed);
    startAtFirst = distanceMeters(seedEnds.start, anchor) <= distanceMeters(seedEnds.end, anchor);
  } else if (forwardUnlock === reverseUnlock) {
    const seedEnds = endsOf(seed);
    startAtFirst = distanceMeters(seedEnds.start, focus) >= distanceMeters(seedEnds.end, focus);
  }

  // Skipped detours count as taken: never picked, and a bridge treats them like any street already run.
  const used = new Set<number>(skipped);
  /** Uncovered meters credited once — fill may rewalk streets without inflating conquest %. */
  const creditedUncovered = new Set<number>();
  const coords: Position[] = [];
  /** Edges in route order: `coords` is the first one's vertices, then each next one's minus its first. */
  const walked: DirectedEdge[] = [];
  let uncoveredMeters = 0;
  let pathMeters = 0;
  let head = 0;
  let tail = 0;

  let creditedWalkable = 0;
  let completeAtMeters: number | null = null;

  function creditUncovered(segmentId: number, lengthMeters: number) {
    if (creditedUncovered.has(segmentId)) return;
    creditedUncovered.add(segmentId);
    uncoveredMeters += lengthMeters;
    if (walkableUnfinished.has(segmentId)) creditedWalkable += 1;
  }

  /** Metres back to the start from `node`; 0 when the route may end anywhere. */
  let homeMeters: Float64Array | null = null;
  const reserve = (node: NodeId) => (homeMeters == null ? 0 : homeMeters[node]!);
  /** Largest budget any step needed so far (walked + way home): a loop is affordable only above it. */
  let peakNeedMeters = 0;

  /** Called after each growth step, once its length is counted. */
  function noteCompletion() {
    peakNeedMeters = Math.max(peakNeedMeters, pathMeters + reserve(head));
    if (completeAtMeters == null && creditedWalkable >= walkableUnfinished.size) completeAtMeters = peakNeedMeters;
  }

  function appendConnectorEdges(connector: DirectedEdge[]) {
    for (let index = 0; index < connector.length; index++) {
      const edge = connector[index]!;
      used.add(edge.segmentId);
      walked.push(edge);
      pathMeters += edge.lengthMeters;
      if (isConquestEdge(edge)) creditUncovered(edge.segmentId, edge.lengthMeters);
      if (index === 0 && coords.length === 0) {
        coords.push(...edge.coordinates);
      } else {
        coords.push(...edge.coordinates.slice(1));
      }
    }
  }

  function applySeed(startAtFirstOrientation: boolean) {
    const seedCoords = startAtFirstOrientation ? seed.coordinates : [...seed.coordinates].reverse();
    const entryNode = seedNodes == null ? 0 : startAtFirstOrientation ? seedNodes.start : seedNodes.end;
    const exitNode = seedNodes == null ? 0 : startAtFirstOrientation ? seedNodes.end : seedNodes.start;
    used.add(seed.id);
    creditUncovered(seed.id, seed.lengthMeters);
    pathMeters += seed.lengthMeters;
    head = exitNode;
    tail = entryNode;
    walked.push(
      graph.waysFrom(entryNode).find((edge) => edge.segmentId === seed.id && edge.to === exitNode) ?? {
        // A seed the graph could not join: drawn, never searched.
        index: -1,
        segmentId: seed.id,
        from: entryNode,
        to: exitNode,
        lengthMeters: seed.lengthMeters,
        covered: false,
        countsForCoverage: true,
        coordinates: seedCoords,
        name: seed.name ?? null,
        twins: [],
      },
    );

    const seedLegStart = coords[coords.length - 1];
    if (seedLegStart) {
      // Connector already ends at the seed entry — continue along seed geometry without a chord.
      if (distanceMeters(seedLegStart, seedCoords[0]!) > joinToleranceMeters) {
        return false;
      }
      coords.push(...seedCoords.slice(1));
    } else {
      coords.push(...seedCoords);
    }
    return true;
  }

  if (anchor) {
    // Snap + on-network walk to a reachable seed — never GPS→seed aerial chords.
    if (snapNode == null || seedNodes == null) return { route: emptyRoute(), walked: [] };

    // Prefer unlock orientation when reachable; otherwise flip so the entry faces the athlete.
    // Seed is blocked during the approach so the connector cannot "walk the seed" then add it again.
    const approachBlocked = new Set<number>([seed.id]);
    const orientations = startAtFirst ? [true, false] : [false, true];
    let connected = false;
    for (const orientation of orientations) {
      const entryNode = orientation ? seedNodes.start : seedNodes.end;
      const connector = shortestPath(graph, snapNode, entryNode, approachBlocked, MAX_START_CONNECTOR_METERS);
      if (connector == null) continue;
      appendConnectorEdges(connector);
      if (!applySeed(orientation)) {
        return { route: emptyRoute(), walked: [] };
      }
      connected = true;
      break;
    }
    if (!connected) return { route: emptyRoute(), walked: [] };
  } else {
    if (!applySeed(startAtFirst)) return { route: emptyRoute(), walked: [] };
  }

  function appendEdge(edge: DirectedEdge, end: "head" | "tail") {
    used.add(edge.segmentId);
    pathMeters += edge.lengthMeters;
    if (isConquestEdge(edge)) creditUncovered(edge.segmentId, edge.lengthMeters);
    if (end === "head") {
      coords.push(...edge.coordinates.slice(1));
      head = edge.to;
      walked.push(edge);
    } else {
      coords.unshift(...edge.coordinates.slice(1).reverse());
      tail = edge.to;
      // The route runs this street the other way round.
      walked.unshift(graph.edge(edge.index ^ 1));
    }
  }

  function extendConquest(end: "head" | "tail"): boolean {
    const remaining = budgetMeters - pathMeters;
    if (remaining <= 0) return false;
    const node = end === "head" ? head : tail;
    const edges = graph.waysFrom(node);
    // A street is affordable when it and the way home from its far end still fit the budget.
    const fits = (from: number) => (edge: DirectedEdge) =>
      from + edge.lengthMeters + reserve(edge.to) <= remaining + 80;
    // Loop shaping: leave the start during the first third, drift back to it after half the budget.
    const phase = pathMeters / budgetMeters;
    const pull = !steerHome ? 0 : phase < 0.33 ? -0.6 : phase > 0.5 ? 1.2 : 0;
    const steer = (edge: DirectedEdge) => pull * (reserve(edge.from) - reserve(edge.to));

    const uncoveredEdge = pickUncoveredEdge(edges, used, graph, fits(0), steer);
    if (uncoveredEdge) {
      appendEdge(uncoveredEdge, end);
      return true;
    }

    const bridge = findBridgeToUncovered(graph, node, used, Math.min(maxBridgeMeters, remaining));
    if (bridge != null && bridge.length > 0) {
      const bridgeMeters = bridge.reduce((sum, edge) => sum + edge.lengthMeters, 0);
      const landing = bridge[bridge.length - 1]!.to;
      // Only cross when an unfinished street at the far side is still affordable: a bridge to nowhere is pure repeat.
      const nextUncovered = pickUncoveredEdge(graph.waysFrom(landing), used, graph, fits(bridgeMeters), steer);
      if (nextUncovered) {
        for (const hop of bridge) appendEdge(hop, end);
        appendEdge(nextUncovered, end);
        return true;
      }
    }

    return false;
  }

  // An anchored route keeps its tail at the athlete, and a loop its tail at the start: only the head grows.
  const loop = options.loop === true && seedNodes != null;
  const growTail = !anchor && !loop;
  const home = snapNode ?? tail;
  if (loop) homeMeters = walkCosts(graph, home, (edge) => edge.lengthMeters).cost;
  const steerHome = loop && options.homewardSteer !== false;

  // Conquest: unfinished streets and covered / connector bridges only (no aerial hops).
  // No filler afterwards: once nothing new is affordable the outing ends, shorter than asked if need be.
  noteCompletion();
  let grew = true;
  let guard = 0;
  while (grew && completeAtMeters == null && pathMeters < budgetMeters && guard < 30_000) {
    guard += 1;
    const grewHead = extendConquest("head");
    noteCompletion();
    const grewTail = growTail && completeAtMeters == null && pathMeters < budgetMeters ? extendConquest("tail") : false;
    noteCompletion();
    grew = grewHead || grewTail;
  }

  if (loop && head !== home) {
    // Way home: unfinished streets are cheap, streets already run this outing are dear, so the return
    // draws the other side of the loop instead of the same line backwards.
    const walkedSegments = new Set(walked.map((edge) => edge.segmentId));
    const wayHome = (costOf: (edge: DirectedEdge) => number) => {
      const back = walkCosts(graph, head, costOf).via;
      const hops: DirectedEdge[] = [];
      for (let node = home; node !== head;) {
        if (back[node] === -1) break;
        const edge = graph.edge(back[node]!);
        hops.unshift(edge);
        node = edge.from;
      }
      return hops;
    };
    let hops = wayHome((edge) => {
      if (walkedSegments.has(edge.segmentId)) return edge.lengthMeters * 3;
      return isConquestEdge(edge) ? edge.lengthMeters * 0.6 : edge.lengthMeters;
    });
    // The scenic way home may not blow the distance asked for: fall back to the direct one.
    const homeLength = hops.reduce((sum, edge) => sum + edge.lengthMeters, 0);
    if (pathMeters + homeLength > budgetMeters * 1.08) hops = wayHome((edge) => edge.lengthMeters);
    for (const hop of hops) appendEdge(hop, "head");
  }

  // Same de-duplication as `dedupe`, keeping where each junction vertex ends up.
  const coordinates: Position[] = [];
  const keptIndex: number[] = [];
  for (const point of coords) {
    const last = coordinates[coordinates.length - 1];
    if (!last || last[0] !== point[0] || last[1] !== point[1]) coordinates.push(point);
    keptIndex.push(coordinates.length - 1);
  }
  if (coordinates.length < 2) {
    return { route: emptyRoute(), walked: [] };
  }

  const maneuvers = maneuversAlong(graph, walked, coordinates, keptIndex);

  // Anchored plans keep the athlete's GPS as the true start and count the way to the nearest street node as one
  // approach jump. The line drawn begins and ends on that street: the app leads the runner to it.
  let jumpCount = 0;
  let jumpMeters = 0;
  let start = coordinates[0]!;
  if (anchor) {
    const networkEntry = coordinates[0]!;
    const approachMeters = distanceMeters(anchor, networkEntry);
    if (approachMeters >= ANCHOR_JUMP_MIN_METERS && approachMeters <= MAX_STRAIGHT_LINK_METERS) {
      jumpCount = 1;
      jumpMeters = approachMeters;
      start = anchor;
      if (loop) jumpMeters += closeOnAnchor(coordinates, anchor);
    }
  }

  const route: RunPlanRoute = {
    coordinates,
    uncoveredMeters,
    pathMeters: pathMeters + jumpMeters,
    start,
    jumpCount,
    jumpMeters,
    coversAll: completeAtMeters != null,
    completeAtMeters: completeAtMeters == null ? null : completeAtMeters + jumpMeters,
    maneuvers,
  };
  return { route, walked };
}

type OutingOptions = {
  budgetMeters: number;
  salt?: number;
  start?: Position;
  maxBridgeMeters?: number;
  loop?: boolean;
  homewardSteer?: boolean;
};
type Outing = { route: RunPlanRoute; startsFromPosition: boolean };

/** Anchored at the athlete when the start snaps onto the network, city-centred otherwise. */
function planFromStartOrCity(segments: readonly PlanStreet[], options: OutingOptions): Outing {
  const route = buildRunPlanRoute(segments, options);
  if (options.start == null) return { route, startsFromPosition: false };
  if (route.coordinates.length >= 2) {
    // No streets known between the athlete and the city: the route starts at the city's edge, not at them.
    const reached = distanceMeters(route.coordinates[0]!, options.start) <= MAX_STRAIGHT_LINK_METERS;
    return { route, startsFromPosition: reached };
  }
  return { route: buildRunPlanRoute(segments, { ...options, start: undefined }), startsFromPosition: false };
}

const finishingOptions = { salt: 0, maxBridgeMeters: FINISH_BRIDGE_METERS, homewardSteer: false };

/**
 * The outing for this budget. When it stops short of the city's last streets but the budget is enough
 * to finish them ({@link estimateFinishMeters}), the finishing walk is returned instead: a length shown
 * as "finishes the city" must actually finish it.
 */
/** Unfinished street within reach, in outings: with this much to run nearby, the rest of the city is not looked at. */
const PLENTY_NEARBY_OUTINGS = 3;

/**
 * The streets an outing from `start` can use. A loop never goes further than half its length from where it
 * starts, a one-way run than its whole length: planning a 10 km run through Paris does not need Paris.
 * The whole city when no start is given, or when there is too little left nearby to be sure of filling the run.
 */
function streetsInReach(streets: readonly PlanStreet[], options: OutingOptions): readonly PlanStreet[] {
  const { start, budgetMeters } = options;
  if (!start) return streets;
  const longest = budgetMeters * 1.1;
  const reach =
    (options.loop ? longest / 2 : longest + bridgeBudgetMeters(budgetMeters, options.maxBridgeMeters)) +
    MAX_ANCHOR_SNAP_METERS;
  // Flat-earth metres: exact enough at the scale of a run, and this looks at every point of the city.
  const metersPerLng = 111_320 * Math.cos(toRadians(start[1]!));
  const isNear = (lng: number, lat: number) =>
    Math.hypot((lng - start[0]!) * metersPerLng, (lat - start[1]!) * 111_320) <= reach;
  const near = streets.filter((street) => {
    for (let index = 0; index < street.pointCount; index++)
      if (isNear(street.lngAt(index), street.latAt(index))) return true;
    return false;
  });
  if (near.length === streets.length) return streets;
  return unfinishedMeters(near) >= PLENTY_NEARBY_OUTINGS * budgetMeters ? near : streets;
}

/** Every unfinished metre has to be run at least once: no outing shorter than this can finish the city. */
function unfinishedMeters(segments: readonly PlanStreet[]): number {
  return segments.reduce(
    (sum, segment) => (!segment.covered && isCoverageSegment(segment) ? sum + segment.lengthMeters : sum),
    0,
  );
}

export function planOuting(city: readonly PlanSegment[], options: OutingOptions): Outing {
  const streets = packStreets(city);
  const near = streetsInReach(streets, options);
  let segments = streetsAsRun(near);
  let outing = planFromStartOrCity(segments, options);
  if (near !== streets && !outing.startsFromPosition) {
    // Nothing to run from where the athlete stands: the whole city is needed to choose where to start.
    segments = streetsAsRun(streets);
    outing = planFromStartOrCity(segments, options);
  }
  // Skip the second walk when this budget cannot finish anyway (the usual case on a big city).
  if (outing.route.coversAll || options.budgetMeters < unfinishedMeters(segments)) return outing;
  const finishing = planFromStartOrCity(segments, { ...options, ...finishingOptions });
  if (finishing.route.coversAll) return finishing;
  // The walk the finish estimate measured: a budget at or above that estimate always gets it.
  const estimated = finishingOuting(streetsAsRun(streets), options.start, options.loop === true);
  const finishesWithin =
    estimated.route.completeAtMeters != null && estimated.route.completeAtMeters <= options.budgetMeters;
  return finishesWithin ? estimated : outing;
}

export type FocusedOuting = Outing & {
  /** New streets of the place asked for that the run takes. */
  focusMeters: number;
  /** The place is conquered once it is run. */
  conquersFocus: boolean;
};

/** Conquering the place is worth this many metres of new street: past it, two simple runs beat one tangled one. */
const CONQUEST_WORTH_METERS = 3_000;
/** Under this much left once nothing more fits in the place, the run ends there: the rest would be a turn round the block. */
const MIN_SECOND_LEG_METERS = 1_000;
/** How far around the place its streets may be reached through: what is further is not looked at. */
const FOCUS_MARGIN_METERS = 1_500;
/** With this little left in the place, for the length asked, a run is expected to finish it. */
const SCRAPS_SHARE = 0.25;
/** The second leg leaves from where the first ends: any further apart, they are two runs. */
const SAME_PLACE_METERS = 5;

/**
 * An outing that puts one place first (a neighbourhood, by the ids of its streets): it only goes after the streets
 * left there, then, when no more of them fit and the budget is not spent, carries on from where it stands as any other
 * outing does. With nothing left there, it is an ordinary outing (ADR 0095).
 */
export function planFocusedOuting(
  city: readonly PlanSegment[],
  options: OutingOptions,
  focus: ReadonlySet<number>,
): FocusedOuting {
  const streets = packStreets(city);
  const isLeft = (street: PlanStreet) => !street.covered && isCoverageSegment(street);
  const wanted = streets.filter((street) => focus.has(street.id));
  if (options.budgetMeters >= unfinishedMeters(streets)) {
    // Long enough to finish the city: the whole of it, the place included, is worth more than the place first.
    const everything = planOuting(streets, options);
    const focusMeters = unfinishedMeters(wanted);
    if (everything.route.coversAll) return { ...everything, focusMeters, conquersFocus: true };
  }
  if (!wanted.some(isLeft)) return { ...planOuting(streets, options), focusMeters: 0, conquersFocus: true };

  const around = streetsAround(streets, wanted, options.start).map((street) =>
    isLeft(street) && !focus.has(street.id) ? street.asCovered() : street,
  );
  const lengthOf = (list: readonly PlanStreet[]) => list.reduce((sum, street) => sum + street.lengthMeters, 0);
  const place = wanted.filter(isCoverageSegment);
  const toHold = ZONE_CONQUERED_SHARE * lengthOf(place) - lengthOf(place.filter((street) => street.covered));
  const judged = (outings: Outing[]) =>
    outings.map((outing) => {
      const taken = streetsTaken(streets, outing.route);
      const focusMeters = lengthOf(wanted.filter((street) => isLeft(street) && taken.has(street.id)));
      return { outing, taken, focusMeters, conquers: focusMeters >= toHold };
    });
  const judge = (route: RunPlanRoute) => {
    const taken = streetsTaken(streets, route);
    const isNew = (street: PlanStreet) => isLeft(street) && taken.has(street.id);
    const focusMeters = lengthOf(wanted.filter(isNew));
    return { uncoveredMeters: lengthOf(streets.filter(isNew)), focusMeters, conquersFocus: focusMeters >= toHold };
  };
  const loop = options.loop ? loopThrough(streets, options, focus) : null;
  if (loop) {
    const { uncoveredMeters, ...reached } = judge(loop.route);
    const finishing = !reached.conquersFocus && toHold <= options.budgetMeters * SCRAPS_SHARE;
    const tour = finishing ? planOuting(around, options) : null;
    if (!tour || !isTidy(tour.route) || !judge(tour.route).conquersFocus)
      return { ...loop, route: { ...loop.route, uncoveredMeters }, ...reached };
  }
  const worth = ({ outing, conquers }: { outing: Outing; conquers: boolean }) =>
    routeWorth(outing.route) + (conquers ? CONQUEST_WORTH_METERS : 0);
  const [best] = judged([planOuting(around, options), ...zigzags(around, options)]).sort((a, b) => worth(b) - worth(a));
  const { outing: first, taken, focusMeters, conquers } = best!;
  const outing: FocusedOuting = {
    ...first,
    route: {
      ...first.route,
      // New streets crossed on the way there count too, though they were not what the run was after.
      uncoveredMeters: lengthOf(streets.filter((street) => isLeft(street) && taken.has(street.id))),
      coversAll: false,
      completeAtMeters: null,
    },
    focusMeters,
    conquersFocus: conquers,
  };
  const left = options.budgetMeters - first.route.pathMeters;
  const end = first.route.coordinates.at(-1);
  if (!end || left < MIN_SECOND_LEG_METERS) return outing;

  const second = planOuting(
    streets.map((street) => (taken.has(street.id) ? street.asCovered() : street)),
    { ...options, budgetMeters: left, start: end },
  ).route;
  if (second.uncoveredMeters === 0 || distanceMeters(end, second.coordinates[0]!) > SAME_PLACE_METERS) return outing;
  return { ...outing, route: joinLegs(outing.route, second) };
}

/** One loop, no street run twice, that goes for the place first and for what is around it with the rest. */
function loopThrough(
  streets: readonly PlanStreet[],
  options: OutingOptions,
  focus: ReadonlySet<number>,
): Outing | null {
  const place = streets.filter((street) => focus.has(street.id));
  const near = streetsAround(streets, place, options.start);
  const graph = buildStreetGraph(streetsAsRun(near), DEFAULT_JOIN_TOLERANCE_METERS);
  const left = place.filter((street) => !street.covered && isCoverageSegment(street));
  const home = nearestConnectedNode(graph, options.start ?? midpoint(left[0]!));
  if (home == null) return null;
  // Pieces of a street cut at a crossing have ids of their own: the place's are read off the same streets, cut alike.
  const onlyPlace = streetsAsRun(near.map((street) => (focus.has(street.id) ? street : street.asCovered())));
  const inPlace = new Set(onlyPlace.filter((street) => !street.covered).map((street) => street.id));
  const loops = grownLoops(graph, home, options.budgetMeters, 1, inPlace);
  const choices = loops.filter((loop) => loop.meters >= options.budgetMeters * 0.7);
  const chosen = choices[Math.max(0, (options.salt ?? 0) - 1) % Math.max(1, Math.min(GROWN_FROM_EACH, choices.length))];
  const route = chosen && routeFromLoop(graph, chosen, options.start, false);
  if (!route) return null;
  const reached =
    options.start != null && distanceMeters(route.coordinates[0]!, options.start) <= MAX_STRAIGHT_LINK_METERS;
  return { route, startsFromPosition: reached };
}

/** A dead end shorter than this is left for another day by the zigzag. */
const ZIGZAG_DEAD_END_METERS = 400;
const ZIGZAG_ROUNDS = 12;

/**
 * Street after street within what is left to run, coming back at the end. Walked again without the dead ends it turned
 * back in, until none is left: a walk costs a fiftieth of a tour.
 */
function zigzags(streets: readonly PlanStreet[], options: OutingOptions): Outing[] {
  const segments = streetsAsRun(streets);
  // Every dead end first: that walk may be the only one that conquers the place.
  let skipped = new Set<number>();
  const outings: Outing[] = [];
  for (let round = 0; round < ZIGZAG_ROUNDS; round++) {
    const { route, walked } = walkPlan(segments, { ...options, homewardSteer: false }, skipped);
    const start = route.coordinates[0];
    if (!start) break;
    const reached = options.start != null && distanceMeters(start, options.start) <= MAX_STRAIGHT_LINK_METERS;
    outings.push({ route, startsFromPosition: reached });
    const deadEnds = turnedBackIn(walked);
    if (deadEnds.size === 0) break;
    skipped = new Set([...skipped, ...deadEnds, ...(round === 0 ? shortDeadEndStreets(segments, options) : [])]);
  }
  return outings;
}

/** A half-turn is worth this many metres of new street: runners would rather have a shorter run than ten of them. */
const HALF_TURN_COST_METERS = 150;

/** Unfinished streets of the dead ends a walk goes into and straight back out of. */
function turnedBackIn(walked: readonly DirectedEdge[]): Set<number> {
  const streets = new Set<number>();
  for (let turn = 0; turn + 1 < walked.length; turn++) {
    let meters = 0;
    for (let reach = 0; turn - reach >= 0 && turn + 1 + reach < walked.length; reach++) {
      const edge = walked[turn - reach]!;
      if (edge.segmentId !== walked[turn + 1 + reach]!.segmentId) break;
      meters += edge.lengthMeters;
      if (meters > ZIGZAG_DEAD_END_METERS) break;
      if (isConquestEdge(edge)) streets.add(edge.segmentId);
    }
  }
  return streets;
}

/** New streets of the place, minus what is run twice, each half-turn and each junction passed again counted against them. */
function routeWorth(route: RunPlanRoute): number {
  const halfTurns = route.maneuvers.filter((maneuver) => maneuver.type === "u-turn").length;
  return (
    route.uncoveredMeters -
    repeatedMeters(route) -
    halfTurns * HALF_TURN_COST_METERS -
    junctionsPassedAgain(route) * CROSSING_COST_METERS
  );
}

/** Times a route comes back to a junction it has already been through; 0 for a plain loop. */
export function junctionsPassedAgain({ coordinates }: Pick<RunPlanRoute, "coordinates">): number {
  const passes = new Map<string, { times: number; ways: Set<string> }>();
  const passAt = (key: string) => {
    const pass = passes.get(key) ?? { times: 0, ways: new Set<string>() };
    passes.set(key, pass);
    return pass;
  };
  const keys = coordinates.map((point) => point.join()).filter((key, index, all) => key !== all[index - 1]);
  for (let index = 1; index < keys.length; index++) {
    const [from, to] = [keys[index - 1]!, keys[index]!];
    passAt(from).ways.add(to);
    passAt(to).ways.add(from);
    passAt(to).times++;
  }
  let again = 0;
  // Two ways only is a bend of a street run both ways, already counted as run twice.
  for (const { times, ways } of passes.values()) if (ways.size > 2) again += Math.max(0, times - 1);
  return again;
}

/** Hardly a street run twice, and no more than a turn back or two. */
function isTidy(route: RunPlanRoute): boolean {
  const turnsBack = route.maneuvers.filter((maneuver) => maneuver.type === "u-turn").length;
  return turnsBack <= 2 && repeatedMeters(route) <= 0.05 * route.pathMeters;
}

function repeatedMeters({ coordinates }: RunPlanRoute): number {
  const seen = new Set<string>();
  let meters = 0;
  for (let index = 1; index < coordinates.length; index++) {
    const [from, to] = [coordinates[index - 1]!, coordinates[index]!];
    const step = [from.join(), to.join()].sort().join(" ");
    if (seen.has(step)) meters += distanceMeters(from, to);
    seen.add(step);
  }
  return meters;
}

/** The streets within reach of the place, and of the way there from the start. */
function streetsAround(streets: readonly PlanStreet[], place: readonly PlanStreet[], start?: Position) {
  const points = [...place.map(midpoint), ...(start ? [start] : [])];
  const margin = FOCUS_MARGIN_METERS / 111_320;
  const lat = points.map((point) => point[1]!);
  const lng = points.map((point) => point[0]!);
  const [south, north] = [Math.min(...lat) - margin, Math.max(...lat) + margin];
  const lngMargin = margin / Math.cos(toRadians(south));
  const [west, east] = [Math.min(...lng) - lngMargin, Math.max(...lng) + lngMargin];
  return streets.filter((street) => {
    const [x, y] = midpoint(street) as [number, number];
    return x >= west && x <= east && y >= south && y <= north;
  });
}

/** Ids of the streets a route runs from end to end, and of the carriageways that run alongside them. */
function streetsTaken(streets: readonly PlanStreet[], route: RunPlanRoute): Set<number> {
  const keyOf = ([lng, lat]: Position) => `${Math.round(lng! * 1e6)},${Math.round(lat! * 1e6)}`;
  const steps = new Set<string>();
  const keys = route.coordinates.map(keyOf);
  for (let index = 1; index < keys.length; index++) {
    steps.add(`${keys[index - 1]} ${keys[index]}`);
    steps.add(`${keys[index]} ${keys[index - 1]}`);
  }
  const taken = new Set<number>();
  const twins = twinSegments(streets);
  for (const street of streets) {
    const points = street.coordinates.map(keyOf);
    if (points.length < 2 || !points.every((key, index) => index === 0 || steps.has(`${points[index - 1]} ${key}`)))
      continue;
    taken.add(street.id);
    for (const twin of twins.get(street.id) ?? []) taken.add(twin.id);
  }
  return taken;
}

/** One route out of two, the second leaving from where the first ends. */
function joinLegs(first: RunPlanRoute, second: RunPlanRoute): RunPlanRoute {
  const shift = first.coordinates.length - 1;
  return {
    ...first,
    coordinates: [...first.coordinates, ...second.coordinates.slice(1)],
    uncoveredMeters: first.uncoveredMeters + second.uncoveredMeters,
    pathMeters: first.pathMeters + second.pathMeters,
    coversAll: second.coversAll,
    completeAtMeters: second.completeAtMeters == null ? null : first.pathMeters + second.completeAtMeters,
    maneuvers: [
      // No arrival halfway.
      ...first.maneuvers.filter((maneuver) => maneuver.type !== "arrive"),
      ...second.maneuvers.map((maneuver) => ({ ...maneuver, index: maneuver.index + shift })),
    ],
  };
}

/** The walk that finishes the city, as {@link estimateFinishMeters} measures it. */
function finishingOuting(segments: readonly PlanStreet[], start: Position | undefined, loop: boolean): Outing {
  // The loop planner's own finishing loop, when it has one: the same loop any budget above it gets.
  const roundTrip = planFromStartOrCity(segments, { budgetMeters: MAX_FINISH_BUDGET_METERS, start, loop: true });
  const finishesFirst = roundTrip.route.coversAll ? roundTrip : null;
  if (loop && finishesFirst) return finishesFirst;
  const walk = planFromStartOrCity(segments, {
    budgetMeters: MAX_FINISH_BUDGET_METERS,
    start,
    loop,
    ...finishingOptions,
  });
  // A loop is a one-way walk too: a runner who may end anywhere gets it when it finishes sooner.
  const shorter = finishesFirst && (walk.route.completeAtMeters ?? Infinity) > finishesFirst.route.completeAtMeters!;
  return shorter ? finishesFirst : walk;
}

/**
 * Outing length that runs every unfinished street of the city from this start; 0 when nothing is left,
 * null when it takes more than {@link MAX_FINISH_BUDGET_METERS} or some streets are unreachable on foot.
 * {@link planOuting} falls back to this same walk, so any budget at or above it finishes.
 */
export function estimateFinishMeters(streets: readonly PlanSegment[], start?: Position, loop = false): number | null {
  const segments = streetsAsRun(streets);
  const unfinished = unfinishedMeters(segments);
  if (unfinished === 0) return 0;
  if (unfinished > MAX_FINISH_BUDGET_METERS) return null;
  return finishingOuting(segments, start, loop).route.completeAtMeters;
}

export function runPlanRouteToGeoJson(
  route: RunPlanRoute,
  areaId: number,
): FeatureCollection<LineString, { areaId: number; kind: "route" }> {
  if (route.coordinates.length >= 2) {
    const feature: Feature<LineString, { areaId: number; kind: "route" }> = {
      type: "Feature",
      geometry: { type: "LineString", coordinates: route.coordinates },
      properties: { areaId, kind: "route" },
    };
    return { type: "FeatureCollection", features: [feature] };
  }
  return { type: "FeatureCollection", features: [] };
}
