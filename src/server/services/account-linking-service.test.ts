import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeStravaClient } from "@tests/fakes/fake-strava-client";
import { createInMemoryRepositories } from "@tests/fakes/in-memory-repositories";
import { plainTextCipher } from "@tests/fakes/plain-text-cipher";

import { createAccountLinkingService } from "./account-linking-service";
import { createStravaTokenService } from "./strava-token-service";

const signIn = {
  athleteId: "42",
  displayName: "Ada Lovelace",
  avatarUrl: "https://cdn.strava/ada.jpg",
  tokens: { accessToken: "access-1", refreshToken: "refresh-1", expiresAtEpochSeconds: 1_800_000_000 },
};

describe("createAccountLinkingService", () => {
  let repositories: ReturnType<typeof createInMemoryRepositories>;
  let service: ReturnType<typeof createAccountLinkingService>;

  const onSignUp = vi.fn();

  beforeEach(() => {
    onSignUp.mockReset();
    repositories = createInMemoryRepositories();
    const tokens = createStravaTokenService({
      accounts: repositories.accounts,
      strava: createFakeStravaClient(),
      cipher: plainTextCipher,
      now: () => new Date(),
    });
    service = createAccountLinkingService({
      users: repositories.users,
      accounts: repositories.accounts,
      tokens,
      onSignUp,
    });
  });

  it("creates a user bound to the athlete on first sign-in, storing tokens encrypted", async () => {
    const userId = await service.linkStravaAthlete(signIn);
    await service.linkStravaAthlete(signIn);

    expect(onSignUp.mock.calls).toEqual([[userId]]);
    expect(await repositories.users.findById(userId)).toMatchObject({ displayName: "Ada Lovelace" });
    expect(await repositories.accounts.findByAthleteId("42")).toMatchObject({
      userId,
      accessTokenEncrypted: "enc(access-1)",
      refreshTokenEncrypted: "enc(refresh-1)",
    });
  });

  it("returns the same user on later sign-ins and rotates tokens and profile", async () => {
    const firstUserId = await service.linkStravaAthlete(signIn);
    const secondUserId = await service.linkStravaAthlete({
      ...signIn,
      displayName: "Ada King",
      tokens: { ...signIn.tokens, accessToken: "access-2" },
    });

    expect(secondUserId).toBe(firstUserId);
    expect(repositories.userRows.size).toBe(1);
    expect(await repositories.users.findById(firstUserId)).toMatchObject({ displayName: "Ada King" });
    expect(await repositories.accounts.findByAthleteId("42")).toMatchObject({ accessTokenEncrypted: "enc(access-2)" });
  });

  it("lifts a recorded refusal of activity access when the athlete consents again", async () => {
    await service.linkStravaAthlete(signIn);
    await repositories.accounts.markActivityAccessDenied("42", new Date("2026-12-09T16:47:09Z"));

    await service.linkStravaAthlete(signIn);

    expect(await repositories.accounts.findByAthleteId("42")).toMatchObject({ activityAccessDeniedAt: null });
  });

  it("creates distinct users for distinct athletes", async () => {
    const adaId = await service.linkStravaAthlete(signIn);
    const graceId = await service.linkStravaAthlete({ ...signIn, athleteId: "7", displayName: "Grace Hopper" });
    expect(graceId).not.toBe(adaId);
  });

  it("adds Strava to an account opened with Apple, once", async () => {
    const userId = await repositories.appleAccounts.createWithUser(
      { displayName: "Ada", avatarUrl: null },
      { subject: "apple-1", refreshTokenEncrypted: null },
    );

    expect(await service.linkStravaToUser(userId, signIn)).toBe("linked");
    expect(await service.linkStravaToUser(userId, signIn)).toBe("linked");
    expect(await repositories.accounts.findByAthleteId("42")).toMatchObject({ userId });
    expect(repositories.userRows.size).toBe(1);
  });

  it("never moves an athlete who has their own account, nor a second athlete into one", async () => {
    const owner = await service.linkStravaAthlete(signIn);
    const other = await repositories.appleAccounts.createWithUser(
      { displayName: "Bo", avatarUrl: null },
      { subject: "apple-2", refreshTokenEncrypted: null },
    );

    expect(await service.linkStravaToUser(other, signIn)).toBe("taken");
    expect(await service.linkStravaToUser(owner, { ...signIn, athleteId: "43" })).toBe("taken");
    expect(await repositories.accounts.findByAthleteId("42")).toMatchObject({ userId: owner });
  });
});
