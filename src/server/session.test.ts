import { beforeEach, describe, expect, it, vi } from "vitest";

import { getCurrentUser, requireAdmin } from "./session";

const auth = vi.fn();
const users = { findById: vi.fn() };
const redirect = vi.fn((url: string) => {
  throw new Error(`redirect ${url}`);
});

vi.mock("@/auth", () => ({ auth: () => auth() }));
vi.mock("@/server/services", () => ({ getServices: () => ({ users }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));

const signedInAt = Date.parse("2026-12-10T12:00:00Z");

describe("getCurrentUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.mockResolvedValue({ user: { id: "ada", signedInAt } });
  });

  it("returns the runner of a session signed in after their sessions were last revoked", async () => {
    users.findById.mockResolvedValue({ id: "ada", sessionsValidFrom: new Date(signedInAt - 1) });

    expect(await getCurrentUser()).toMatchObject({ id: "ada" });
  });

  it("treats a session signed in before a sign-out everywhere as signed out", async () => {
    users.findById.mockResolvedValue({ id: "ada", sessionsValidFrom: new Date(signedInAt + 1) });

    expect(await getCurrentUser()).toBeNull();
  });

  it("keeps cookies older than the sign-in claim for runners never signed out everywhere", async () => {
    auth.mockResolvedValue({ user: { id: "ada", signedInAt: 0 } });
    users.findById.mockResolvedValue({ id: "ada", sessionsValidFrom: null });

    expect(await getCurrentUser()).toMatchObject({ id: "ada" });
  });

  it("treats a deleted runner as signed out", async () => {
    users.findById.mockResolvedValue(undefined);

    expect(await getCurrentUser()).toBeNull();
  });
});

describe("requireAdmin", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lets a fresh admin session through", async () => {
    auth.mockResolvedValue({ user: { id: "", role: "admin", signedInAt: 0 } });

    await expect(requireAdmin()).resolves.toBeUndefined();
  });

  it("tells the admin a runner sign-in in the same browser ended their session", async () => {
    auth.mockResolvedValue({ user: { id: "ada", signedInAt } });

    await expect(requireAdmin()).rejects.toThrow("redirect /admin/login?reason=runner");
  });

  it("tells the admin their session expired", async () => {
    auth.mockResolvedValue({ user: { id: "", signedInAt: 0 } });

    await expect(requireAdmin()).rejects.toThrow("redirect /admin/login?reason=expired");
  });

  it("sends a visitor without a session to sign in, with no notice", async () => {
    auth.mockResolvedValue(null);

    await expect(requireAdmin()).rejects.toThrow(/^redirect \/admin\/login$/);
  });
});
