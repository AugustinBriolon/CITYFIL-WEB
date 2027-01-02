import "server-only";

import { after } from "next/server";

import type { LngLat } from "@/lib/coverage/plan-start";

import { createAppleIdentity } from "./apple/apple-identity";
import { createElevationClient } from "./elevation/elevation-client";
import { createTokenCipher } from "./crypto/token-cipher";
import { createDatabase, type Database } from "./db/client";
import { getServerEnv } from "./env";
import { findBinding, findDurableObject, isCloudflareWorker } from "./hosts/cloudflare";
import { countedFetch, isLowOnCalls } from "./jobs/call-budget";
import { createNominatimClient } from "./osm/nominatim-client";
import { createOverpassClient } from "./osm/overpass-client";
import { createStreetCellStore, withStreetCells } from "./osm/street-cells";
import { createAccountSummaryRepository } from "./repositories/account-summary-repository";
import { createActivityRepository } from "./repositories/activity-repository";
import { createAppleAccountRepository } from "./repositories/apple-account-repository";
import { createAreaRepository } from "./repositories/area-repository";
import { createCityCatalogRepository } from "./repositories/city-catalog-repository";
import { createApnsSender, fetchTransport } from "./push/apns";
import type { SignUpWay } from "./push/push-copy";
import { createCityImportQueueRepository } from "./repositories/city-import-queue-repository";
import { createConquestRepository } from "./repositories/conquest-repository";
import { createRunnerStatsRepository } from "./repositories/runner-stats-repository";
import { createCoverageRepository } from "./repositories/coverage-repository";
import { createCityPlaceRepository } from "@/server/repositories/city-place-repository";
import { createPublicCityRepository } from "./repositories/public-city-repository";
import { createPipelineLeaseRepository } from "@/server/repositories/pipeline-lease-repository";
import { createPushDeviceRepository } from "./repositories/push-device-repository";
import { createQueryStatsRepository } from "./repositories/query-stats-repository";
import { createSavedRouteRepository } from "./repositories/saved-route-repository";
import { createUsageLimiter } from "./usage/usage-limiter";
import { createReviewAccessRepository } from "./repositories/review-access-repository";
import { createRunnerSignalRepository } from "./repositories/runner-signal-repository";
import { createUsageRepository } from "./repositories/usage-repository";
import { createStoreTapRepository } from "./repositories/store-tap-repository";
import { createStravaAccountRepository } from "./repositories/strava-account-repository";
import { createStreetReportRepository } from "./repositories/street-report-repository";
import { createUserCityRepository } from "./repositories/user-city-repository";
import { createZoneRepository } from "./repositories/zone-repository";
import { createUserRepository } from "./repositories/user-repository";
import { createBoundCityStreetFiles, type StreetBucket } from "./streets/bound-city-street-files";
import type { CityStreetFiles } from "./streets/city-street-files";
import { queueApproachStreets } from "./services/approach-streets";
import { findCityAt, linkCityHere } from "./services/city-here";
import { createArchivedPlaceService } from "./services/archived-place-service";
import { createAnalysisNotifyService } from "./services/analysis-notify-service";
import { createAccountDeletionService } from "./services/account-deletion-service";
import { createAppleSignInService } from "./services/apple-sign-in-service";
import { createAccountLinkingService } from "./services/account-linking-service";
import { createCityDetectionService } from "./services/city-detection-service";
import { createCityImportQueueService } from "./services/city-import-queue-service";
import { createConquestService } from "./services/conquest-service";
import { createRunnerBoardService } from "./services/runner-board-service";
import { createRunNotifyService } from "./services/run-notify-service";
import { createMonthNotifyService } from "./services/month-notify-service";
import { createQuietRunnerService } from "./services/quiet-runner-service";
import { createRunSyncService } from "./services/run-sync-service";
import { createRunUploadService } from "./services/run-upload-service";
import { createStravaDisconnectService } from "./services/strava-disconnect-service";
import { createStravaReviewService } from "./services/strava-review-service";
import { createStravaTokenService } from "./services/strava-token-service";
import { createStravaWebhookService } from "./services/strava-webhook-service";
import { createOwnerAlertService } from "./services/owner-alert-service";
import { createStravaHealthRepository } from "./repositories/strava-health-repository";
import { createZoneService } from "./services/zone-service";
import { createHealthImportService } from "./services/health-import-service";
import { createStreetReportService } from "./services/street-report-service";
import { createStravaClient } from "./strava/strava-client";

