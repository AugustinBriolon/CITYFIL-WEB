# Cityfil

Cityfil connects to a runner's Strava account, imports outdoor runs onto an interactive 3D globe, tracks
street-by-street city coverage (pilot: Colombes / La Garenne-Colombes), and hosts city rivalries — invite
rivals onto one board for Founder, Conqueror and Keeper. The iOS app plans unfinished streets and records
runs; this package is the web globe plus the mobile API.

> **Repo layout:** this package is `cityfil-web` (Next.js + Neon). The Expo client lives in the sibling
> folder `../cityfil-app` and is a **separate** git repository — do not nest mobile code here.

## Scope and responsibilities

**What it does:**

- Signs runners in with Strava, or with Apple in the iOS app ([ADR 0090](docs/adr/0090-sign-in-with-apple-beside-strava.md)),
  and binds each Strava athlete and Apple account to one internal user. The website signs in with Strava only. An account that opens with Apple can disconnect Strava,
  which deletes the runs imported from it ([ADR 0093](docs/adr/0093-disconnect-strava-from-an-account.md)).
- Splits each city into the neighbourhoods people know, from INSEE's districts, with their own progress, conquest, Founder and Keeper
  (`GET /api/mobile/cities/:areaId/zones`, all cities at once at `GET /api/mobile/me/zones`), and counts a runner's weeks in a row with a new street
  ([ADR 0092](docs/adr/0092-split-cities-into-neighbourhoods.md), [ADR 0094](docs/adr/0094-neighbourhoods-from-official-districts.md)); a run can be
  planned for one first ([ADR 0095](docs/adr/0095-plan-a-run-for-a-neighbourhood-first.md)).
- Stores runs the iOS app reads from Apple Health (`POST /api/mobile/runs/health`), once whatever other source also has
  them ([ADR 0091](docs/adr/0091-import-runs-from-apple-health.md)).
- Imports `Run` and `TrailRun` activities with a GPS trace from the Strava API, on first sign-in and on demand.
- Keeps runs up to date through Strava push webhooks (create, update, delete, deauthorization).
- Renders traces on a globe with totals (runs, distance, time, countries).
- Computes the percentage of a city's streets covered from OpenStreetMap data. Street geometry is shared across
  athletes; Île-de-France boundaries can be pre-seeded cheaply, while full street imports target large cities
  first so sync stays fast without bloating Neon. Displayed city % uses soft partial credit for near-miss
  contact (ADR 0013); map layers and Founder / Conqueror unlocks still require the hard 85% segment threshold.
  Cities report `pending` (streets importing), `matching` (run↔street match catching up), or `ready`.
- Gives runners an account panel at `/account` (`/settings` redirects there): runs / km / cities overview, profile
  visibility, Strava sync and reconnect, sign out, and account deletion.
- Gives one operator an admin console at `/admin` (password sign-in, separate from Strava): every account with
  sync health, search, force sync, visibility change, a reversible hold out of every ranking
  ([ADR 0047](docs/adr/0047-activity-provenance-and-an-admin-hold-on-rankings.md)), signals on histories that do not look like running
  (a trace drawn on the street centre line, too much new street in a week, an impossible trip between two runs:
  [ADR 0051](docs/adr/0051-flag-runners-whose-history-does-not-look-like-running.md)), signing a runner out of the app and the website on every device
  ([ADR 0050](docs/adr/0050-revoke-mobile-sessions-with-a-valid-from-date.md), [ADR 0060](docs/adr/0060-revoke-website-sessions-with-the-same-valid-from-date.md)) and deletion, plus launch metrics (weekly sign-ups and active
  runners, share of runners who ran in week 1 and week 5 after joining). See
  [ADR 0016](docs/adr/0016-admin-console-with-a-separate-password-identity.md).
- Lets runners permanently delete their data, which also revokes Strava access, and publishes a privacy policy at
  `/privacy`.
- Installs from Safari/Chrome as a home-screen app (`src/app/manifest.ts`) for a full-bleed, browser-chrome-free
  view — true edge-to-edge under the notch/Dynamic Island only happens in that installed mode, not a browser tab.
