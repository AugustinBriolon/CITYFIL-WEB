import type { Position } from "geojson";

import { distanceMeters } from "@/lib/coverage/run-plan-route";

/** How hilly a loop is, in whole metres. */
export type RouteClimb = { climbMeters: number; lowestMeters: number; highestMeters: number };

/** Close enough to catch a street's ramp; a 15 km loop is then about 300 points. */
const SAMPLE_EVERY_METERS = 50;
/** A rise smaller than this is the height model's own noise (a kerb, a bridge, a bank), not a climb. */
const NOISE_METERS = 3;

/** Points along a line, evenly spaced, both ends included. */
export function sampleLine(line: readonly Position[], everyMeters = SAMPLE_EVERY_METERS): Position[] {
  const samples: Position[] = line.length > 0 ? [line[0]!] : [];
  let toNext = everyMeters;
  for (let index = 1; index < line.length; index++) {
    const [from, to] = [line[index - 1]!, line[index]!];
    const length = distanceMeters(from, to);
    let at = toNext;
    for (; at < length; at += everyMeters) {
      const share = at / length;
      samples.push([from[0]! + (to[0]! - from[0]!) * share, from[1]! + (to[1]! - from[1]!) * share]);
    }
    toNext = at - length;
  }
  if (line.length > 1) samples.push(line.at(-1)!);
  return samples;
}

/** Metres climbed along a series of heights, counting only rises that stand out of the noise. */
export function climbOf(heights: readonly number[]): RouteClimb {
  let climb = 0;
  let [low, high] = [heights[0]!, heights[0]!];
  for (const height of heights) {
    if (height > high) high = height;
    else if (high - height >= NOISE_METERS || height < low) {
      // The rise is over: keep it if it was one, and start again from here.
      if (high - low >= NOISE_METERS) climb += high - low;
      [low, high] = [height, height];
    }
  }
  if (high - low >= NOISE_METERS) climb += high - low;
  return {
    climbMeters: Math.round(climb),
    lowestMeters: Math.round(Math.min(...heights)),
    highestMeters: Math.round(Math.max(...heights)),
  };
}

const FLAT_METERS_PER_KM = 6;
const ROLLING_METERS_PER_KM = 15;

export function terrainOf(climbMeters: number, pathMeters: number): "flat" | "rolling" | "hilly" {
  const perKilometre = climbMeters / (pathMeters / 1000);
  if (perKilometre < FLAT_METERS_PER_KM) return "flat";
  return perKilometre < ROLLING_METERS_PER_KM ? "rolling" : "hilly";
}
