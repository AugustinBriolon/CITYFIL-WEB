import type { Position } from "geojson";

import type { LngLatBounds } from "@/lib/runs/run-geojson";

/**
 * The box around these positions; null without any. One pass, never `Math.min(...positions)`: a runner's whole history
 * is over a hundred thousand points, more arguments than a call can take.
 */
export function boundsOfPositions(positions: readonly Position[]): LngLatBounds | null {
  if (positions.length === 0) return null;
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [longitude, latitude] of positions as readonly [number, number][]) {
    if (longitude < west) west = longitude;
    if (longitude > east) east = longitude;
    if (latitude < south) south = latitude;
    if (latitude > north) north = latitude;
  }
  return [
    [west, south],
    [east, north],
  ];
}
