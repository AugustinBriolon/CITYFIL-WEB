import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Postgres `bigint` read and written as a decimal string. Strava ids become 64-bit in June 2027, beyond what a
 * JavaScript number holds exactly, and drizzle's `bigint` only offers `number` or `bigint` (not JSON-serializable).
 */
const stravaId = customType<{ data: string; driverData: string | number }>({
  dataType: () => "bigint",
  fromDriver: (value) => String(value),
});

type GeometryType = "LineString" | "MultiPolygon" | "Point";

/** PostGIS geometry in WGS 84. Values are read and written with SQL functions, never as raw column data. */
const geometry = customType<{ data: string; config: { type: GeometryType } }>({
  dataType: (config) => `geometry(${config?.type ?? "Geometry"}, 4326)`,
});

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  displayName: text().notNull(),
  /** The runner picked `displayName` themselves: signing in with Strava again must not put theirs back (ADR 0103). */
  nameChosen: boolean().notNull().default(false),
  avatarUrl: text(),
  /** Public profiles appear on a city's hall of fame; private ones only to invited rivals. */
  profileVisibility: text().notNull().default("private"),
  /** When they agreed, told exactly what, to show their results to others (ADR 0112); null while anonymous. */
  resultsSharedAt: timestamp({ withTimezone: true }),
  /** Off: left out of every city ranking, title and "you were passed" push (ADR 0033). Own coverage stays. */
  appearInRankings: boolean().notNull().default(true),
  /** Which ranking a city opens on: "everyone" or "rivals" (only the runner's invited crew on that city). */
  rankingScope: text().notNull().default("everyone"),
  /**
   * "ranked", "held" or "excluded" (`RankingStatus`): anything but "ranked" leaves every board and title, like
   * `appearInRankings` off, but is set by an admin and not shown to the runner as their own choice (ADR 0047).
   */
  rankingStatus: text().notNull().default("ranked"),
  rankingStatusChangedAt: timestamp({ withTimezone: true }),
  /** Mobile sessions issued before this are refused (ADR 0050); null until an admin signs the runner out. */
  sessionsValidFrom: timestamp({ withTimezone: true }),
  /** Expo push token for "your streets are ready" when the first import finishes in the background. */
  expoPushToken: text(),
  /** Set while the first history + city analysis is in flight; cleared after the completion push. */
  analysisNotifyPending: boolean().notNull().default(false),
  /** Last "come back" reminder after a quiet spell; one per spell (the next run starts a new one). */
  nudgedAt: timestamp({ withTimezone: true }),
  ...timestamps,
});

/**
 * One Strava athlete is bound to exactly one user and vice versa
 * (primary key on athlete, unique constraint on user).
 */
