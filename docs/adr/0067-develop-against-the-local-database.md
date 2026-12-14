# 67. Develop against the local database

Date: 2026-12-14

## Status

Accepted. Amends [ADR 0007](0007-host-on-vercel-with-a-managed-postgres-database.md) on the database local
development uses.

## Context

ADR 0007 pointed `.env.local` at the production Neon database, so the product owner saw the same runs locally and in
production. It named the risk of a destructive local command and rejected a separate local database (its Option E)
because of the cost of signing in and importing runs twice.

Two things happened in December 2026 that the ADR did not weigh:

- **Network transfer.** Neon bills what the database sends out. On 13 December between 18:00 and 20:00 UTC it sent
  8 GB, and 2.7 GB on the 14th between 08:00 and 09:00 UTC, while production logged almost nothing. Both windows are
  when the planner was being timed on a development machine (commits `09dcd15`, `04751dc`, `ba22c6f`): each plan
  pulled a whole city's streets across the internet. This is a match in time, not a measured attribution: the
  database keeps no query history across its sleeps (ADR 0065).
- **An unreleased migration reached production.** On 14 December `pnpm db:migrate`, run to apply migration 0030,
  also applied 0031, which another work session had written but not committed. It was additive and was kept, but
  nothing in the default setup stood between an unfinished migration and real data.

The local Docker database already exists for the integration tests and holds the two pilot cities.

## Decision

We point `.env.local` at the local Docker database and keep the production connection in `.env.prod`, which nothing
loads unless it is named.

- `pnpm dev`, every `pnpm` script (`db:migrate`, the `osm:*` imports, the backfills) and local timings read and write
  the local database.
- Acting on production is explicit: `pnpm exec tsx --env-file=.env.prod scripts/<script>.ts`.
- `.env.prod` is ignored by git like every `.env*` file, and is not a name Next.js loads.

## Options considered

### Option A — Keep `.env.local` on production (ADR 0007)

Nothing to set up, and local pages show real runs. Every local plan, page and script is billed as network transfer,
and any migration file present is applied to real data. Rejected.

### Option B — A Neon branch for development

A copy of production data that can be reset. It still sends every byte across the internet and is billed for
compute and storage; it only removes the risk to data. Rejected.

### Option C — Local Docker database by default, production by name (chosen)

No transfer and no risk to real data by default. The product owner signs in to Strava once more locally, and local
pages show the pilot cities, not the 753 production ones.

### Option D — Separate `pnpm` scripts for production (`db:migrate:prod`, ...)

Shorter to type than naming the env file. A second script per task, and a production command one tab completion
away from the local one. Rejected: the longer command is the safeguard.

## Consequences

### Positive

- Local development sends nothing from the production database.
- A migration is applied to production only by a command that names `.env.prod`.

### Negative

- Production scripts are longer to type, and the `pnpm` shortcuts no longer reach production.
- Local data is the two pilot cities and whatever is imported by hand; a bug that needs production data needs
  `.env.prod` or a Neon branch.
- `vercel env pull` writes `.env.local` again with production values: after it, the local `DATABASE_URL` must be put
  back.
- `db:migrate` against production still applies every file in `drizzle/`: the folder must be checked first.

### Neutral

- A development server started before the change keeps its production connection until it is restarted.
- Integration tests are unchanged: they use `planet_run_test` on the same Docker server.

## References

- [ADR 0007](0007-host-on-vercel-with-a-managed-postgres-database.md),
  [ADR 0065](0065-send-plan-streets-as-encoded-polylines-and-keep-query-statistics.md)
- `README.md` (Deployment), `docs/runbooks/restore-the-database.md`
