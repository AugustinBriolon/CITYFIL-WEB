import type { Activity, AppleAccount, NewActivity, StravaAccount, User } from "@/server/db/schema";
import type { AppleAccountRepository } from "@/server/repositories/apple-account-repository";
import type { ActivityRepository } from "@/server/repositories/activity-repository";
import { isSameRun } from "@/server/repositories/activity-repository";
import { recordedRunExternalIdIn } from "@/server/runs/recorded-run-id";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { UserRepository } from "@/server/repositories/user-repository";

/** In-memory stand-ins mirroring the Postgres repositories, cascade deletes included. */
export function createInMemoryRepositories() {
  const userRows = new Map<string, User>();
  const accountRows = new Map<string, StravaAccount>();
  const appleRows = new Map<string, AppleAccount>();
  const activityRows = new Map<string, Activity>();
  let nextUserNumber = 1;
  // Mirrors the row lock of rotateTokens: one rotation per athlete at a time.
  const rotationQueues = new Map<string, Promise<unknown>>();

  const users: UserRepository = {
    async findById(userId) {
      return userRows.get(userId);
    },
    async findByIds(userIds) {
      return [...new Set(userIds)].flatMap((id) => {
        const user = userRows.get(id);
        return user ? [user] : [];
      });
    },
    async updateProfile(userId, profile) {
      const user = userRows.get(userId);
      if (!user) return;
      userRows.set(userId, {
        ...user,
        ...profile,
        displayName: user.nameChosen ? user.displayName : profile.displayName,
      });
    },
    async chooseName(userId, displayName) {
      const user = userRows.get(userId);
      if (user) userRows.set(userId, { ...user, displayName, nameChosen: true });
    },
    async updateVisibility(userId, profileVisibility, agreedAt) {
      const user = userRows.get(userId);
      const resultsSharedAt = profileVisibility === "public" ? (agreedAt ?? user?.resultsSharedAt ?? null) : null;
      if (user) userRows.set(userId, { ...user, profileVisibility, resultsSharedAt });
    },
    async updateRankingPreferences(userId, preferences) {
      const user = userRows.get(userId);
      if (user) userRows.set(userId, { ...user, ...preferences });
    },
    async listRankingAbsences() {
      const all = [...userRows.values()];
      const optedOut = new Set(
        all.filter((user) => !user.appearInRankings || user.rankingStatus !== "ranked").map((user) => user.id),
      );
      const anonymous = all.filter((user) => !optedOut.has(user.id) && user.profileVisibility !== "public");
      return { optedOut, anonymous: new Set(anonymous.map((user) => user.id)) };
    },
    async updateRankingStatus(userId, rankingStatus, changedAt) {
      const user = userRows.get(userId);
      if (user) userRows.set(userId, { ...user, rankingStatus, rankingStatusChangedAt: changedAt });
    },
    async revokeSessions(userId, at) {
      const user = userRows.get(userId);
      if (user) userRows.set(userId, { ...user, sessionsValidFrom: at });
    },
    async updatePushToken(userId, expoPushToken) {
      const user = userRows.get(userId);
      if (user) userRows.set(userId, { ...user, expoPushToken });
    },
    async setAnalysisNotifyPending(userId, pending) {
      const user = userRows.get(userId);
      if (user) userRows.set(userId, { ...user, analysisNotifyPending: pending });
    },
    // shortcut: no push devices in memory, so every runner counts as reachable.
    async listQuietRunners({ quietSince, remindedBefore, givenUpBefore }, limit) {
      return [...userRows.values()]
        .flatMap((user) => {
          const starts = [...activityRows.values()].filter((run) => run.userId === user.id).map((run) => run.startDate);
          if (starts.length === 0 || user.analysisNotifyPending) return [];
          const lastRunAt = new Date(Math.max(...starts.map((date) => date.getTime())));
          const due =
            user.nudgedAt == null ||
            user.nudgedAt < lastRunAt ||
            (user.nudgedAt < remindedBefore && lastRunAt >= givenUpBefore);
          const quiet = lastRunAt < quietSince && due;
          return quiet ? [{ userId: user.id, lastRunAt }] : [];
        })
        .slice(0, limit);
    },
    async markNudged(userId, at) {
      const user = userRows.get(userId);
      if (user) userRows.set(userId, { ...user, nudgedAt: at });
    },
    async listAnalysisPendingIds(limit) {
      return [...userRows.values()]
        .filter((user) => user.analysisNotifyPending)
        .slice(0, limit)
        .map((user) => user.id);
    },
    async delete(userId) {
      userRows.delete(userId);
      for (const [athleteId, account] of accountRows) if (account.userId === userId) accountRows.delete(athleteId);
      for (const [subject, account] of appleRows) if (account.userId === userId) appleRows.delete(subject);
      for (const [id, activity] of activityRows) if (activity.userId === userId) activityRows.delete(id);
    },
  };

  function insertUser(profile: Pick<User, "displayName" | "avatarUrl">): User {
    const now = new Date();
    const user: User = {
      id: `user-${nextUserNumber++}`,
      ...profile,
      nameChosen: false,
      resultsSharedAt: null,
      profileVisibility: "private",
      appearInRankings: true,
      rankingScope: "everyone",
      rankingStatus: "ranked",
      rankingStatusChangedAt: null,
      sessionsValidFrom: null,
      expoPushToken: null,
      analysisNotifyPending: false,
      nudgedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    userRows.set(user.id, user);
    return user;
  }

  const appleAccounts: AppleAccountRepository = {
    async findBySubject(subject) {
      return appleRows.get(subject);
    },
    async findByUserId(userId) {
      return [...appleRows.values()].find((account) => account.userId === userId);
    },
    async createWithUser(profile, account) {
      const existing = appleRows.get(account.subject);
      if (existing) return existing.userId;
      const user = insertUser(profile);
      await appleAccounts.link(user.id, account);
      return user.id;
    },
    async link(userId, account) {
      if (appleRows.has(account.subject) || (await appleAccounts.findByUserId(userId))) return false;
      const now = new Date();
      appleRows.set(account.subject, { ...account, userId, createdAt: now, updatedAt: now });
      return true;
    },
    async updateRefreshToken(subject, refreshTokenEncrypted) {
      const account = appleRows.get(subject);
      if (account) appleRows.set(subject, { ...account, refreshTokenEncrypted });
    },
  };

  const accounts: StravaAccountRepository = {
    async findByAthleteId(athleteId) {
      return accountRows.get(athleteId);
    },
    async findByUserId(userId) {
      return [...accountRows.values()].find((account) => account.userId === userId);
    },
    async createWithUser(profile, account) {
      const user = insertUser(profile);
      await accounts.createForUser(user.id, account);
      return user;
    },
    async createForUser(userId, account) {
      if (accountRows.has(account.athleteId) || (await accounts.findByUserId(userId))) return false;
      const now = new Date();
      accountRows.set(account.athleteId, {
        ...account,
        userId,
        lastSyncedAt: null,
        historySyncPage: null,
        activityAccessDeniedAt: null,
        reviewedAt: null,
        unconfirmedRuns: null,
        createdAt: now,
        updatedAt: now,
      });
      return true;
    },
    async unlink(athleteId) {
      const account = accountRows.get(athleteId);
      if (!account) return;
      accountRows.delete(athleteId);
      for (const [id, run] of activityRows) {
        if (run.userId === account.userId && run.source === "strava") activityRows.delete(id);
      }
      const user = userRows.get(account.userId);
      if (user) userRows.set(user.id, { ...user, avatarUrl: null });
    },
    async updateTokens(athleteId, tokens) {
      const account = accountRows.get(athleteId);
      if (account) accountRows.set(athleteId, { ...account, ...tokens, activityAccessDeniedAt: null });
    },
    async rotateTokens(athleteId, rotate) {
      const previous = rotationQueues.get(athleteId) ?? Promise.resolve();
      const rotation = previous
        .catch(() => undefined)
        .then(async () => {
          const current = accountRows.get(athleteId);
          if (!current) return false;
          const tokens = await rotate(current);
          const latest = accountRows.get(athleteId);
          if (latest) accountRows.set(athleteId, { ...latest, ...tokens });
          return true;
        });
      rotationQueues.set(athleteId, rotation);
      return rotation;
    },
    async markSynced(athleteId, syncedAt) {
      const account = accountRows.get(athleteId);
      if (account)
        accountRows.set(athleteId, {
          ...account,
          lastSyncedAt: syncedAt,
          historySyncPage: null,
          activityAccessDeniedAt: null,
        });
    },
    async setHistorySyncPage(athleteId, page) {
      const account = accountRows.get(athleteId);
      if (account) accountRows.set(athleteId, { ...account, historySyncPage: page });
    },
    async markActivityAccessDenied(athleteId, deniedAt) {
      const account = accountRows.get(athleteId);
      if (account) accountRows.set(athleteId, { ...account, activityAccessDeniedAt: deniedAt });
    },
    async listReviewDue(before) {
      return [...accountRows.values()]
        .filter((account) => account.lastSyncedAt && account.historySyncPage === null)
        .filter((account) => !account.activityAccessDeniedAt && (!account.reviewedAt || account.reviewedAt < before))
        .sort((a, b) => (a.reviewedAt?.getTime() ?? 0) - (b.reviewedAt?.getTime() ?? 0));
    },
    async markReviewed(athleteId, reviewedAt, unconfirmedRuns) {
      const account = accountRows.get(athleteId);
      if (account) accountRows.set(athleteId, { ...account, reviewedAt, unconfirmedRuns });
    },
  };

  const activities: ActivityRepository = {
    async listByUser(userId) {
      return [...activityRows.values()].filter((activity) => activity.userId === userId);
    },
    async countForUser(userId) {
      return (await activities.listByUser(userId)).length;
    },
    async upsertMany(records: NewActivity[]) {
      const now = new Date();
      for (const record of records) {
        const recordedId = recordedRunExternalIdIn(record.externalId);
        const isRecordedCopy = [...activityRows.values()].some(
          (row) => row.source === "cityfil" && row.userId === record.userId && row.externalId === recordedId,
        );
        if (recordedId && isRecordedCopy) continue;
        const existing = activityRows.get(record.stravaActivityId);
        if (existing && existing.userId !== record.userId) continue;
        const traceUnchanged =
          existing?.summaryPolyline === record.summaryPolyline &&
          existing.distanceMeters === record.distanceMeters &&
          existing.movingTimeSeconds === record.movingTimeSeconds &&
          (record.fullPolyline ?? existing.fullPolyline) === existing.fullPolyline;
        activityRows.set(record.stravaActivityId, {
          createdAt: now,
          updatedAt: now,
          source: "strava",
          ...existing,
          ...record,
          // Like the SQL upsert: a payload without provenance keeps what an earlier one gave.
          manual: record.manual ?? existing?.manual ?? null,
          flagged: record.flagged ?? existing?.flagged ?? null,
          externalId: record.externalId ?? existing?.externalId ?? null,
          uploadId: record.uploadId ?? existing?.uploadId ?? null,
          deviceName: record.deviceName ?? existing?.deviceName ?? null,
          fullPolyline: record.fullPolyline ?? existing?.fullPolyline ?? null,
          coverageMatchedAt: traceUnchanged ? existing.coverageMatchedAt : null,
        } as Activity);
      }
    },
    async insertFromHealth(userId, records) {
      let stored = 0;
      for (const record of records) {
        const same = [...activityRows.values()].filter((row) => row.userId === userId && isSameRun(row, record));
        if (same.some((row) => row.source === "cityfil")) continue;
        same.forEach((row) => activityRows.delete(row.stravaActivityId));
        await activities.insertRecorded({ ...record, name: same[0]?.name ?? record.name });
        stored += 1;
      }
      return stored;
    },
    async insertRecorded(record) {
      const stored = [...activityRows.values()].find(
        (row) => row.source === "cityfil" && row.userId === record.userId && row.externalId === record.externalId,
      );
      if (stored) return stored.stravaActivityId;
      const id = String(-(1 + [...activityRows.keys()].filter((key) => Number(key) < 0).length));
      const now = new Date();
      activityRows.set(id, {
        flagged: null,
        uploadId: null,
        coverageMatchedAt: null,
        streetOffsetMeters: null,
        createdAt: now,
        updatedAt: now,
        ...record,
        stravaActivityId: id,
        source: "cityfil",
      } as Activity);
      return id;
    },
    async deleteForUser(userId, stravaActivityId) {
      if (activityRows.get(stravaActivityId)?.userId === userId) activityRows.delete(stravaActivityId);
    },
    async listWithoutFullTrace(limit, scope) {
      return [...activityRows.values()]
        .filter((activity) => {
          const account = [...accountRows.values()].find((candidate) => candidate.userId === activity.userId);
          if (!account || account.activityAccessDeniedAt) return false;
          return activity.fullPolyline == null && (!scope || activity.userId === scope.userId);
        })
        .slice(0, limit)
        .map((activity) => ({ id: activity.stravaActivityId, userId: activity.userId }));
    },
    async setFullTrace(stravaActivityId, fullPolyline) {
      const existing = activityRows.get(stravaActivityId);
      if (existing) activityRows.set(stravaActivityId, { ...existing, fullPolyline, coverageMatchedAt: null });
    },
  };

  return { users, accounts, appleAccounts, activities, userRows, accountRows, activityRows };
}