export const stravaAccounts = pgTable("strava_accounts", {
  athleteId: stravaId().primaryKey(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  accessTokenEncrypted: text().notNull(),
  refreshTokenEncrypted: text().notNull(),
  tokenExpiresAt: timestamp({ withTimezone: true }).notNull(),
  lastSyncedAt: timestamp({ withTimezone: true }),
  /** Next Strava activity page to fetch during the first full-history import; null when idle. */
  historySyncPage: integer(),
  /** When Strava last refused activity access (the athlete unticked it at consent); null once a sync succeeds. */
  activityAccessDeniedAt: timestamp({ withTimezone: true }),
  /** When every stored Strava run was last read again (ADR 0114); null before the first time. */
  reviewedAt: timestamp({ withTimezone: true }),
  /** Stored runs Strava no longer gave at that review: kept, for the owner to decide. */
  unconfirmedRuns: integer(),
  ...timestamps,
});

/** One Apple account is bound to exactly one user and vice versa, like a Strava athlete. */
export const appleAccounts = pgTable("apple_accounts", {
  /** Apple's stable id of the account for this app. */
  subject: text().primaryKey(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Only kept to revoke the sign-in when the account is deleted, as Apple requires; null when not obtained. */
  refreshTokenEncrypted: text(),
  ...timestamps,
});

export const activities = pgTable(
  "activities",
  {
    stravaActivityId: stravaId().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text().notNull(),
    sportType: text().notNull(),
    startDate: timestamp({ withTimezone: true }).notNull(),
    distanceMeters: doublePrecision().notNull(),
    movingTimeSeconds: integer().notNull(),
    elevationGainMeters: doublePrecision().notNull(),
    summaryPolyline: text().notNull(),
    /**
     * The whole trace, from the activity's details (ADR 0052): unlike the summary it keeps the ends Strava hides
     * around the runner's home. Null: details not read yet; empty: read, and Strava had none. Only ever matched
     * against streets for its own runner, never drawn for anyone else.
     */
    fullPolyline: text(),
    /**
     * Where Strava says the activity came from, kept to tell a watch recording from a hand-made file later
     * (ADR 0047). Null: imported before these were kept, or not in the payload (`deviceName` is on details only).
     */
    manual: boolean(),
    flagged: boolean(),
    externalId: text(),
    uploadId: stravaId(),
    deviceName: text(),
    /** Null until the run has been matched against street segments; reset whenever the run changes. */
    coverageMatchedAt: timestamp({ withTimezone: true }),
    /**
     * Median distance from the trace's points to the nearest street, measured when the run is matched (ADR 0051).
     * A watch drifts a few metres; a trace drawn on a map sits on the street's centre line. Null when too few
     * points lie near a known street to say.
     */
    streetOffsetMeters: doublePrecision(),
    /**
     * Matched, street offset not measured since: the runner does not wait for a signal only the admin reads; it is
     * measured after the matching (ADR 0084).
     */
    streetOffsetPending: boolean().notNull().default(false),
    /**
     * Where the run comes from (ADR 0066): imported from Strava, or recorded in the app and stored by Cityfil under
     * a negative id from `recorded_run_ids`, a range Strava never uses.
     */
    source: text().$type<"strava" | "cityfil">().notNull().default("strava"),
    ...timestamps,
  },
  (table) => [
    index().on(table.userId, table.startDate),
    index("activities_street_offset_pending_idx")
      .on(table.stravaActivityId)
      .where(sql`${table.streetOffsetPending}`),
    uniqueIndex("activities_recorded_run_idx")
      .on(table.userId, table.externalId)
      .where(sql`${table.source} = 'cityfil'`),
  ],
);

/** Ids of runs recorded in the app: negative, so they never meet a Strava activity id. */
export const recordedRunIds = pgSequence("recorded_run_ids", { increment: -1, maxValue: -1, startWith: -1 });

/** Administrative area with street segments imported (costly; shared across athletes). */
export const areas = pgTable(
  "areas",
  {
    osmRelationId: bigint({ mode: "number" }).primaryKey(),
    name: text().notNull(),
    adminLevel: smallint().notNull(),
    boundary: geometry({ type: "MultiPolygon" }).notNull(),
    streetLengthMeters: doublePrecision().notNull(),
    /** Public address of the city page (`/fr/courir/{slug}`); set once, never changed (ADR 0037). */
    slug: text().unique(),
    /** OSM `ref:INSEE`, French communes only: gives the département. */
    inseeCode: text(),
    /** ISO 3166-1 alpha-2, from the boundary's position. */
    countryCode: text(),
    /** When the city's parks and waterways were last read from OSM (ADR 0062); null until then. */
    placesImportedAt: timestamp({ withTimezone: true }),
    /**
     * When the city's streets left the database because nobody runs there (ADR 0089); null while they are stored.
     * Its pages are kept frozen in the bucket, and a runner's arrival imports it again.
     */
    streetsArchivedAt: timestamp({ withTimezone: true }),
    /**
     * Named streets the city had when it was archived: they can no longer be counted, and a city page is only listed
     * from a number of them on (ADR 0037). Null while its streets are stored.
     */
    archivedStreetCount: integer(),
    ...timestamps,
  },
  (table) => [index().using("gist", table.boundary)],
);

/**
 * Where to run in a city besides its streets (ADR 0062): named parks, woods and waterways from OpenStreetMap, each
 * with the length of the city's paths it holds. Figures only, no geometry; rebuilt whole by the places import.
 */
export const cityPlaces = pgTable(
  "city_places",
  {
    areaId: bigint({ mode: "number" })
      .notNull()
      .references(() => areas.osmRelationId, { onDelete: "cascade" }),
    /** "park", "forest" or "water". */
    kind: text().notNull(),
    name: text().notNull(),
    /** Null for a waterway, which is a line. */
    areaSquareMeters: doublePrecision(),
    /** Paths inside the park or wood; car-free paths along the waterway. */
    pathMeters: doublePrecision().notNull(),
  },
  (table) => [primaryKey({ columns: [table.areaId, table.kind, table.name] })],
);

/**
 * Cheap boundary-only city registry (no street segments). Used to discover cities without Nominatim
 * and to decide which heavy street imports to queue — keeps Neon storage focused on streets we need.
 */
export const cityCatalog = pgTable(
  "city_catalog",
  {
    osmRelationId: bigint({ mode: "number" }).primaryKey(),
    name: text().notNull(),
    adminLevel: smallint().notNull(),
    boundary: geometry({ type: "MultiPolygon" }).notNull(),
    ...timestamps,
  },
  (table) => [index().using("gist", table.boundary)],
);

/** Street pieces of equal length, clipped to the area they belong to. */
export const streetSegments = pgTable(
  "street_segments",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    areaId: bigint({ mode: "number" })
      .notNull()
      .references(() => areas.osmRelationId, { onDelete: "cascade" }),
    osmWayId: bigint({ mode: "number" }).notNull(),
    name: text(),
    highway: text().notNull(),
    path: geometry({ type: "LineString" }).notNull(),
    lengthMeters: doublePrecision().notNull(),
    /** False for pedestrian connectors used only to navigate run plans. */
    countsForCoverage: boolean("counts_for_coverage").notNull().default(true),
    /** The neighbourhood it is in (`city_zones`); null until the city is split, and for connectors (ADR 0092). */
    zoneId: bigint({ mode: "number" }),
  },
  (table) => [index().using("gist", table.path), index().on(table.areaId)],
);

/**
 * The other carriageways of a street segment (ADR 0023): a run that matches one credits both. Derived from
 * `street_segments`, both directions stored.
 */
export const streetSegmentTwins = pgTable(
  "street_segment_twins",
  {
    segmentId: bigint({ mode: "number" })
      .notNull()
      .references(() => streetSegments.id, { onDelete: "cascade" }),
    twinId: bigint({ mode: "number" })
      .notNull()
      .references(() => streetSegments.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.segmentId, table.twinId] }), index().on(table.twinId)],
);

