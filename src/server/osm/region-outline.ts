import type { TileBox } from "@/server/repositories/area-repository";

/** A ring of [longitude, latitude] positions; holes are rings like any other under the even-odd rule. */
export type Outline = [number, number][][];

/** Reads an Osmosis polygon file, the outline Geofabrik publishes beside each extract. */
export function parsePolyFile(text: string): Outline {
  const rings: Outline = [];
  let ring: [number, number][] | null = null;
  for (const line of text.split("\n").slice(1)) {
    const words = line.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    if (words[0] === "END") {
      if (ring) rings.push(ring);
      ring = null;
    } else if (ring) {
      ring.push([Number(words[0]), Number(words[1])]);
    } else {
      ring = [];
    }
  }
  return rings;
}

function contains(outline: Outline, [x, y]: [number, number]): boolean {
  let inside = false;
  for (const ring of outline) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Whether the segment from a to b meets the box (Liang–Barsky). */
function crossesBox([ax, ay]: [number, number], [bx, by]: [number, number], box: TileBox): boolean {
  let enter = 0;
  let leave = 1;
  const dx = bx - ax;
  const dy = by - ay;
  for (const [p, q] of [
    [-dx, ax - box.west],
    [dx, box.east - ax],
    [-dy, ay - box.south],
    [dy, box.north - ay],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else if (p < 0) enter = Math.max(enter, q / p);
    else leave = Math.min(leave, q / p);
    if (enter > leave) return false;
  }
  return true;
}

/**
 * A cell wholly inside the region: an extract holds every way that enters the region, but not a way that only
 * crosses the part of a border cell outside it. Such a cell would lose streets, so it is not built (ADR 0087).
 */
export function boxInsideOutline(box: TileBox, outline: Outline): boolean {
  const corners: [number, number][] = [
    [box.west, box.south],
    [box.east, box.south],
    [box.east, box.north],
    [box.west, box.north],
  ];
  if (!corners.every((corner) => contains(outline, corner))) return false;
  return !outline.some((ring) => ring.some((point, i) => crossesBox(point, ring[(i + 1) % ring.length]!, box)));
}
