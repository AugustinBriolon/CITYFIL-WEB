import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { forAllAsync } from "@tests/property";

import { newSavedRouteSchema, SAVED_ROUTE_LIMIT } from "@/lib/routes/saved-route";
import {
  createCityImportQueueRepository,
  MAX_CONCURRENT_IMPORTS,
} from "@/server/repositories/city-import-queue-repository";
import { createPushDeviceRepository, MAX_PUSH_DEVICES_PER_RUNNER } from "@/server/repositories/push-device-repository";
import { createSavedRouteRepository } from "@/server/repositories/saved-route-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { createUsageRepository } from "@/server/repositories/usage-repository";
import { createUserRepository } from "@/server/repositories/user-repository";
import { createUsageLimiter, USAGE_LIMITS } from "@/server/usage/usage-limiter";

import savedRouteFixture from "../fixtures/saved-route.json";

import { createTestDatabase, rowsHolding } from "./test-database";

/**
 * The limits that broke when requests arrived together, checked on random bursts against random starting states.
 * Each names the fix it guards. Few cases each: every one resets and fills the test database.
 */

const testDatabase = createTestDatabase();
const { database } = testDatabase;
const accounts = createStravaAccountRepository(database);
const users = createUserRepository(database);
const savedRoutes = createSavedRouteRepository(database);
const pushDevices = createPushDeviceRepository(database);
const usage = createUsageRepository(database);
const newRoute = newSavedRouteSchema.parse(savedRouteFixture);

let athletes = 0;
function runner(displayName = "Ada") {
  athletes += 1;
  return accounts.createWithUser(
    { displayName, avatarUrl: null },
    { athleteId: String(athletes), accessTokenEncrypted: "a", refreshTokenEncrypted: "r", tokenExpiresAt: new Date() },
  );
}

const tokenOf = (index: number) => index.toString(16).padStart(64, "0");
const device = (token: string) => ({
  token,
  topic: "run.cityfil.app",
  environment: "production" as const,
  locale: "fr-FR",
});