export const activityStreetSegments = pgTable(
  "activity_street_segments",
  {
    activityId: stravaId()
      .notNull()
      .references(() => activities.stravaActivityId, { onDelete: "cascade" }),
    segmentId: bigint({ mode: "number" })
      .notNull()
      .references(() => streetSegments.id, { onDelete: "cascade" }),
    /** Raw share of the segment length within the run corridor (ADR 0013). */
    coveredShare: doublePrecision().notNull().default(1),
  },
  (table) => [primaryKey({ columns: [table.activityId, table.segmentId] }), index().on(table.segmentId)],
);

/**
 * Cities a runner has been detected in. Street geometry lives in the shared `areas` /
 * `street_segments` tables so a second athlete who runs the same city reuses that analysis.
 */
export const userCities = pgTable(
  "user_cities",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    osmRelationId: bigint({ mode: "number" }).notNull(),
    name: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.osmRelationId] }), index().on(table.osmRelationId)],
);

/** Grid cells reverse-geocoded for this user (hit or permanent miss). Expired via TTL for retry. */
export const userGeocodeCells = pgTable(
  "user_geocode_cells",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cellKey: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.cellKey] })],
);

/** Global queue of cities whose streets still need to be fetched from Overpass into `areas`. */
export const cityImportQueue = pgTable("city_import_queue", {
  osmRelationId: bigint({ mode: "number" }).primaryKey(),
  name: text().notNull(),
  status: text().notNull().default("pending"),
  attempts: integer().notNull().default(0),
  lastError: text(),
  /** Higher values are imported first (this user's run count on that city). */
  priority: integer().notNull().default(0),
  ...timestamps,
});