- Exposes a **mobile API** under `/api/mobile/*` (Strava OAuth callback → JWT, `GET /api/mobile/me` for cities /
  coverage) consumed by `cityfil-app`. `GET /api/mobile/cities/nearby` ranks the runner's cities by distance
  from a position, `GET /api/mobile/cities/here` names the city at a position without adding it, `POST` adds it to the runner's cities (even one never
  run in; its streets import in the background, within the per-runner import budget), and `GET /api/mobile/cities/plan` builds a walkable run route on OSM streets (plus pedestrian connectors that do not count toward %). Distance is a soft preference (~±15–20%); the planner stays on the street / connector graph only (ADR 0014 — no aerial hops). Optionally starts from the runner's
  position (`startLat`/`startLng`), only within 1 km of the city boundary. Plans are loops that end where they
  start unless `loop=0`, and carry the turn instructions (`plan.maneuvers`) the app speaks (ADR 0017). A city down to
  scattered scraps gets a collection loop that visits them in tour order (trying every order through a group of up to
  five touching streets, so a dead-end spur is run in passing), and a start outside the city reaches it
  along the neighbouring city's streets
  ([ADR 0019](docs/adr/0019-collection-loops-for-nearly-finished-cities.md)). The two carriageways of a boulevard are
  planned as one street, and no straight line is ever drawn to a runner outside the city
  ([ADR 0020](docs/adr/0020-one-carriageway-runs-the-street-and-no-straight-link-to-the-city.md)). The street
  graph has a junction wherever two streets share a vertex, never where they merely come close
  ([ADR 0021](docs/adr/0021-junctions-where-streets-really-meet.md)). Streets of the neighbouring cities along the
  boundary are loaded with every plan, so a street cut by the boundary is not a dead end
  ([ADR 0022](docs/adr/0022-neighbouring-streets-along-the-whole-boundary.md)). A run credits the twin carriageway of every
  segment it matches, in the percentage as in plans
  ([ADR 0023](docs/adr/0023-twin-carriageways-credited-in-coverage.md)); rebuild twins for cities imported earlier
  with `pnpm exec tsx --env-file=.env.local scripts/rebuild-street-twins.ts`. A loop is planned within seconds
  whatever the city: a GPS start loads only the streets in reach, and the search has a counted effort budget, so
  the same request always draws the same route
  ([ADR 0025](docs/adr/0025-loop-planning-within-seconds.md)). Each search heads first for its target, a collection
  loop that cannot fit gives up at once, and a city's streets are prepared once per plan
  ([ADR 0064](docs/adr/0064-aim-loop-searches-and-prepare-streets-once.md)). A run that does not finish the city, loop or one way, leaves out short dead ends,
  which only the finishing run takes ([ADR 0026](docs/adr/0026-collection-loops-leave-short-dead-ends.md)). `GET /api/mobile/cities/:areaId/finish` gives the length of one run
  that finishes the city, for the same route shape (`loop=0` for one way).
- App Review: `POST /api/mobile/auth/review` exchanges `REVIEW_ACCESS_CODE` for a session on the demo account
  (`REVIEW_ACCESS_USER_ID`). Wrong codes are capped at 5 per client per 15 minutes and 50 per day in total, even when sent together
  ([ADR 0027](docs/adr/0027-review-access-attempt-limits.md)); remove the code once review is done. The demo account
  is created (or recreated, if a reviewer deleted it) by `pnpm exec tsx --env-file=.env.local
scripts/seed-review-account.ts --confirm`: runs planned on real streets in two cities no real runner uses.
- City rivalries: `POST /api/mobile/cities/invite` mints a 14-day link, `POST /api/mobile/cities/invite/accept`
  pairs two runners on one city, `GET /api/mobile/cities/:areaId/board` returns rivals plus Founder / Conqueror /
  Keeper titles, `GET /api/mobile/cities/:areaId/ranking` ranks everyone on one city (`?scope=rivals`: only your rivals there), and
  `GET /api/mobile/cities/ranks` gives the runner's rank and runner count in every city in one request (a runner
  alone on a city is first out of one). `PATCH /api/mobile/me` sets `profileVisibility` (`private` by default),
  `appearInRankings` (`true` by default; off leaves the runner out of every ranking, title and "passed" push) and
  `rankingScope` (`everyone` or `rivals`, the board a city opens on;
  [ADR 0033](docs/adr/0033-ranking-opt-out-and-default-board.md)). Public names appear on the
  hall of fame; private ones only to invited rivals. The invite landing (`/invite/:token`) and its Open Graph image
  show coverage and vacant titles, not the names of private title holders. See
  [ADR 0009](docs/adr/0009-city-rivalries-public-profiles-and-titles-after-100.md) and
  [ADR 0010](docs/adr/0010-per-invite-open-graph-share-cards.md). A runner's score in a city has its own public
  page, `/share/:areaId/:userId`, whose Open Graph card shows the share and rank, and the name only while the
  profile is public. Shared pages and cards speak the sender's language (`?lang=fr|en`), and with the iOS app
  installed `/share/*` and `/invite/*` links open the app (`/.well-known/apple-app-site-association`;
  [ADR 0032](docs/adr/0032-share-links-open-the-app-in-the-sender-s-language.md)).
