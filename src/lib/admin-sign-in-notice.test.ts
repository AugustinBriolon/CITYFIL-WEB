import { describe, expect, it } from "vitest";

import { adminSignInNotice, adminSignInReason } from "./admin-sign-in-notice";

describe("adminSignInReason", () => {
  it("names a runner session that replaced the admin one", () => {
    expect(adminSignInReason({ id: "0b8f1d2e-0000-4000-8000-000000000000" })).toBe("runner");
  });

  it("names an admin session past its lifetime, which carries no runner id", () => {
    expect(adminSignInReason({ id: "" })).toBe("expired");
  });

  it("says nothing to a visitor without a session", () => {
    expect(adminSignInReason(undefined)).toBeNull();
  });
});

describe("adminSignInNotice", () => {
  it("explains each reason and that nothing was changed", () => {
    expect(adminSignInNotice("runner")).toMatch(/signed in as a runner.*Nothing was changed/);
    expect(adminSignInNotice(["expired"])).toMatch(/expired.*Nothing was changed/);
  });

  it("ignores missing or unknown reasons", () => {
    expect(adminSignInNotice(undefined)).toBeNull();
    expect(adminSignInNotice("toString")).toBeNull();
    expect(adminSignInNotice("<script>")).toBeNull();
  });
});
