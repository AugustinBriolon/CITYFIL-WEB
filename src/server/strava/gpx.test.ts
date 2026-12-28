import { describe, expect, it } from "vitest";

import { buildRouteGpx, buildRunGpx } from "./gpx";

const START = Date.UTC(2026, 9, 2, 7, 0, 0);

describe("buildRunGpx", () => {
  it("writes one track segment per stretch between pauses", () => {
    const gpx = buildRunGpx({
      name: "Morning conquest",
      segments: [
        [
          { lat: 48.1, lng: -1.6, time: START },
          { lat: 48.1001, lng: -1.6001, time: START + 5_000 },
        ],
        [{ lat: 48.2, lng: -1.7, time: START + 60_000, altitude: 42.26 }],
      ],
    });

    expect(gpx.match(/<trkseg>/g)).toHaveLength(2);
    expect(gpx).toContain('<trkpt lat="48.1000000" lon="-1.6000000"><time>2026-10-02T07:00:00.000Z</time></trkpt>');
    expect(gpx).toContain("<ele>42.3</ele>");
    expect(gpx).toContain("<metadata><time>2026-10-02T07:00:00.000Z</time></metadata>");
  });

  it("writes heart rate the way Strava reads it, only on the points that have one", () => {
    const gpx = buildRunGpx({
      name: "Run",
      segments: [
        [
          { lat: 1, lng: 2, time: START, heartRate: 152 },
          { lat: 1, lng: 2, time: START + 1_000, heartRate: null },
        ],
      ],
    });

    expect(gpx).toContain('xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"');
    expect(gpx.match(/<gpxtpx:hr>/g)).toHaveLength(1);
    expect(gpx).toContain(
      "</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>152</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>",
    );
  });

  it("escapes the run name and skips empty segments", () => {
    const gpx = buildRunGpx({ name: `Rennes <run> & "fun"`, segments: [[], [{ lat: 1, lng: 2, time: START }]] });

    expect(gpx).toContain("<name>Rennes &#60;run&#62; &#38; &#34;fun&#34;</name>");
    expect(gpx.match(/<trkseg>/g)).toHaveLength(1);
  });
});

describe("buildRouteGpx", () => {
  it("writes a timeless track a watch can follow, with the name escaped", () => {
    const gpx = buildRouteGpx("Boucle <10 km> à Colombes", [
      [2.25, 48.92],
      [2.251, 48.921],
    ]);
    expect(gpx).toContain("<name>Boucle &#60;10 km&#62; à Colombes</name>");
    expect(gpx).toContain('<trkpt lat="48.9200000" lon="2.2500000"/><trkpt lat="48.9210000" lon="2.2510000"/>');
    expect(gpx).not.toContain("<time>");
  });
});