- Global board, profiles and badges ([ADR 0044](docs/adr/0044-global-ranking-on-unique-street-km-runner-profiles-and-badges.md)):
  `GET /api/mobile/rankings` ranks every runner on unique street km (`?board=season`, the default: the streets
  of this UTC month, each counted once and starting again at 0 every month; `alltime`; `?scope=rivals`: you and your
  rivals from any city). Nobody is ranked at 0 m. Cities (`/ranking?board=season`) and neighbourhoods follow the same
  rule, and whoever came first of each finished month is kept
  ([ADR 0101](docs/adr/0101-start-every-board-again-each-month.md)). A line carries a `profileId` only when
  you may open it: yourself, public profiles and your rivals. `GET /api/mobile/runners/:profileId` returns stats,
  ranks, titles held and badges, with the same 404 for a hidden runner and a missing one. `GET
/api/mobile/badges/conquest/:areaId` gives the street path a Conquest badge draws. Figures live in `runner_stats`
  and `runner_badges`, refreshed after each coverage match; `pnpm stats:backfill` rebuilds them. Badges a refresh
  unlocks get one push per batch, led by the best (a finished city first), never during a first history import;
  `GET /api/mobile/me` carries `latestBadgeAt` so the app can mark a badge the runner has not seen.
- First Strava import returns after one activity page so the globe can draw traces immediately; remaining pages
  and OpenStreetMap street imports continue in hops delivered by a job queue, retried when they fail
  ([ADR 0073](docs/adr/0073-run-background-work-from-a-job-queue-on-cloudflare.md)), with the runner's cities jumping the import queue.
  When that work finishes, a push goes to every device the runner registered (`POST /api/mobile/push-devices`,
  through APNs, [ADR 0031](docs/adr/0031-native-push-through-apns.md)) and to the older app's Expo token.
  A cron every 30 minutes restarts any of that work left with nothing driving it
  ([ADR 0028](docs/adr/0028-queue-draining-import-hops-and-a-cron-watchdog.md),
  [ADR 0057](docs/adr/0057-run-the-pipeline-watchdog-every-thirty-minutes.md)).
  It also tells the owner's phone when a first import is stuck, no run has come from Strava for three days, or Strava
  refuses the application, once a day each while it lasts, and at once when a new runner signs up (`OWNER_USER_ID`,
  [ADR 0108](docs/adr/0108-tell-the-owner-when-imports-or-strava-break.md)).
  The same cron copies the database's heaviest queries into `query_stats`, which the database would forget when it
  sleeps; a city's streets reach the planner as encoded polylines, loaded once for the loops planned together
  ([ADR 0065](docs/adr/0065-send-plan-streets-as-encoded-polylines-and-keep-query-statistics.md)).
  A city's streets are the same for every runner, so plans read them from a file kept outside the database
  (`CityStreetFiles`) and ask the database only for the runner's own ids; `pnpm coverage:reference <file>` writes,
  then checks, a fingerprint of every run's covered streets
  ([ADR 0068](docs/adr/0068-keep-city-streets-in-files-outside-the-database.md)). The planner keeps those streets in
  columns, so a large city fits in little memory
  ([ADR 0071](docs/adr/0071-plan-from-streets-kept-in-columns.md)).
  See [ADR 0011](docs/adr/0011-first-login-sync-returns-a-page-then-notifies.md). Only plausible runs (≤ 7 m/s,
  ≤ 200 km) open new cities, and a runner has at most three cities queued for street import at once
  ([ADR 0030](docs/adr/0030-city-import-budget-and-plausible-runs.md)). The same limits decide street credit,
  measured on the longer of the declared distance and the trace
  ([ADR 0048](docs/adr/0048-plausible-runs-only-earn-street-credit.md)).