describe("concurrency properties", () => {
  beforeEach(() => testDatabase.reset());
  afterAll(() => testDatabase.close());

  // 7dc6ff5: the saved-route limit held only for saves made one after the other.
  it("keeps exactly min(limit, kept + saved) routes, whatever arrives together", async () => {
    await forAllAsync(
      8,
      (random) => ({ kept: random.int(0, SAVED_ROUTE_LIMIT), together: random.int(1, 20) }),
      async ({ kept, together }) => {
        await testDatabase.reset();
        const ada = await runner();
        for (let index = 0; index < kept; index++) await savedRoutes.create(ada.id, newRoute);

        const saved = await Promise.all(Array.from({ length: together }, () => savedRoutes.create(ada.id, newRoute)));

        const expected = Math.min(SAVED_ROUTE_LIMIT, kept + together);
        expect(await savedRoutes.listForUser(ada.id)).toHaveLength(expected);
        expect(saved.filter((route) => route !== null)).toHaveLength(expected - kept);
      },
    );
  });

  // 18ba876: a runner keeps their most recently registered devices, and a phone belongs to whoever signed in last.
  it("keeps each runner's last registered devices, a token with its last runner", async () => {
    await forAllAsync(
      10,
      (random) =>
        Array.from({ length: random.int(1, 3 * MAX_PUSH_DEVICES_PER_RUNNER) }, () => ({
          runner: random.bool(0.8) ? 0 : 1,
          token: random.int(0, 2 * MAX_PUSH_DEVICES_PER_RUNNER),
        })),
      async (registrations) => {
        await testDatabase.reset();
        const runners = [await runner("Ada"), await runner("Bob")];
        for (const { runner: who, token } of registrations)
          await pushDevices.register(runners[who]!.id, device(tokenOf(token)));

        // The model, replayed in order: a token belongs to its last registration, and a registration drops the
        // runner's oldest devices past the cap for good (a phone pruned once does not come back).
        const table = new Map<number, { who: number; at: number }>();
        registrations.forEach(({ runner: who, token }, at) => {
          table.set(token, { who, at });
          const theirs = [...table].filter(([, entry]) => entry.who === who).sort(([, x], [, y]) => y.at - x.at);
          for (const [dropped] of theirs.slice(MAX_PUSH_DEVICES_PER_RUNNER)) table.delete(dropped);
        });
        for (const [who, { id }] of runners.entries()) {
          const expected = [...table].filter(([, entry]) => entry.who === who).map(([token]) => tokenOf(token));
          const kept = (await pushDevices.listForUser(id)).map(({ token }) => token);
          expect(kept.sort()).toEqual(expected.sort());
        }
      },
    );
  });

  // ADR 0049: a limit lets exactly its cap through one by one, and never more when uses arrive together.
  it("lets the cap through one by one and never more together, keeping only uses that passed", async () => {
    const limits = Object.keys(USAGE_LIMITS) as (keyof typeof USAGE_LIMITS)[];
    await forAllAsync(
      8,
      (random) => ({ action: random.pick(limits), before: random.int(0, 3), together: random.int(1, 30) }),
      async ({ action, before, together }) => {
        await testDatabase.reset();
        const consume = createUsageLimiter({ usage, now: () => new Date(), report: () => {} });
        const { max } = USAGE_LIMITS[action];
        const first = [];
        for (let index = 0; index < Math.min(before, max); index++) first.push(await consume("runner", action));
        expect(first.every((decision) => decision.ok)).toBe(true);

        const decisions = await Promise.all(Array.from({ length: together }, () => consume("runner", action)));

        const passed = first.length + decisions.filter((decision) => decision.ok).length;
        expect(passed).toBeLessThanOrEqual(max);
        const [row] = await database.execute<{ kept: number }>(sql`SELECT count(*)::int AS kept FROM usage_events`);
        expect(row?.kept).toBe(passed);
      },
    );
  });

  // 0f3aa57, 2aeb06e: claimers that arrive together take distinct cities, never more than the import slots.
  it("gives concurrent claimers distinct cities, as many as the slots and the queue allow", async () => {
    await forAllAsync(
      8,
      (random) => ({ queued: random.int(0, 8), claimers: random.int(1, 8) }),
      async ({ queued, claimers }) => {
        await testDatabase.reset();
        const queue = createCityImportQueueRepository(database);
        await queue.enqueueMissing(
          Array.from({ length: queued }, (_, index) => ({ osmRelationId: 100 + index, name: `City ${index}` })),
        );

        const claims = await Promise.all(
          Array.from({ length: claimers }, () => createCityImportQueueRepository(database).claimNext()),
        );

        const claimed = claims.filter((job) => job !== null).map((job) => job.osmRelationId);
        expect(new Set(claimed).size).toBe(claimed.length);
        expect(claimed).toHaveLength(Math.min(MAX_CONCURRENT_IMPORTS, queued, claimers));
      },
    );
  });

  // 192c172: deleting an account leaves no row holding the runner's id, and touches nobody else's.
  it("erases every trace of a deleted runner and nothing of another", async () => {
    await forAllAsync(
      5,
      (random) => ({ routes: random.int(0, 3), devices: random.int(0, 3), uses: random.int(0, 3) }),
      async ({ routes, devices, uses }) => {
        await testDatabase.reset();
        const [ada, bob] = [await runner("Ada"), await runner("Bob")];
        for (const who of [ada, bob]) {
          for (let index = 0; index < routes; index++) await savedRoutes.create(who.id, newRoute);
          for (let index = 0; index < devices; index++)
            await pushDevices.register(who.id, device(tokenOf(index + (who === ada ? 0 : 50))));
          const at = new Date();
          for (let index = 0; index < uses; index++)
            await usage.record(who.id, "sync", at, new Date(at.getTime() - 60_000));
        }
        const bobBefore = await rowsHolding(database, bob.id);

        await users.delete(ada.id);

        expect(await rowsHolding(database, ada.id)).toEqual([]);
        expect(await rowsHolding(database, bob.id)).toEqual(bobBefore);
      },
    );
  });
});
