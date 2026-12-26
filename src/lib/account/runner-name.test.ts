import { describe, expect, it } from "vitest";

import { parseRunnerName } from "./runner-name";

describe("parseRunnerName", () => {
  it.each(["Léa", "Jean-Baptiste O'Neil", "Thomas M.", "coureur_93", "Ольга", "Deputel", "Nazim", "Negroni"])(
    "keeps %s",
    (name) => {
      expect(parseRunnerName(name)).toBe(name);
    },
  );

  it("trims and folds spaces", () => {
    expect(parseRunnerName("  Ada   L.\n")).toBe("Ada L.");
  });

  it.each(["", "A", "a".repeat(21), "93", "Ada 🏃", "<b>Ada</b>", "Ada\u202Eevil"])("refuses %j", (name) => {
    expect(parseRunnerName(name)).toBeNull();
  });

  it.each(["Connard", "c0nn4rd", "f.u.c.k", "Sale pute", "Enculé", "Cityfil Team", "Admin", "nazi"])(
    "refuses %s",
    (name) => {
      expect(parseRunnerName(name)).toBeNull();
    },
  );
});
