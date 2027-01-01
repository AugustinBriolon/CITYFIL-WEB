import { beforeEach, describe, expect, it, vi } from "vitest";

import { createInMemoryRepositories } from "@tests/fakes/in-memory-repositories";
import { plainTextCipher } from "@tests/fakes/plain-text-cipher";

import { createAppleSignInService } from "./apple-sign-in-service";

const request = { identityToken: "token", nonce: "nonce", authorizationCode: "code", displayName: "Ada" };

describe("createAppleSignInService", () => {
  let repositories: ReturnType<typeof createInMemoryRepositories>;
  let service: ReturnType<typeof createAppleSignInService>;
  const apple = {
    verifySubject: vi.fn<(token: string, nonce: string) => Promise<string | null>>(),
    exchangeCode: vi.fn<(code: string) => Promise<string | null>>(),
    revoke: vi.fn(async () => {}),
  };

  const onSignUp = vi.fn();

  beforeEach(() => {
    onSignUp.mockReset();
    repositories = createInMemoryRepositories();
    apple.verifySubject.mockReset().mockResolvedValue("apple-1");
    apple.exchangeCode.mockReset().mockResolvedValue("refresh");
    service = createAppleSignInService({
      apple,
      appleAccounts: repositories.appleAccounts,
      cipher: plainTextCipher,
      onSignUp,
    });
  });

  it("creates one runner, then opens the same one without the name Apple only gives once", async () => {
    const first = await service.signIn(request);
    const second = await service.signIn({ ...request, displayName: undefined });

    expect(second).toBe(first);
    expect(onSignUp.mock.calls).toEqual([[first]]);
    expect(repositories.userRows.size).toBe(1);
    expect(await repositories.users.findById(first!)).toMatchObject({ displayName: "Ada" });
    expect(await repositories.appleAccounts.findBySubject("apple-1")).toMatchObject({
      refreshTokenEncrypted: "enc(refresh)",
    });
  });

  it("creates nobody from a token that is not valid", async () => {
    apple.verifySubject.mockResolvedValue(null);

    expect(await service.signIn(request)).toBeNull();
    expect(repositories.userRows.size).toBe(0);
  });

  it("keeps the revocation token it has when Apple gives no new one", async () => {
    await service.signIn(request);
    apple.exchangeCode.mockResolvedValue(null);
    await service.signIn(request);

    expect(await repositories.appleAccounts.findBySubject("apple-1")).toMatchObject({
      refreshTokenEncrypted: "enc(refresh)",
    });
  });

  it("names a runner who shares no name", async () => {
    const userId = await service.signIn({ ...request, displayName: "" });

    expect(await repositories.users.findById(userId!)).toMatchObject({ displayName: "Runner" });
  });

  it("adds Apple to an account, but never one that opens another account", async () => {
    const owner = await service.signIn(request);
    apple.verifySubject.mockResolvedValue("apple-2");
    const other = await service.signIn(request);

    expect(await service.link(other!, request)).toBe("linked");
    expect(await service.link(owner!, request)).toBe("taken");
    apple.verifySubject.mockResolvedValue("apple-3");
    expect(await service.link(owner!, request)).toBe("taken");
  });
});