/**
 * Grid cells of a city whose streets are being imported (see `area-repository.ts`). Cells the runners
 * ran through carry a higher priority and go first; rows are deleted once the city is complete.
 */
export const cityImportTiles = pgTable(
  "city_import_tiles",
  {
    osmRelationId: bigint({ mode: "number" })
      .notNull()
      .references(() => areas.osmRelationId, { onDelete: "cascade" }),
    tileX: integer().notNull(),
    tileY: integer().notNull(),
    status: text().notNull().default("pending"),
    priority: integer().notNull().default(0),
    /** Side of this cell: `tileX * tileDegrees` is its western edge. */
    tileDegrees: doublePrecision().notNull().default(0.04),
    /** How long Overpass took to answer for this cell. */
    fetchMs: integer(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.osmRelationId, table.tileX, table.tileY] })],
);

/**
 * First time a runner reached 100% of a city's streets. Never updated: later runs
 * compete for Keeper / Conqueror without moving Founder.
 */
export const cityConquests = pgTable(
  "city_conquests",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    areaId: bigint({ mode: "number" }).notNull(),
    completedAt: timestamp({ withTimezone: true }).notNull(),
    completionDistanceMeters: doublePrecision().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.areaId] }), index().on(table.areaId, table.completedAt)],
);

/**
 * A runner's figures for the global board (ADR 0044), refreshed after each coverage match. `season_meters` counts every
 * street run during `season_id` once, `season_new_meters` those never run before (ADR 0101); a row from an earlier month
 * reads as 0 for the current season.
 */
export const runnerStats = pgTable("runner_stats", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  uniqueMeters: doublePrecision().notNull(),
  communesExplored: integer().notNull(),
  citiesCompleted: integer().notNull(),
  seasonId: text().notNull(),
  seasonMeters: doublePrecision().notNull(),
  seasonNewMeters: doublePrecision().notNull().default(0),
  /** Weeks in a row with a new street, ending at `streakLastWeek`, a UTC Monday (`src/lib/conquest/streak.ts`). */
  streakWeeks: integer().notNull().default(0),
  streakLastWeek: text(),
  ...timestamps,
});

/** INSEE's districts (IRIS) of the French communes that have some: what neighbourhoods are made of (ADR 0094). */
export const districts = pgTable(
  "districts",
  {
    code: text().primaryKey(),
    inseeCode: text().notNull(),
    name: text().notNull(),
    boundary: geometry({ type: "MultiPolygon" }).notNull(),
  },
  // Paris, Lyon and Marseille are read by prefix.
  (table) => [index().on(table.inseeCode.op("text_pattern_ops"))],
);

/**
 * A city's neighbourhoods (ADR 0094). Made once and kept when
 * streets are imported again, so a conquest never changes shape.
 */
export const cityZones = pgTable(
  "city_zones",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    areaId: bigint({ mode: "number" })
      .notNull()
      .references(() => areas.osmRelationId, { onDelete: "cascade" }),
    name: text().notNull(),
    center: geometry({ type: "Point" }).notNull(),
    boundary: geometry({ type: "MultiPolygon" }).notNull(),
    streetLengthMeters: doublePrecision().notNull().default(0),
    ...timestamps,
  },
  (table) => [index().on(table.areaId)],
);

/** A neighbourhood conquered, kept for good. */
export const zoneConquests = pgTable(
  "zone_conquests",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    zoneId: bigint({ mode: "number" })
      .notNull()
      .references(() => cityZones.id, { onDelete: "cascade" }),
    conqueredAt: timestamp({ withTimezone: true }).notNull(),
    /** When runs Cityfil holds itself were enough: only then does it count for the Founder title. */
    ownConqueredAt: timestamp({ withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.zoneId] }), index().on(table.zoneId)],
);