/** The Worker's own bucket; none elsewhere, where plans read a city's streets from the database. */
function createCityStreetFiles(): CityStreetFiles | undefined {
  const bucket = findBinding<StreetBucket>("CITY_STREETS");
  return bucket && createBoundCityStreetFiles(bucket);
}

/** Overpass, answered first from the street cells in the Worker's bucket when there is one (ADR 0087). */
function createStreetSource(fetchImpl: typeof fetch) {
  const overpass = createOverpassClient({ fetch: fetchImpl });
  const bucket = findBinding<StreetBucket>("CITY_STREETS");
  return bucket ? withStreetCells(overpass, createStreetCellStore(bucket)) : overpass;
}

function buildServices(database: Database) {
  const env = getServerEnv();
  const now = () => new Date();

  const users = createUserRepository(database);
  const accounts = createStravaAccountRepository(database);
  const activities = createActivityRepository(database);
  const areas = createAreaRepository(database);
  const catalog = createCityCatalogRepository(database);
  const streetFiles = createCityStreetFiles();
  const coverage = createCoverageRepository(database, undefined, streetFiles);
  const conquests = createConquestRepository(database);
  const runnerStats = createRunnerStatsRepository(database);
  const userCities = createUserCityRepository(database);
  const importQueue = createCityImportQueueRepository(database);
  const nominatim = createNominatimClient({ fetch: countedFetch });
  const overpass = createStreetSource(countedFetch);
  const cityPlaces = createCityPlaceRepository(database);
  const publicCities = createPublicCityRepository(database, undefined, streetFiles);
  /** A city imported again shows its new streets: what its pages kept, frozen or not, goes (ADR 0089). */
  const forgetPublicPages = async (osmRelationId: number) => {
    const slug = await publicCities.slugOf(osmRelationId);
    // Loaded here: the pages module reads the services, which would otherwise load it back.
    if (slug) await (await import("./cities/public-city-pages")).forgetCityPages(slug, osmRelationId);
  };
  const strava = createStravaClient({
    clientId: env.STRAVA_CLIENT_ID,
    clientSecret: env.STRAVA_CLIENT_SECRET,
    fetch: countedFetch,
  });
  const cipher = createTokenCipher(env.TOKEN_ENCRYPTION_KEY);
  const tokens = createStravaTokenService({ accounts, strava, cipher, now });
  const appleAccounts = createAppleAccountRepository(database);
  const apple = createAppleIdentity({
    fetch: countedFetch,
    credentials:
      env.APPLE_SIGN_IN_KEY_ID && env.APNS_TEAM_ID && env.APPLE_SIGN_IN_PRIVATE_KEY
        ? { keyId: env.APPLE_SIGN_IN_KEY_ID, teamId: env.APNS_TEAM_ID, privateKey: env.APPLE_SIGN_IN_PRIVATE_KEY }
        : undefined,
  });
  const pushDevices = createPushDeviceRepository(database);
  const apns =
    env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_PRIVATE_KEY
      ? createApnsSender(
          { keyId: env.APNS_KEY_ID, teamId: env.APNS_TEAM_ID, privateKey: env.APNS_PRIVATE_KEY },
          isCloudflareWorker() ? { transport: fetchTransport } : {},
        )
      : null;
  const runNotify = createRunNotifyService({ devices: pushDevices, apns, coverage, conquests, users });
  const conquest = createConquestService({ users, userCities, coverage, conquests, runnerStats });
  const zones = createZoneService({ zones: createZoneRepository(database), users, conquests, runnerStats });
  const stravaWebhook = createStravaWebhookService({
    users,
    accounts,
    appleAccounts,
    activities,
    strava,
    tokens,
    coverage,
    runNotify,
    conquest,
    zones,
  });

  const ownerAlerts = createOwnerAlertService({
    ownerId: env.OWNER_USER_ID,
    health: createStravaHealthRepository(database),
    accounts,
    strava,
    tokens,
    devices: pushDevices,
    apns,
    now,
  });
  // After the answer: a runner never waits for the owner's phone.
  const announceSignUp = (way: SignUpWay) => (userId: string) =>
    after(() => ownerAlerts.announceNewRunner(userId, way));

  return {
    users,
    accounts,
    accountSummaries: createAccountSummaryRepository(database),
    runnerSignals: createRunnerSignalRepository(database),
    reviewAccess: createReviewAccessRepository(database),
    consumeUsage: createUsageLimiter({ usage: createUsageRepository(database), now }),
    activities,
    areas,
    catalog,
    coverage,
    publicCities,
    elevation: createElevationClient({ fetch: countedFetch }),
    cityPlaces,
    archivedPlaces: createArchivedPlaceService({ cityPlaces, overpass }),
    overpass,
    userCities,
    conquest,
    zones,
    runNotify,
    runnerStats,
    runnerBoard: createRunnerBoardService({ users, conquests, coverage, runnerStats }),
    strava,
    cityDetection: createCityDetectionService({
      activities,
      areas,
      catalog,
      userCities,
      importQueue,
      nominatim,
    }),
    cityImportQueue: createCityImportQueueService({
      areas,
      importQueue,
      overpass,
      coverage,
      isLowOnCalls,
      onCityImported: async (osmRelationId) => {
        await forgetPublicPages(osmRelationId);
        await zones.cutCity(osmRelationId);
      },
    }),
    queueApproachStreets: (start: LngLat) => queueApproachStreets({ catalog, importQueue }, start),
    findCityAt: (position: LngLat) => findCityAt({ areas, catalog, nominatim }, position),
    linkCityHere: (userId: string, position: LngLat) =>
      linkCityHere({ areas, catalog, nominatim, userCities, importQueue }, userId, position),
    pushDevices,
    pipelineLeases: createPipelineLeaseRepository(database),
    queryStats: createQueryStatsRepository(database),
    savedRoutes: createSavedRouteRepository(database),
    storeTaps: createStoreTapRepository(database),
    streetReports: createStreetReportService({ reports: createStreetReportRepository(database), coverage }),
    analysisNotify: createAnalysisNotifyService({ users, devices: pushDevices, apns }),
    monthNotify: createMonthNotifyService({ devices: pushDevices, apns, users, runnerStats, now }),
    ownerAlerts,
    quietRunners: createQuietRunnerService({ users, coverage, zones, devices: pushDevices, apns, now }),
    accountLinking: createAccountLinkingService({ users, accounts, tokens, onSignUp: announceSignUp("strava") }),
    appleAccounts,
    appleSignIn: createAppleSignInService({ apple, appleAccounts, cipher, onSignUp: announceSignUp("apple") }),
    stravaDisconnect: createStravaDisconnectService({
      accounts,
      appleAccounts,
      strava,
      tokens,
      coverage,
      conquest,
      zones,
      reportError: console.error,
    }),
    accountDeletion: createAccountDeletionService({
      users,
      accounts,
      appleAccounts,
      apple,
      cipher,
      strava,
      tokens,
      reportError: console.error,
    }),
    runSync: createRunSyncService({
      accounts,
      activities,
      strava,
      tokens,
      coverage,
      users,
      now,
    }),
    stravaWebhook,
    stravaReview: createStravaReviewService({ accounts, activities, strava, tokens, webhook: stravaWebhook, now }),
    healthImport: createHealthImportService({ activities, users, coverage, runNotify, conquest, zones }),
    runUpload: createRunUploadService({
      activities,
      coverage,
      runNotify,
      conquest,
      zones,
      accounts,
      strava,
      tokens,
      importActivity: stravaWebhook.reconcileActivity,
    }),
  };
}

type Services = ReturnType<typeof buildServices>;

// Only the connection pool survives hot reloads. Services are rebuilt with the reloaded modules,
// otherwise `instanceof` checks would compare against stale class definitions in development.
const globalForDatabase = globalThis as typeof globalThis & { planetRunDatabase?: Database };

let services: Services | undefined;

// A connection belongs to the Durable Object that opened it, and objects can share this module: each has its own.
const servicesByObject = new WeakMap<object, Services>();

/** Composition root: the only place wiring concrete implementations together. */
export function getServices(): Services {
  const object = findDurableObject();
  if (object) {
    const own = servicesByObject.get(object) ?? buildServices(createDatabase(getServerEnv().DATABASE_URL));
    servicesByObject.set(object, own);
    return own;
  }
  globalForDatabase.planetRunDatabase ??= createDatabase(getServerEnv().DATABASE_URL);
  services ??= buildServices(globalForDatabase.planetRunDatabase);
  return services;
}
