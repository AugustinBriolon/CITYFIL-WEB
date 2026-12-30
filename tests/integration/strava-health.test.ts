import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createStravaHealthRepository } from "@/server/repositories/strava-health-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const health = createStravaHealthRepository(testDatabase.database);

beforeEach(() => testDatabase.reset());
afterAll(() => testDatabase.close());

async function link(athleteId: number, linkedAt: string, { synced = true, denied = false } = {}) {
  const [user] = await testDatabase.database.execute<{ id: string }>(
    sql`INSERT INTO users (display_name) VALUES ('Ada') RETURNING id`,
  );
  await testDatabase.database.execute(sql`
    INSERT INTO strava_accounts (athlete_id, user_id, access_token_encrypted, refresh_token_encrypted, token_expires_at,
      last_synced_at, activity_access_denied_at, created_at)
    VALUES (${athleteId}, ${user!.id}, 'a', 'r', now(), ${synced ? linkedAt : null}::timestamptz,
      ${denied ? linkedAt : null}::timestamptz, ${linkedAt}::timestamptz)
  `);
  return user!.id;
}

const run = (id: number, userId: string, startedAt: string, arrivedAt: string, source = "strava") =>
  testDatabase.database.execute(sql`
    INSERT INTO activities (strava_activity_id, user_id, name, sport_type, start_date, distance_meters,
      moving_time_seconds, elevation_gain_meters, summary_polyline, source, created_at)
    VALUES (${id}, ${userId}, 'Run', 'Run', ${startedAt}::timestamptz, 5000, 1500, 0, '', ${source},
      ${arrivedAt}::timestamptz)
  `);

describe("Strava health (ADR 0108)", () => {
  it("reads nothing from an empty database", async () => {
    expect(await health.read(new Date())).toEqual({
      lastPromptRunAt: null,
      firstLinkedAt: null,
      stuckImports: 0,
      latestRunnerId: null,
    });
  });

  it("dates sync by runs that came by themselves: not the history, a late catch-up, or a run of the app", async () => {
    const ada = await link(1, "2026-12-01T00:00:00Z");
    await run(1, ada, "2026-11-30T20:00:00Z", "2026-12-01T00:01:00Z");
    await run(2, ada, "2026-12-02T08:00:00Z", "2026-12-02T10:00:00Z");
    await run(3, ada, "2026-12-05T08:00:00Z", "2026-12-09T10:00:00Z");
    await run(-1, ada, "2026-12-08T08:00:00Z", "2026-12-08T09:00:00Z", "cityfil");

    expect(await health.read(new Date("2026-12-10T00:00:00Z"))).toEqual({
      lastPromptRunAt: new Date("2026-12-02T08:00:00Z"),
      firstLinkedAt: new Date("2026-12-01T00:00:00Z"),
      stuckImports: 0,
      latestRunnerId: ada,
    });
  });

  it("counts first imports that never ended, past the delay, without those who refused access", async () => {
    await link(1, "2026-12-01T00:00:00Z", { synced: false });
    await link(2, "2026-12-01T00:00:00Z", { synced: false, denied: true });
    await link(3, "2026-12-09T23:30:00Z", { synced: false });

    expect((await health.read(new Date("2026-12-09T23:00:00Z"))).stuckImports).toBe(1);
  });
});
