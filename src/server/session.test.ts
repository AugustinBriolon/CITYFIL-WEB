import { beforeEach, describe, expect, it, vi } from "vitest";

import { getCurrentUser } from "./session";

const auth = vi.fn();
const users = { findById: vi.fn() };

vi.mock("@/auth", () => ({ auth: () => auth() }));
vi.mock("@/server/services", () => ({ getServices: () => ({ users }) }));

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
