import type { Position } from "geojson";

/** Street piece used to assemble a continuous run plan. */
export type PlanSegment = {
  id: number;
  coordinates: Position[];
  lengthMeters: number;
  /** Already run by the athlete (runnable streets) — also true for navigation connectors. */
  covered: boolean;
  /**
   * False for pedestrian connectors (`footway` / `path` / `steps`) that bridge pockets
   * without counting toward city coverage %. Defaults to true when omitted.
   */
  countsForCoverage?: boolean;
  /** OSM street name, spoken in turn instructions. */
  name?: string | null;
};

/** The points of many streets, one after the other in a single column: lng, lat, lng, lat... */
export class PointColumn {
  private values: Float64Array;
  private length = 0;

  constructor(expectedPoints = 1024) {
    this.values = new Float64Array(Math.max(1, expectedPoints) * 2);
  }

  /** Adds a point; returns its place. */
  add(lng: number, lat: number): number {
    if (this.length === this.values.length) {
      const grown = new Float64Array(this.values.length * 2);
      grown.set(this.values);
      this.values = grown;
    }
    this.values[this.length] = lng;
    this.values[this.length + 1] = lat;
    this.length += 2;
    return this.length / 2 - 1;
  }

  lng(place: number): number {
    return this.values[place * 2]!;
  }

  lat(place: number): number {
    return this.values[place * 2 + 1]!;
  }
}

/**
 * A {@link PlanSegment} whose points stay in a {@link PointColumn} shared by the whole city: an array per point
 * was most of the memory of a plan (ADR 0071). `coordinates` draws them on demand.
 */
export class PlanStreet implements PlanSegment {
  constructor(
    readonly id: number,
    private readonly points: PointColumn,
    private readonly first: number,
    readonly pointCount: number,
    readonly lengthMeters: number,
    readonly covered: boolean,
    readonly countsForCoverage: boolean,
    readonly name: string | null,
  ) {}

  get coordinates(): Position[] {
    return Array.from({ length: this.pointCount }, (_, index) => this.pointAt(index));
  }

  pointAt(index: number): Position {
    return [this.lngAt(index), this.latAt(index)];
  }

  lngAt(index: number): number {
    return this.points.lng(this.first + index);
  }

  latAt(index: number): number {
    return this.points.lat(this.first + index);
  }

  /** The part of the street from one of its points to another, as a street of its own. */
  piece(id: number, from: number, to: number, lengthMeters: number): PlanStreet {
    const { points, first, covered, countsForCoverage, name } = this;
    return new PlanStreet(id, points, first + from, to - from + 1, lengthMeters, covered, countsForCoverage, name);
  }

  asCovered(): PlanStreet {
    const { id, points, first, pointCount, lengthMeters, countsForCoverage, name } = this;
    return new PlanStreet(id, points, first, pointCount, lengthMeters, true, countsForCoverage, name);
  }
}

const packed = new WeakMap<readonly PlanSegment[], readonly PlanStreet[]>();

/** The same streets with their points in one column; streets already kept that way are handed back as they are. */
export function packStreets(segments: readonly PlanSegment[]): readonly PlanStreet[] {
  if (segments.every((segment) => segment instanceof PlanStreet)) return segments;
  let streets = packed.get(segments);
  if (!streets) {
    const points = new PointColumn(segments.length * 4);
    streets = segments.map((segment) => {
      const places = segment.coordinates.map(([lng, lat]) => points.add(lng!, lat!));
      const { id, lengthMeters, covered, countsForCoverage = true, name = null } = segment;
      return new PlanStreet(id, points, places[0] ?? 0, places.length, lengthMeters, covered, countsForCoverage, name);
    });
    packed.set(segments, streets);
  }
  return streets;
}