/** A badge earned once and never taken back (ADR 0044); ids come from `earnedBadges`. */
export const runnerBadges = pgTable(
  "runner_badges",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    badgeId: text().notNull(),
    unlockedAt: timestamp({ withTimezone: true }).notNull(),
    /** Shown on the runner's photo (ADR 0098). Kept here, so only a badge that is held can be worn. */
    worn: boolean().notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.badgeId] }),
    uniqueIndex("runner_badges_one_worn_idx")
      .on(table.userId)
      .where(sql`${table.worn}`),
  ],
);

/**
 * A finished month of the season board, one row per runner who ran then: written again for a week, then final (ADR 0102).
 * The live month is computed from `runner_stats`; a past one is only ever read from here.
 */
export const runnerSeasonResults = pgTable(
  "runner_season_results",
  {
    seasonId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    meters: doublePrecision().notNull(),
    frozenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.seasonId, table.userId] })],
);

/** First of a finished month in a city, kept for good (ADR 0101). */
export const citySeasonChampions = pgTable(
  "city_season_champions",
  {
    seasonId: text().notNull(),
    areaId: bigint({ mode: "number" })
      .notNull()
      .references(() => areas.osmRelationId, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    meters: doublePrecision().notNull(),
  },
  (table) => [primaryKey({ columns: [table.areaId, table.seasonId] })],
);

/** First of a finished month in a neighbourhood (ADR 0105). */
export const zoneSeasonChampions = pgTable(
  "zone_season_champions",
  {
    seasonId: text().notNull(),
    zoneId: bigint({ mode: "number" })
      .notNull()
      .references(() => cityZones.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    meters: doublePrecision().notNull(),
  },
  (table) => [primaryKey({ columns: [table.zoneId, table.seasonId] })],
);

/** One-time link to become rivals on a city. */
export const cityInvites = pgTable(
  "city_invites",
  {
    token: text().primaryKey(),
    inviterId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    areaId: bigint({ mode: "number" }).notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.inviterId, table.areaId)],
);

/** Two runners who compare coverage on one city. userLow < userHigh. */
export const cityRivalries = pgTable(
  "city_rivalries",
  {
    areaId: bigint({ mode: "number" }).notNull(),
    userLow: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userHigh: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.areaId, table.userLow, table.userHigh] })],
);

/** App Review sign-in attempts, to cap guesses at the review code. `clientKey` is a keyed hash, never an address. */
export const reviewAccessAttempts = pgTable(
  "review_access_attempts",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    clientKey: text().notNull(),
    succeeded: boolean().notNull(),
    attemptedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.attemptedAt), index().on(table.clientKey, table.attemptedAt)],
);

/**
 * One row per use of a capped action (ADR 0049). `subjectKey` is a user id, or `ip:` plus a keyed hash of an
 * address for signed-out actions: never an address itself.
 */
export const usageEvents = pgTable(
  "usage_events",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    subjectKey: text().notNull(),
    action: text().notNull(),
    occurredAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index().on(table.occurredAt), index().on(table.subjectKey, table.action, table.occurredAt)],
);

/**
 * What `pg_stat_statements` held at each watchdog tick (ADR 0065). The database forgets it whenever it goes to
 * sleep; `statsSince` is when it last woke, so a query has one row per waking, holding its latest totals.
 */
export const queryStats = pgTable(
  "query_stats",
  {
    statsSince: timestamp({ withTimezone: true }).notNull(),
    queryId: bigint({ mode: "bigint" }).notNull(),
    /** Normalized text, constants replaced by `$n`: never a value of a runner. */
    query: text().notNull(),
    calls: bigint({ mode: "number" }).notNull(),
    totalExecMs: doublePrecision().notNull(),
    rows: bigint({ mode: "number" }).notNull(),
    sharedBlocksRead: bigint({ mode: "number" }).notNull(),
    capturedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.statsSince, table.queryId] })],
);

/**
 * Taps on the App Store button of the website, counted per day, page and language (ADR 0061). Counters only:
 * nothing about who tapped.
 */
export const storeTaps = pgTable(
  "store_taps",
  {
    day: date().notNull(),
    source: text().notNull(),
    locale: text().notNull(),
    taps: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.source, table.locale] })],
);

