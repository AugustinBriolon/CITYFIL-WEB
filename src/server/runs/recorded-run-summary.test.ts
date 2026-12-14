import polyline from "@mapbox/polyline";
import { describe, expect, it } from "vitest";

import { summarizeRecordedRun } from "./recorded-run-summary";

const START = Date.UTC(2026, 11, 14, 7, 0, 0);
// 0.001° of latitude is about 111.2 m.
const point = (index: number, time: number, altitude: number | null = null) => ({
  lat: 48.9 + index * 0.001,
  lng: 2.25,
  time,
  altitude,
});

describe("summarizeRecordedRun", () => {
  it("measures distance and moving time inside each segment, not across a pause", () => {
    const summary = summarizeRecordedRun([
      [point(0, START), point(1, START + 30_000)],
      [point(5, START + 600_000), point(6, START + 630_000)],
    ]);

    expect(summary.startDate).toEqual(new Date(START));
    expect(summary.distanceMeters).toBeCloseTo(222.4, 0);
    expect(summary.movingTimeSeconds).toBe(60);
    expect(polyline.decode(summary.polyline)).toHaveLength(4);
  });

  it("counts climbs past GPS noise only", () => {
    const altitudes = [30, 31, 29, 30, 31, 40, 38, 45];
    const summary = summarizeRecordedRun([altitudes.map((altitude, index) => point(index, START + index, altitude))]);

    // From the low of 29 up to 40 (+11), then from 38 up to 45 (+7); the 1-2 m wobble is ignored.
    expect(summary.elevationGainMeters).toBe(18);
  });

  it("gives no climb when the device reported no altitude", () => {
    expect(summarizeRecordedRun([[point(0, START), point(1, START + 1)]]).elevationGainMeters).toBe(0);
  });
});
