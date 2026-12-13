import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createStoreTapRepository } from "@/server/repositories/store-tap-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const storeTaps = createStoreTapRepository(testDatabase.database);

beforeEach(() => testDatabase.reset());
afterAll(() => testDatabase.close());

describe("store taps (ADR 0061)", () => {
  it("keeps one counter per day, page and language, even when taps arrive together", async () => {
    const monday = new Date("2026-12-14T10:00:00Z");
    const tuesday = new Date("2026-12-15T00:30:00Z");

    await Promise.all(Array.from({ length: 5 }, () => storeTaps.count({ source: "city", locale: "fr" }, monday)));
    await storeTaps.count({ source: "city", locale: "en" }, monday);
    await storeTaps.count({ source: "landing", locale: "fr" }, monday);
    await storeTaps.count({ source: "city", locale: "fr" }, tuesday);

    const rows = await testDatabase.database.execute<{ day: string; source: string; locale: string; taps: number }>(
      sql`SELECT day::text AS day, source, locale, taps FROM store_taps ORDER BY day, source, locale`,
    );
    expect([...rows]).toEqual([
      { day: "2026-12-14", source: "city", locale: "en", taps: 1 },
      { day: "2026-12-14", source: "city", locale: "fr", taps: 5 },
      { day: "2026-12-14", source: "landing", locale: "fr", taps: 1 },
      { day: "2026-12-15", source: "city", locale: "fr", taps: 1 },
    ]);
  });
});