/** What was announced to every runner, by id ("start:2027-01"): a job delivered twice announces it once (ADR 0103). */
export const announcements = pgTable("announcements", {
  id: text().primaryKey(),
  announcedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Devices that accepted notifications, one row per APNs token. */
export const pushDevices = pgTable(
  "push_devices",
  {
    token: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The app's bundle id: Debug and App Store builds are two apps to APNs. */
    topic: text().notNull(),
    environment: text().$type<"sandbox" | "production">().notNull(),
    /** BCP 47 language of the device: numbers in a notification are written its way. */
    locale: text().notNull().default("en"),
    ...timestamps,
  },
  (table) => [index().on(table.userId)],
);

/**
 * A route a runner kept to run later: planned on one device, run from another. The plan is stored as the planner
 * returned it (streets and turns), so the phone reads a saved route exactly as it reads a fresh one.
 */
export const savedRoutes = pgTable(
  "saved_routes",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The city's OSM relation. No foreign key: re-importing a city must never delete a runner's routes. */
    areaId: bigint({ mode: "number" }).notNull(),
    cityName: text().notNull(),
    name: text().notNull(),
    pathMeters: integer().notNull(),
    targetMeters: integer().notNull(),
    shareGain: doublePrecision().notNull(),
    loop: boolean().notNull(),
    /** Bumped when the shape of `plan` changes, so an older app can skip what it cannot read. */
    schemaVersion: smallint().notNull().default(1),
    plan: jsonb().$type<unknown>().notNull(),
    ...timestamps,
  },
  (table) => [index().on(table.userId, table.createdAt)],
);

/**
 * A runner says a street cannot be run (private road, closed gate, works). Pending: their own planner avoids it.
 * Approved: the street stops counting for everyone. Keyed by city and OSM way, which survive a re-import;
 * segment ids do not.
 */
export const streetReports = pgTable(
  "street_reports",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The city's OSM relation. No foreign key: re-importing a city must never delete its reports. */
    areaId: bigint({ mode: "number" }).notNull(),
    osmWayId: bigint({ mode: "number" }).notNull(),
    streetName: text(),
    /** Where the runner tapped. */
    point: geometry({ type: "Point" }).notNull(),
    comment: text(),
    status: text().$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
    reviewedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index().on(table.status, table.createdAt),
    index().on(table.userId, table.areaId),
    unique().on(table.userId, table.areaId, table.osmWayId),
  ],
);

/**
 * One live chain of background hops per runner and chain (ADR 0055): a chain's first hop takes the lease, every
 * later hop extends it, the last one gives it back. A start while it is held is dropped.
 */
export const pipelineLeases = pgTable(
  "pipeline_leases",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chain: text().$type<"history" | "cities">().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.chain] })],
);

/**
 * What each runner has covered of each city (ADR 0059): the figures city lists and rankings read. Derived from
 * `activity_street_segments`, rewritten for a runner whenever their matches change; safe to rebuild at any time
 * with `pnpm coverage:refresh-city-coverage`. A runner with nothing matched in a city has no row.
 */
export const runnerCityCoverage = pgTable(
  "runner_city_coverage",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    areaId: bigint({ mode: "number" }).notNull(),
    /** Street metres with partial credit (ADR 0013). */
    coveredMeters: doublePrecision().notNull(),
    /** Street metres of segments fully covered: what decides a finished city. */
    strictCoveredMeters: doublePrecision().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.areaId] }), index().on(table.areaId)],
);

export type User = typeof users.$inferSelect;
export type StravaAccount = typeof stravaAccounts.$inferSelect;
export type AppleAccount = typeof appleAccounts.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type NewActivity = typeof activities.$inferInsert;
export type UserCity = typeof userCities.$inferSelect;
export type CityConquest = typeof cityConquests.$inferSelect;
export type CityInvite = typeof cityInvites.$inferSelect;
export type RunnerStats = typeof runnerStats.$inferSelect;
export type RunnerBadge = typeof runnerBadges.$inferSelect;
export type RunnerSeasonResult = typeof runnerSeasonResults.$inferSelect;
