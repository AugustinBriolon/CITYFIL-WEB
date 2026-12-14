import polyline from "@mapbox/polyline";

import type { RecordedPoint } from "@/server/strava/gpx";

const EARTH_RADIUS_METERS = 6_371_008.8;
/** GPS altitude wanders a few metres at rest: a climb counts only once it exceeds this. */
const CLIMB_THRESHOLD_METERS = 3;

export type RecordedRunSummary = {
  startDate: Date;
  distanceMeters: number;
  movingTimeSeconds: number;
  elevationGainMeters: number;
  /** Every point, encoded like Strava's polylines (precision 5). */
  polyline: string;
};

function haversineMeters(from: RecordedPoint, to: RecordedPoint): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(to.lat - from.lat);
  const dLng = radians(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

function elevationGain(points: RecordedPoint[]): number {
  let gain = 0;
  let low: number | null = null;
  for (const { altitude } of points) {
    if (altitude == null) continue;
    if (low == null || altitude < low) low = altitude;
    else if (altitude - low > CLIMB_THRESHOLD_METERS) {
      gain += altitude - low;
      low = altitude;
    }
  }
  return gain;
}

/**
 * The figures Strava would have computed for a run recorded in the app: distance and moving time within each
 * segment (pauses excluded, as in the GPX sent to Strava), and the climb past GPS noise.
 */
export function summarizeRecordedRun(segments: RecordedPoint[][]): RecordedRunSummary {
  const stretches = segments.filter((segment) => segment.length > 0);
  const points = stretches.flat();
  let distanceMeters = 0;
  let movingMilliseconds = 0;
  for (const segment of stretches) {
    for (let index = 1; index < segment.length; index++) {
      distanceMeters += haversineMeters(segment[index - 1]!, segment[index]!);
    }
    movingMilliseconds += segment[segment.length - 1]!.time - segment[0]!.time;
  }
  return {
    startDate: new Date(points[0]!.time),
    distanceMeters,
    movingTimeSeconds: Math.round(movingMilliseconds / 1000),
    elevationGainMeters: elevationGain(points),
    polyline: polyline.encode(points.map(({ lat, lng }) => [lat, lng])),
  };
}
