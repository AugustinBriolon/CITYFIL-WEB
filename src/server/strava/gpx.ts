export type RecordedPoint = {
  lat: number;
  lng: number;
  /** Epoch milliseconds. */
  time: number;
  /** Meters above sea level, when the device reported it. */
  altitude?: number | null;
  /** Beats per minute, when a sensor was connected. Only ever written into the GPX: Cityfil does not store it. */
  heartRate?: number | null;
};

export type RecordedRun = {
  name: string;
  /** One segment per stretch between pauses; Strava excludes the gaps from moving time. */
  segments: RecordedPoint[][];
};

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (char) => `&#${char.charCodeAt(0)};`);
}

function trackPoint({ lat, lng, time, altitude, heartRate }: RecordedPoint): string {
  const elevation = altitude != null && Number.isFinite(altitude) ? `<ele>${altitude.toFixed(1)}</ele>` : "";
  // Garmin's extension: the one Strava reads heart rate from in a GPX file.
  const heart =
    heartRate != null
      ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${heartRate}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>`
      : "";
  return `<trkpt lat="${lat.toFixed(7)}" lon="${lng.toFixed(7)}">${elevation}<time>${new Date(time).toISOString()}</time>${heart}</trkpt>`;
}

/** GPX 1.1 document Strava's upload endpoint accepts for a recorded run. */
export function buildRunGpx({ name, segments }: RecordedRun): string {
  const tracks = segments
    .filter((segment) => segment.length > 0)
    .map((segment) => `<trkseg>${segment.map(trackPoint).join("")}</trkseg>`)
    .join("");
  const startedAt = segments.flat()[0]?.time;
  const metadata = startedAt != null ? `<metadata><time>${new Date(startedAt).toISOString()}</time></metadata>` : "";

  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<gpx version="1.1" creator="Cityfil" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">` +
    metadata +
    `<trk><name>${escapeXml(name)}</name><type>running</type>${tracks}</trk>` +
    `</gpx>`
  );
}

/** GPX 1.1 track of a planned route, without times: for a watch, Strava or Komoot to follow. */
export function buildRouteGpx(name: string, coordinates: readonly [number, number][]): string {
  const points = coordinates.map(([lng, lat]) => `<trkpt lat="${lat.toFixed(7)}" lon="${lng.toFixed(7)}"/>`).join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<gpx version="1.1" creator="Cityfil" xmlns="http://www.topografix.com/GPX/1/1">` +
    `<trk><name>${escapeXml(name)}</name><type>running</type><trkseg>${points}</trkseg></trk>` +
    `</gpx>`
  );
}
