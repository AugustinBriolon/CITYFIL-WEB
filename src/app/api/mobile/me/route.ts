import { NextResponse } from "next/server";
import { z } from "zod";

import { DEFAULT_RANKING_SCOPE, parseProfileVisibility, parseRankingScope } from "@/lib/conquest/visibility";
import { parseRunnerName } from "@/lib/account/runner-name";
import { toCoverageShare } from "@/lib/coverage/street-coverage";
import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { mobileSyncProgress, mobileSyncState } from "@/server/mobile/sync-state";
import { getServices } from "@/server/services";

/** Authenticated snapshot for the mobile home / coverage screens. */
export async function GET(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const services = getServices();
  const [cities, account, appleAccount, rematchPending, runsImported, badges, home] = await Promise.all([
    services.coverage.listCityCoverage(userOrError.id),
    services.accounts.findByUserId(userOrError.id),
    services.appleAccounts.findByUserId(userOrError.id),
    services.coverage.hasPendingMatch({ userId: userOrError.id }),
    services.activities.countForUser(userOrError.id),
    services.runnerStats.listBadges(userOrError.id),
    services.zones.getHome(userOrError.id),
  ]);

  // Read only: the app polls this every 2 s during an import, so it must never start work (ADR 0055). A chain
  // whose hop died is picked up by the watchdog cron.
  return NextResponse.json({
    user: {
      id: userOrError.id,
      displayName: userOrError.displayName,
      nameChosen: userOrError.nameChosen,
      avatarUrl: userOrError.avatarUrl,
      profileVisibility: userOrError.profileVisibility,
      resultsShared: userOrError.resultsSharedAt !== null,
      appearInRankings: userOrError.appearInRankings,
      rankingScope: parseRankingScope(userOrError.rankingScope) ?? DEFAULT_RANKING_SCOPE,
    },
    connections: { strava: Boolean(account), apple: Boolean(appleAccount) },
    sync: {
      ...mobileSyncState(account, userOrError, rematchPending),
      progress: mobileSyncProgress(runsImported, cities),
    },
    // Oldest first: the last one is the newest. The app marks its profile button until the runner has seen it.
    latestBadgeAt: badges.at(-1)?.unlockedAt.toISOString() ?? null,
    streak: home.streak,
    latestZone: home.latestZone,
    cities: cities.map((city) => ({
      areaId: city.areaId,
      name: city.name,
      status: city.status,
      share: toCoverageShare(city),
      coveredMeters: city.coveredMeters,
      totalMeters: city.totalMeters,
      bounds: city.bounds,
      importProgress: city.importProgress ?? null,
    })),
  });
}

const patchSchema = z
  .object({
    displayName: z.string().max(200).optional(),
    profileVisibility: z.enum(["public", "private"]).optional(),
    /** With a public profile: the app said what others will see, and the runner agreed (ADR 0112). */
    sharesResults: z.literal(true).optional(),
    // Expo tokens are about 40 characters: the bound only stops a client storing megabytes on its user row.
    expoPushToken: z.string().min(8).max(200).nullable().optional(),
    appearInRankings: z.boolean().optional(),
    rankingScope: z.enum(["everyone", "rivals"]).optional(),
    wornBadgeId: z.string().min(1).max(60).nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined));

/** Update the name picked, visibility, ranking preferences, the badge worn (null takes it off) and/or the Expo push token used when analysis finishes in the background. */
export async function PATCH(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const services = getServices();
  const name = parsed.data.displayName === undefined ? undefined : parseRunnerName(parsed.data.displayName);
  // First, as the changes that can be refused: nothing else is saved when one is.
  if (name === null) return NextResponse.json({ error: "name_refused" }, { status: 422 });
  if (parsed.data.wornBadgeId !== undefined) {
    const held = await services.runnerStats.wearBadge(userOrError.id, parsed.data.wornBadgeId);
    if (!held) return NextResponse.json({ error: "badge_not_held" }, { status: 409 });
  }
  if (name) await services.users.chooseName(userOrError.id, name);
  if (parsed.data.profileVisibility) {
    const visibility = parseProfileVisibility(parsed.data.profileVisibility);
    if (!visibility) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    await services.conquest.setVisibility(userOrError.id, visibility, parsed.data.sharesResults);
  }
  const { appearInRankings, rankingScope } = parsed.data;
  if (appearInRankings !== undefined || rankingScope !== undefined) {
    await services.users.updateRankingPreferences(userOrError.id, {
      ...(appearInRankings !== undefined && { appearInRankings }),
      ...(rankingScope !== undefined && { rankingScope }),
    });
  }
  if (parsed.data.expoPushToken !== undefined) {
    await services.users.updatePushToken(userOrError.id, parsed.data.expoPushToken);
  }

  const user = await services.users.findById(userOrError.id);
  return NextResponse.json({
    profileVisibility: user?.profileVisibility ?? userOrError.profileVisibility,
    appearInRankings: user?.appearInRankings ?? userOrError.appearInRankings,
    rankingScope: user?.rankingScope ?? userOrError.rankingScope,
    expoPushTokenRegistered: Boolean(user?.expoPushToken),
  });
}
