import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { hashAdminPassword } from "./admin/admin-password";
import { parseServerEnv } from "./env";

const validEnv = {
  DATABASE_URL: "postgres://planet_run:planet_run@localhost:5433/planet_run",
  AUTH_SECRET: "a".repeat(44),
  STRAVA_CLIENT_ID: "12345",
  STRAVA_CLIENT_SECRET: "strava-secret",
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  STRAVA_WEBHOOK_VERIFY_TOKEN: "b".repeat(48),
};

describe("parseServerEnv", () => {
  it("accepts a complete environment", () => {
    expect(parseServerEnv(validEnv)).toMatchObject({ STRAVA_CLIENT_ID: "12345" });
  });

  it("reads the webhook subscription id as a number", () => {
    expect(
      parseServerEnv({ ...validEnv, STRAVA_WEBHOOK_SUBSCRIPTION_ID: "281734" }).STRAVA_WEBHOOK_SUBSCRIPTION_ID,
    ).toBe(281_734);
  });

  it.each(["", "abc", "-4"])("leaves the webhook open rather than failing on subscription id %j", (value) => {
    expect(parseServerEnv({ ...validEnv, STRAVA_WEBHOOK_SUBSCRIPTION_ID: value }).STRAVA_WEBHOOK_SUBSCRIPTION_ID).toBe(
      undefined,
    );
  });

  it("rejects an empty encryption key", () => {
    expect(() => parseServerEnv({ ...validEnv, TOKEN_ENCRYPTION_KEY: "" })).toThrow(/TOKEN_ENCRYPTION_KEY/);
  });

  it("rejects an encryption key of the wrong size", () => {
    expect(() => parseServerEnv({ ...validEnv, TOKEN_ENCRYPTION_KEY: randomBytes(16).toString("base64") })).toThrow(
      /32-byte/,
    );
  });

  it("lists every invalid variable without leaking values", () => {
    const attempt = () => parseServerEnv({ ...validEnv, AUTH_SECRET: "short-secret-value", DATABASE_URL: "" });

    expect(attempt).toThrow(/AUTH_SECRET/);
    expect(attempt).toThrow(/DATABASE_URL/);
    expect(attempt).not.toThrow(/short-secret-value/);
  });

  it("restores the line breaks of an APNs key pasted on one line", () => {
    const env = parseServerEnv({
      ...validEnv,
      APNS_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----",
    });
    expect(env.APNS_PRIVATE_KEY).toBe("-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----");
  });

  it("reads review access settings saved with spaces or a line break around them", () => {
    const env = parseServerEnv({
      ...validEnv,
      REVIEW_ACCESS_CODE: "  correct-horse-battery-staple-42\n",
      REVIEW_ACCESS_USER_ID: "11111111-1111-4111-8111-111111111111\n",
    });
    expect(env.REVIEW_ACCESS_CODE).toBe("correct-horse-battery-staple-42");
    expect(env.REVIEW_ACCESS_USER_ID).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("turns review access off, not the whole app, when its settings are invalid", () => {
    const env = parseServerEnv({ ...validEnv, REVIEW_ACCESS_CODE: "short", REVIEW_ACCESS_USER_ID: "not-a-uuid" });
    expect(env.REVIEW_ACCESS_CODE).toBeUndefined();
    expect(env.REVIEW_ACCESS_USER_ID).toBeUndefined();
    expect(env.AUTH_SECRET).toBe(validEnv.AUTH_SECRET);
  });

  it("turns the owner's alerts off, not the whole app, when their account id is invalid", () => {
    expect(parseServerEnv({ ...validEnv, OWNER_USER_ID: "not-a-uuid" }).OWNER_USER_ID).toBeUndefined();
  });

  it("accepts a generated admin password hash and rejects a plain password", async () => {
    const hash = await hashAdminPassword("admin-password");

    expect(parseServerEnv({ ...validEnv, ADMIN_PASSWORD_HASH: hash }).ADMIN_PASSWORD_HASH).toBe(hash);
    expect(() => parseServerEnv({ ...validEnv, ADMIN_PASSWORD_HASH: "admin-password" })).toThrow(/ADMIN_PASSWORD_HASH/);
  });
});
