import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { BULK_IMPORT_PRIORITY, BULK_IMPORTS_PER_DAY } from "@/lib/cities/bulk-import";
import {
  createCityImportQueueRepository,
  MAX_CONCURRENT_IMPORTS,
} from "@/server/repositories/city-import-queue-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { createUserCityRepository } from "@/server/repositories/user-city-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const { database } = testDatabase;
const accounts = createStravaAccountRepository(database);
const userCities = createUserCityRepository(database);
const importQueue = createCityImportQueueRepository(database);

const cities = [
  { osmRelationId: 1, name: "Small", priority: 1 },
  { osmRelationId: 2, name: "Busy", priority: 9 },
  { osmRelationId: 3, name: "Middle", priority: 5 },
];

async function runnerWith(linked: typeof cities) {
  const user = await accounts.createWithUser(
    { displayName: "Ada", avatarUrl: null },
    { athleteId: "42", accessTokenEncrypted: "a", refreshTokenEncrypted: "r", tokenExpiresAt: new Date() },
  );
  await userCities.upsertMany(user.id, linked);
  return user;
}

describe("city import queue limits", () => {
  beforeEach(() => testDatabase.reset());
  afterAll(() => testDatabase.close());

  it("queues the busiest cities first, no more than the limit", async () => {
    await expect(importQueue.enqueueMissing(cities, 2)).resolves.toBe(2);
    const queued = await database.$client`SELECT osm_relation_id::int AS id FROM city_import_queue ORDER BY id`;
    expect(queued.map((row) => row.id)).toEqual([2, 3]);
  });

  it("queues every missing city without a limit, and none with a limit of zero", async () => {
    await expect(importQueue.enqueueMissing(cities, 0)).resolves.toBe(0);
    await expect(importQueue.enqueueMissing(cities)).resolves.toBe(3);
  });

  it("counts only this runner's cities still waiting or importing", async () => {
    const ada = await runnerWith(cities.slice(0, 2));
    await importQueue.enqueueMissing(cities);
    await expect(importQueue.countWorkForUser(ada.id)).resolves.toBe(2);

    await importQueue.claimNext();
    await expect(importQueue.countWorkForUser(ada.id)).resolves.toBe(2);
    await importQueue.complete(2);
    await expect(importQueue.countWorkForUser(ada.id)).resolves.toBe(1);
  });

  it("finds the runner whose next city the budget held back, until it is queued or its streets are in", async () => {
    const ada = await runnerWith(cities);
    await importQueue.enqueueMissing(cities, 2);
    // No room yet, then one of the two done: the third city waits for someone to queue it.
    await expect(importQueue.listRunnersHeldBack(2, 10)).resolves.toEqual([]);
    await expect(importQueue.listRunnersHeldBack(3, 10)).resolves.toEqual([ada.id]);

    await importQueue.enqueueMissing(cities);
    await expect(importQueue.listRunnersHeldBack(10, 10)).resolves.toEqual([]);
  });

  it("does not ask again for a city imported without a single street", async () => {
    await runnerWith(cities.slice(0, 1));
    await database.$client`
      INSERT INTO areas (osm_relation_id, name, admin_level, boundary, street_length_meters)
      VALUES (1, 'Small', 8, ST_Multi(ST_MakeEnvelope(2, 48, 2.01, 48.01, 4326)), 0)`;
    await expect(importQueue.listRunnersHeldBack(3, 10)).resolves.toEqual([]);

    await database.$client`UPDATE areas SET streets_archived_at = now() WHERE osm_relation_id = 1`;
    await expect(importQueue.listRunnersHeldBack(3, 10)).resolves.toHaveLength(1);
  });

  it("lets concurrent claimers take distinct cities, never more than the import slots", async () => {
    const many = Array.from({ length: 6 }, (_, index) => ({ osmRelationId: 10 + index, name: `City ${index}` }));
    await importQueue.enqueueMissing(many);

    const claims = await Promise.all(many.map(() => createCityImportQueueRepository(database).claimNext()));
    const claimed = claims.filter((job) => job !== null).map((job) => job.osmRelationId);

    expect(claimed).toHaveLength(MAX_CONCURRENT_IMPORTS);
    expect(new Set(claimed).size).toBe(MAX_CONCURRENT_IMPORTS);
    await expect(importQueue.hasImportSlot()).resolves.toBe(false);

    await importQueue.complete(claimed[0]!);
    await expect(importQueue.hasImportSlot()).resolves.toBe(true);
    const next = await importQueue.claimNext();
    expect(next && claimed.includes(next.osmRelationId)).toBe(false);
  });

  it("frees the slot of a claim left stale by a dead invocation", async () => {
    await importQueue.enqueueMissing(cities);
    await importQueue.claimNext();
    await importQueue.claimNext();
    await database.$client`UPDATE city_import_queue SET updated_at = now() - interval '11 minutes' WHERE status = 'importing'`;

    await expect(importQueue.hasImportSlot()).resolves.toBe(true);
    await expect(importQueue.claimNext()).resolves.not.toBeNull();
  });

  it("holds bulk imports once a day's worth has started, never a runner's city", async () => {
    await importQueue.enqueueMissing([{ osmRelationId: 50, name: "Bulk", priority: BULK_IMPORT_PRIORITY }]);
    await database.$client`
      INSERT INTO areas (osm_relation_id, name, admin_level, boundary, street_length_meters)
      SELECT 1000 + n, 'Imported ' || n, 8,
             ST_Multi(ST_MakeEnvelope(n, 0, n + 0.5, 0.5, 4326)), 1
      FROM generate_series(1, ${BULK_IMPORTS_PER_DAY}) AS n
    `;
    await expect(importQueue.hasWork()).resolves.toBe(false);
    await expect(importQueue.claimNext()).resolves.toBeNull();

    await importQueue.enqueueMissing([{ osmRelationId: 60, name: "Runner's city", priority: 1 }]);
    await expect(importQueue.claimNext()).resolves.toMatchObject({ osmRelationId: 60 });
  });

  it("lets a one-off catch-up take bulk imports past the day's cap", async () => {
    await importQueue.enqueueMissing([{ osmRelationId: 50, name: "Bulk", priority: BULK_IMPORT_PRIORITY }]);
    await database.$client`
      INSERT INTO areas (osm_relation_id, name, admin_level, boundary, street_length_meters)
      SELECT 1000 + n, 'Imported ' || n, 8,
             ST_Multi(ST_MakeEnvelope(n, 0, n + 0.5, 0.5, 4326)), 1
      FROM generate_series(1, ${BULK_IMPORTS_PER_DAY}) AS n
    `;
    const catchUp = createCityImportQueueRepository(database, { bulkCap: false });
    await expect(catchUp.hasWork()).resolves.toBe(true);
    await expect(catchUp.claimNext()).resolves.toMatchObject({ osmRelationId: 50 });
  });

  it("gives a bulk-queued city its runner's priority even when the runner's budget is spent", async () => {
    await importQueue.enqueueMissing([{ osmRelationId: 50, name: "Bulk", priority: BULK_IMPORT_PRIORITY }]);
    await importQueue.enqueueMissing([{ osmRelationId: 50, name: "Bulk", priority: 3 }], 0);
    const [job] = await database.$client`SELECT priority FROM city_import_queue WHERE osm_relation_id = 50`;
    expect(job?.priority).toBe(3);
  });

  it("reports no waiting work for a runner whose only city is held back by the bulk cap", async () => {
    const ada = await runnerWith([{ osmRelationId: 50, name: "Bulk", priority: 1 }]);
    await importQueue.enqueueMissing([{ osmRelationId: 50, name: "Bulk", priority: BULK_IMPORT_PRIORITY }]);
    await expect(importQueue.hasWorkForUser(ada.id)).resolves.toBe(true);
    await database.$client`
      INSERT INTO areas (osm_relation_id, name, admin_level, boundary, street_length_meters)
      SELECT 1000 + n, 'Imported ' || n, 8,
             ST_Multi(ST_MakeEnvelope(n, 0, n + 0.5, 0.5, 4326)), 1
      FROM generate_series(1, ${BULK_IMPORTS_PER_DAY}) AS n
    `;
    await expect(importQueue.hasWorkForUser(ada.id)).resolves.toBe(false);
  });

  it("runs bulk imports while the day's budget lasts", async () => {
    await importQueue.enqueueMissing([{ osmRelationId: 50, name: "Bulk", priority: BULK_IMPORT_PRIORITY }]);
    await expect(importQueue.claimNext()).resolves.toMatchObject({ osmRelationId: 50 });
  });

  it("retries a job out of attempts only after a rest that doubles with each failure", async () => {
    await importQueue.enqueueMissing([{ osmRelationId: 70, name: "Flaky", priority: BULK_IMPORT_PRIORITY }]);
    const failedAgo = (attempts: number, minutes: number) => database.$client`
      UPDATE city_import_queue
      SET status = 'failed', attempts = ${attempts}, updated_at = now() - make_interval(mins => ${minutes})
    `;

    await failedAgo(3, 50);
    await expect(importQueue.hasWork()).resolves.toBe(false);
    await expect(importQueue.claimNext()).resolves.toBeNull();

    await failedAgo(3, 61);
    await expect(importQueue.hasWork()).resolves.toBe(true);
    await expect(importQueue.claimNext()).resolves.toMatchObject({ osmRelationId: 70, attempts: 4 });

    await failedAgo(4, 100);
    await expect(importQueue.claimNext()).resolves.toBeNull();
    await failedAgo(4, 121);
    await expect(importQueue.claimNext()).resolves.toMatchObject({ osmRelationId: 70 });

    await failedAgo(20, 32 * 60 - 5);
    await expect(importQueue.claimNext()).resolves.toBeNull();
    await failedAgo(20, 32 * 60 + 1);
    await expect(importQueue.claimNext()).resolves.toMatchObject({ osmRelationId: 70 });
  });
});
