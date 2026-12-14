import { describe, expect, it } from "vitest";

import { recordedRunExternalId, recordedRunExternalIdIn } from "./recorded-run-id";

describe("recordedRunExternalIdIn", () => {
  it("finds the id of a run recorded in the app, with or without an extension", () => {
    const id = recordedRunExternalId("3f1c9a2b-77");
    expect(recordedRunExternalIdIn(id)).toBe(id);
    expect(recordedRunExternalIdIn(`${id}.gpx`)).toBe(id);
  });

  it("ignores runs from a watch or none at all", () => {
    expect(recordedRunExternalIdIn("garmin_push_123")).toBeNull();
    expect(recordedRunExternalIdIn(null)).toBeNull();
  });
});
