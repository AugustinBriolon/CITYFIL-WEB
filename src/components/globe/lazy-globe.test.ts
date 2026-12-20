import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/** Files allowed to import the globe directly: themselves loaded in the browser only. */
const BROWSER_ONLY = ["src/components/globe/", "src/components/login/login-globe.tsx"];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("the globe on the server", () => {
  it("is only ever imported through lazy-globe, so MapLibre stays out of the Worker's startup", () => {
    const direct = sourceFiles("src")
      .filter((file) => !BROWSER_ONLY.some((allowed) => file.startsWith(allowed)))
      .filter((file) => /from "@\/components\/globe\/(?!lazy-globe")/.test(readFileSync(file, "utf8")));
    expect(direct).toEqual([]);
  });
});
