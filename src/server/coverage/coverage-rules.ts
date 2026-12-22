/** Parameters of the street coverage model; rationale in docs/adr/0008, 0012, and 0013. */
export type CoverageRules = {
  /** Streets are split into equal pieces no longer than this. */
  maxSegmentMeters: number;
  /** A run "touches" the parts of a segment within this distance of its trace. */
  matchDistanceMeters: number;
  /**
   * Share of a segment's length that must be touched for full credit and for the
   * hard (map) covered set. Below this, soft credit ramps from `softCreditFloor`.
   */
  minCoveredShare: number;
  /**
   * Minimum touched share to earn any partial credit. Below this the segment is ignored
   * (keeps pure glancing contacts out). Between floor and `minCoveredShare`, credit is linear.
   */
  softCreditFloor: number;
};

// A perpendicular crossing touches 2 × 20 m of a ~50 m segment (≈ 0.8): the 0.85 share keeps
// crossings out of the hard set while a run along the street, even on the far sidewalk, touches
// the whole segment. Soft floor (0.5) lets near-miss along-street contact earn partial %.
export const COVERAGE_RULES: CoverageRules = {
  maxSegmentMeters: 50,
  matchDistanceMeters: 20,
  minCoveredShare: 0.85,
  softCreditFloor: 0.5,
};

/**
 * What a person can run in one activity. Faster on average than any runner over a whole outing (the marathon record
 * is about 5.9 m/s) or longer than an ultra is not a run: it opens no city (ADR 0030) and earns no street (ADR 0048).
 * Replayed on 1,495 real activities on 2026-12-10: the fastest is 5.29 m/s, the longest 43 km.
 */
export const PLAUSIBLE_RUN = { maxSpeedMps: 7, maxMeters: 200_000 } as const;

/**
 * How a trace's distance to the streets is measured (ADR 0051): only points within `nearMeters` of a street count,
 * so a stretch through a park does not blur the figure, and fewer than `minPoints` of them say nothing.
 */
export const STREET_OFFSET = { nearMeters: 30, minPoints: 20 } as const;

/** OpenStreetMap `highway` values counted toward city coverage %. */
export const RUNNABLE_HIGHWAY_TYPES = [
  "primary",
  "secondary",
  "tertiary",
  "unclassified",
  "residential",
  "living_street",
  "pedestrian",
] as const;

/**
 * Links left out of the first imports (ADR 0100): farm tracks, and `road`, a way whose type nobody has filled in yet.
 * One such bridge missing over a motorway turned a loop into kilometres there and back.
 */
export const COUNTRY_CONNECTOR_HIGHWAY_TYPES = ["track", "road"] as const;

/**
 * Links imported for navigation only — they bridge run plans without
 * entering the coverage denominator or matching.
 */
export const NAVIGATION_CONNECTOR_HIGHWAY_TYPES = [
  "footway",
  "path",
  "steps",
  ...COUNTRY_CONNECTOR_HIGHWAY_TYPES,
] as const;

/** Highways fetched from Overpass for planning + coverage. */
export const PLAN_HIGHWAY_TYPES = [...RUNNABLE_HIGHWAY_TYPES, ...NAVIGATION_CONNECTOR_HIGHWAY_TYPES] as const;

const RUNNABLE_SET = new Set<string>(RUNNABLE_HIGHWAY_TYPES);

export function countsForCoverage(highway: string): boolean {
  return RUNNABLE_SET.has(highway);
}