- Caps what one account can repeat, counted in the database so the caps hold across serverless instances: 30 run
  uploads and 5 added cities a day, 5 manual syncs and 5 admin sign-ins per 15 minutes, 300 position lookups, 60
  route plans and 120 street reads an hour; past a cap the API answers 429 with `Retry-After`
  ([ADR 0049](docs/adr/0049-cap-costly-actions-per-runner-in-the-database.md),
  [ADR 0058](docs/adr/0058-enforce-the-measured-usage-caps.md)).
- Counts taps on the website's App Store button per day, page and language in `store_taps`
  (`POST /api/store-tap`, capped at 20 an hour per caller). Counters only, nothing about the visitor
  ([ADR 0061](docs/adr/0061-count-app-store-button-taps-in-daily-counters.md)). The admin console shows them per
  page over 7 and 28 days; per day and language, read them with
  `SELECT day, source, locale, taps FROM store_taps ORDER BY day DESC`.
- Answers an unknown address with a real 404 page, and tells IndexNow (Bing, and through it ChatGPT search and
  Copilot) each night which city pages and loops changed. The key is public: `public/<key>.txt`, declared in
  `src/lib/indexnow.ts`. `pnpm indexnow:submit` sends every address of the live sitemaps, once after a large change.
- Names each city's parks, woods and watersides on its page, with the kilometres of paths they hold, read from
  OpenStreetMap into `city_places` ([ADR 0062](docs/adr/0062-name-parks-and-watersides-on-city-pages-from-openstreetmap.md)).
  The pipeline watchdog reads three new cities a tick; `pnpm osm:import-places [max cities]` reads every city not read yet.
- Sends security headers with every answer (`next.config.ts`): `X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options: DENY`, `Permissions-Policy` and a `Content-Security-Policy` that allows this site, the CARTO
  basemap and avatar images only. Browsers post what it refuses to `/api/csp-report`, which logs one line per
  violation (`{"csp": …}` in the platform logs). Inline scripts stay allowed, because a nonce would force every page
  to be rendered on demand: the policy limits what an injected script can load or send, it does not stop it from
  running.
- Stores runs **recorded in the app** ([ADR 0066](docs/adr/0066-store-runs-recorded-in-the-app.md)):
  `POST /api/mobile/runs/upload` saves the GPS segments as an activity of its own (`source = 'cityfil'`, a negative
  id, idempotent per `clientRunId`), matches it against streets at once, then uploads a GPX copy to Strava when a
  linked account has `activity:write`; that copy is skipped when Strava sends it back. Runners without Strava, or
  without write access, save runs all the same. `GET /api/mobile/runs/upload/:uploadId` still serves older apps that
  poll a Strava upload.

**What it does not do (yet):**

- Import full GPS streams or export GPX files — only Strava's simplified `summary_polyline` is stored.
- Compute coverage above city level (department, region, country), or sell re-link tokens.
- Generate Story pictures: score and invite links unfurl into Open Graph cards instead.

**Main dependencies:**

