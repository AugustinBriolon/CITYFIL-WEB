# Restore the database to an earlier point in time

When to use: production data was damaged (a bad migration, a script run against `.env.prod`, an attack that
wrote rows) and has to go back to how it was before.

Drilled on 2026-12-11 against a copy; the switch of production itself (step 5) has never been done.

## What you can restore, and what you cannot

- **Any moment in the last 7 days.** The Neon project keeps 7 days of history (`history_retention_seconds: 604800`,
  the Launch plan's maximum, set 2026-12-11).
- **One snapshot a day, kept 14 days.** The `production` branch has a daily backup schedule at 02:00 UTC
  (before the Thursday 03:00–04:00 UTC maintenance window). Damage noticed after 7 days can only go back to one of
  these daily points, not to an exact time.
- **`production` is protected.** It cannot be deleted or reset, and the project cannot be deleted. Copies made from
  it get new Postgres passwords, so a leaked copy's connection string does not open production.

## Steps

1. **Stop the damage first.** If it is still happening, pause the cause (revert the deploy, revoke the leaked key,
   hold the account) before restoring, or the restored copy is damaged again.
2. **Pick the moment.** A UTC time just before the damage, within the last 7 days. The Workers' logs and
   `updated_at` columns help find it. Older than that: the latest daily snapshot taken before the damage.
3. **Make a copy at that moment**, without touching production: in the Neon console, Branches → Create branch →
   parent `production`, "Past data" at that time, with a compute. Or through the API:
   `POST /projects/<project>/branches` with `branch.parent_timestamp` set to the time. From a snapshot instead:
   Backup & restore → the snapshot → Restore → **Multi-step restore**. Either way the copy has its own password:
   take its connection string from the console, not from `.env.prod`.
4. **Bring the copy up to date and check it**, with `DATABASE_URL` pointing at the copy's endpoint:
   1. `pnpm tsx scripts/migrate.ts`. The copy has the schema of that moment, which can be older than the deployed
      code: the drill restored version 20 while the code expected 25.
   2. `pnpm tsx scripts/backfill-street-offsets.ts` if migration 0024 was among those applied.
   3. Compare counts with production: users, activities, `activity_street_segments`, `runner_badges`, migrations.
   4. Run the app locally against the copy (`pnpm build && pnpm start` with that `DATABASE_URL`) and open the admin
      console.
5. **Switch production** (never exercised). Either:
   - Neon's "Restore" on the `production` branch to the same time, which keeps the current state as a backup branch;
     the connection string does not change. Preferred. Because `production` is protected, the backup branch
     (`production_old_<timestamp>`) is protected too and counts toward the plan's 2 protected branches: unprotect it
     before deleting it. Through the API, `preserve_under_name` is mandatory.
   - From a snapshot: finalize the multi-step restore. The hostname stays, but **every Postgres role gets a new
     password**: update `DATABASE_URL` in `.env.prod`, then send it to the three
     Workers with `pnpm cf:secrets .env.prod`.
   - Or put the copy's pooled endpoint in `DATABASE_URL` the same way.
6. **Redo what happened after the chosen moment**, which the restore threw away:
   - admin decisions: holds and exclusions from rankings, "Sign out everywhere";
   - city imports finished since: re-queue them (`pnpm osm:enqueue-priority-cities` or the runners' own syncs);
   - runs imported since: a manual sync per runner, or wait for the next webhook;
   - usage counters reset, which is harmless.
7. **Delete the copy** once production is confirmed, so its compute stops costing.

## Timings measured in the drill

Copy of production as of 11 hours earlier, 10 runners, 1,495 activities, 2 million street segments:

| Step                                 | Time        |
| ------------------------------------ | ----------- |
| Branch created and answering queries | about 24 s  |
| Migrations from version 20 to 25     | 2 s         |
| Street offset backfill (1,495 runs)  | 49 s        |
| **Usable, checked copy**             | **< 2 min** |

What the copy had lost compared with production: 197 cities and 1.5 million street segments imported in those
11 hours, and the hold placed on the App Review account. Runs, badges and runners were identical.

The drill ran before `production` was protected, with 24 hours of history and no snapshot; the copy then shared
production's password.