- **Strava API** — OAuth sign-in, activity list and details, push webhooks.
- **PostgreSQL 17 + PostGIS 3.5** — users, encrypted Strava tokens, activities, street segments and coverage.
- **OpenStreetMap (Overpass API)** — city boundaries and street geometry for coverage.
- **CARTO basemaps** — free dark vector tiles rendered by MapLibre GL through [mapcn](https://www.mapcn.dev).
- **[country-coder](https://github.com/rapideditor/country-coder)** — offline, server-side country lookup of run
  start points.

## Architecture

A single Next.js 16 application (App Router) serves the UI and the server logic.

```text
src/app/            pages (/login, /globe), Server Actions, Auth.js and Strava webhook route handlers
src/auth.ts         Auth.js configuration: Strava provider, JWT session holding the internal user id
src/server/         server-only code
  services.ts       composition root wiring every implementation
  services/         account linking, run sync, token refresh, webhook reconciliation, city import, coverage
  repositories/     Drizzle data access (users, activities, street coverage)
  strava/           typed Strava API client
  osm/              Overpass API client fetching city boundaries and streets
  coverage/         street coverage matching rules (segment length, match distance, covered share)
  db/               Drizzle schema and client
src/lib/            pure client-safe logic (polyline → GeoJSON, stats, street coverage shares, formatting)
src/components/     UI: shadcn/ui, mapcn globe layers, login and dashboard, Motion animations
drizzle/            SQL migrations
tests/              fakes, fixtures, integration and E2E suites
```

Flow: sign-in with Strava → the account is linked and tokens are stored AES-256-GCM encrypted → the globe page
triggers the first sync → runs are upserted and rendered. Webhook events are re-verified against the Strava API
before any data change.

Design decisions are recorded in [`docs/adr/`](docs/adr).

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) >= 20.9 (developed with 24)
- [pnpm](https://pnpm.io/) 9 (`corepack enable` picks the version from `package.json`)
- [Docker](https://www.docker.com/) with Compose v2
- A Strava API application created at <https://www.strava.com/settings/api> with **Authorization Callback Domain**
  set to `localhost` (`localhost` stays allowed when the domain is later set to the production host)
- An **active Strava subscription** on the account owning that application: without it, Strava marks the application
  inactive and every data request fails with `403 Application Status Inactive`. The Standard tier allows up to 10
  connected athletes without review.

### Installation

```bash
pnpm install
cp .env.example .env.local   # then fill in the values, see below
pnpm db:up                   # starts Postgres + PostGIS on localhost:5433
pnpm db:migrate
```

### Run

```bash
pnpm dev                     # http://localhost:3000
```

### Environment variables

Defined in [`.env.example`](.env.example), loaded from `.env.local`.

| Variable                                                                 | Description                                                                                           | Example / how to get it                                                      |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `DATABASE_URL`                                                           | Postgres connection string                                                                            | `postgres://cityfil:cityfil@localhost:5433/cityfil`                          |
| `AUTH_SECRET`                                                            | Signs and encrypts the Auth.js session cookie                                                         | `openssl rand -base64 33`                                                    |
| `AUTH_URL`                                                               | Public origin of the app, production only                                                             | `https://cityfil.run`                                                        |
| `STRAVA_CLIENT_ID`                                                       | Strava API application client ID                                                                      | From the Strava API settings page                                            |
| `STRAVA_CLIENT_SECRET`                                                   | Strava API application client secret                                                                  | From the Strava API settings page                                            |
| `TOKEN_ENCRYPTION_KEY`                                                   | 32-byte base64 key encrypting Strava tokens at rest                                                   | `openssl rand -base64 32`                                                    |
| `STRAVA_WEBHOOK_VERIFY_TOKEN`                                            | Shared secret echoed by Strava when validating the subscription                                       | `openssl rand -hex 24`                                                       |
| `STRAVA_WEBHOOK_SUBSCRIPTION_ID`                                         | Optional; drops webhook events of any other subscription                                              | `pnpm strava:webhook:subscribe --show`                                       |
| `ADMIN_PASSWORD_HASH`                                                    | Optional; enables `/admin` (username `admin`). Hash only                                              | `printf %s 'password' \| pnpm admin:hash-password`                           |
| `CRON_SECRET`                                                            | Lets scheduled jobs call the application                                                              | `openssl rand -hex 24`                                                       |
| `APNS_KEY_ID`                                                            | Optional, with the two below; enables native push (APNs)                                              | Apple Developer → Keys → APNs key, 10 characters                             |
| `APNS_TEAM_ID`                                                           | Apple developer team id                                                                               | Apple Developer → Membership, 10 characters                                  |
| `APNS_PRIVATE_KEY`                                                       | The APNs key's `.p8` file, whole (PEM text)                                                           | Downloaded once when the key is created                                      |
| `APP_ENV`                                                                | Optional; `production` on the host serving cityfil.run only: announces changed city pages to IndexNow | `production`                                                                 |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Optional, all four; keeps city street files in Cloudflare R2 (ADR 0069)                               | Cloudflare → R2 → bucket, and an R2 API token with Object Read & Write on it |

### Strava webhooks (optional locally)

Webhooks need a public HTTPS URL. Expose the dev server (for example with `cloudflared tunnel --url
http://localhost:3000`), then register the subscription once:

```bash
pnpm strava:webhook:subscribe https://<public-host>/api/webhooks/strava
```

Webhook payloads are unsigned, so anyone can post to the callback. Set `STRAVA_WEBHOOK_SUBSCRIPTION_ID` to the `id`
printed by `pnpm strava:webhook:subscribe --show`: events naming another subscription are then acknowledged and
dropped before they cost a Strava API call (ADR 0045).

### Street coverage

Coverage percentages use **shared** street geometry (`areas` / `street_segments`). Detection can also use the
cheap **boundary-only** registry (`city_catalog`) so cities resolve without Nominatim or street import.

**Cost-aware preload (France):**

1. Migrate: `pnpm db:migrate` (adds `city_catalog`).
2. Seed Île-de-France commune boundaries (no streets — light on Neon):

```bash
pnpm osm:seed-idf-catalog
```

3. Enqueue large / slow cities for full street import, then drain politely:

```bash
pnpm osm:enqueue-priority-cities
pnpm osm:import-queue                 # optional: --delay-ms=8000
```

4. One-off import of specific cities remains available:

```bash
pnpm osm:import-city 91738 91775   # Colombes, La Garenne-Colombes
```

Street imports replace segments and re-match every runner — safe to re-run. Small communes stay on-demand via
the sync pipeline. If older imports pulled whole départements (`admin_level` 6–7), purge them with:

```bash
pnpm osm:purge-non-communes --dry-run
pnpm osm:purge-non-communes
```

See [ADR 0008](docs/adr/0008-street-coverage-from-osm-with-postgis.md) for matching rules.

Runs imported from Strava's activity list only carry a summary trace, cut around the runner's home. The 30-minute
cron fetches their full trace in the background, thirty runs a tick, and matches them again
([ADR 0052](docs/adr/0052-match-runs-on-their-full-trace.md)). To catch up faster by hand (stops at Strava's rate
limit; run it again a quarter of an hour later):

```bash
pnpm coverage:backfill-full-traces                    # every runner
pnpm coverage:backfill-full-traces --user-id=<uuid>   # one runner
```

What each runner covers of each city is stored in `runner_city_coverage` and rewritten whenever their runs are
matched ([ADR 0059](docs/adr/0059-store-what-each-runner-covers-of-each-city.md)); city lists and rankings read
it. Rebuild it after changing the coverage rules, or after touching matches or twins by hand:

```bash
pnpm coverage:refresh-city-coverage           # rebuild for everyone, then list any row that differs
pnpm coverage:refresh-city-coverage --check   # only compare with the live figures
```

## Tests

| Type        | Command                 | Notes                                                                                                  |
| ----------- | ----------------------- | ------------------------------------------------------------------------------------------------------ |
| Unit        | `pnpm test`             | Vitest + Testing Library (jsdom); services run against in-memory fakes                                 |
| Integration | `pnpm test:integration` | Repositories against the `cityfil_test` database (PostGIS); requires `pnpm db:up`                      |
| E2E         | `pnpm test:e2e`         | Playwright on a production build served on port 3100; run `pnpm exec playwright install chromium` once |

Run a single unit test file with `pnpm test src/lib/format.test.ts` (add `-t "<name>"` to filter).

Fixed bugs in pure code are guarded by seeded property tests (`*.property.test.ts`, ADR 0078). A failure prints its
seed: replay it with `PROPERTY_SEED=<n> pnpm test <file>`. Check ten times as many cases with
`PROPERTY_RUNS=10 pnpm exec vitest run --project unit property --testTimeout=120000`.

The signed-in globe flow requires a real Strava OAuth round trip and is not covered by E2E tests.

## Development

| Command                        | Purpose                                                      |
| ------------------------------ | ------------------------------------------------------------ |
| `pnpm lint`                    | ESLint (Next.js core-web-vitals + TypeScript rules)          |
| `pnpm typecheck`               | TypeScript without emitting                                  |
| `pnpm format` / `format:check` | Prettier (width 120, Tailwind class sorting)                 |
| `pnpm build` / `pnpm start`    | Production build and server                                  |
| `pnpm db:generate --name <x>`  | Generate a migration after editing `src/server/db/schema.ts` |

Conventions:

- Services receive all dependencies as arguments; only `src/server/services.ts` instantiates implementations.
- Components are presentational and take props; data access happens in pages, Server Actions and hooks.
- `src/components/ui/map.tsx` is vendored from mapcn: do not edit it, refresh it with
  `pnpm dlx shadcn@latest add @mapcn/map --overwrite`. It is excluded from ESLint.
- Code, UI copy, commits and docs are written in English.

## Deployment

Production runs on Cloudflare since 2026-12-16, on the free plan, with a Neon Postgres database. Three Workers run the
same application, each in Durable Objects: `cityfil` the site, the web app and the API, `cityfil-plans` the requests
that plan a route ([ADR 0072](docs/adr/0072-run-the-application-in-two-durable-objects.md)), `cityfil-jobs` background
work and schedules ([ADR 0073](docs/adr/0073-run-background-work-from-a-job-queue-on-cloudflare.md)).

A push to `main` deploys to production once every check of [GitHub Actions](.github/workflows/ci.yml) passes. The job
needs the repository variable `CLOUDFLARE_ACCOUNT_ID` (without it the job is skipped) and the secret
`CLOUDFLARE_API_TOKEN`, made from Cloudflare's "Edit Cloudflare Workers" template. Database migrations stay manual and
go first. By hand, from an up-to-date `main`:

```bash
pnpm cf:build && pnpm cf:deploy   # build, then send the three Workers
pnpm cf:secrets <env file>        # send them the secrets of an env file; prints names only
pnpm cf:dev                       # run them locally: cloudflare/.dev.vars, with `JURISDICTION=` left empty
```

<https://test.app.cityfil.run> is the same deployment under a name closed to crawlers. To roll back a bad deployment:
`wrangler rollback --config cloudflare/<file>`.

[GitHub Actions](.github/workflows/ci.yml) runs lint, type-check, format, unit, integration (PostGIS service
container) and E2E tests on every push and pull request.

The maintainer's `.env.local` points at the local Docker database
([ADR 0067](docs/adr/0067-develop-against-the-local-database.md)): `pnpm dev`, the `pnpm` scripts and local benchmarks
never read production. `.env.prod` holds the same values with the production Neon `DATABASE_URL` (its
`TOKEN_ENCRYPTION_KEY` must match the Workers' value) and is used only by naming it, for example to apply released
migrations:

```bash
pnpm exec tsx --env-file=.env.prod scripts/migrate.ts
```

That applies every migration in `drizzle/`, including one another branch or session has not released yet: check the
folder first. Automated tests never use either file.

To put the database back as it was earlier (the last 24 hours only), follow
[docs/runbooks/restore-the-database.md](docs/runbooks/restore-the-database.md), drilled on a copy in December 2026.

First-time setup of an environment:

1. Create a PostgreSQL database with PostGIS support (Neon) and use its pooled (`-pooler`) connection string as
   `DATABASE_URL`.
2. Send the variables from [Environment variables](#environment-variables) to the Workers (`pnpm cf:secrets`). Generate
   **new** values for `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY` and `STRAVA_WEBHOOK_VERIFY_TOKEN`; never rotate
   `TOKEN_ENCRYPTION_KEY` afterwards or stored Strava tokens become unreadable. `AUTH_URL`, `APP_HOST`
   and `APP_ENV` are in `cloudflare/wrangler*.jsonc`.
3. Apply migrations against the production database:

   ```bash
   DATABASE_URL="<direct, non-pooled connection string>" pnpm exec tsx scripts/migrate.ts
   ```

4. Set the Strava application's **Authorization Callback Domain** to the web app's host
   (`app.cityfil.run`): Strava accepts that name and the ones below it, not the bare domain.
5. Register the webhook once: `pnpm strava:webhook:subscribe https://cityfil.run/api/webhooks/strava`
   (run with the production `STRAVA_WEBHOOK_VERIFY_TOKEN`).
6. Seed city boundaries / priority streets against production (polite Overpass; can take a while):

   ```bash
   pnpm osm:seed-idf-catalog
   pnpm osm:enqueue-priority-cities
   pnpm osm:import-queue
   ```

Invalid or missing server variables fail fast with an error listing the variable names in the Worker's logs
(`wrangler tail cityfil`).

## Related documentation

- [Architecture Decision Records](docs/adr)
- [Strava API reference](https://developers.strava.com/docs/reference/) and [webhooks](https://developers.strava.com/docs/webhooks/)
- [mapcn documentation](https://www.mapcn.dev/docs)
- [Auth.js Strava provider](https://authjs.dev/getting-started/providers/strava)
- [Drizzle ORM](https://orm.drizzle.team/docs/overview)
- [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) and [PostGIS](https://postgis.net/docs/)
