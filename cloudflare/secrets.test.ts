/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { workerSecrets } from "./secrets.mjs";

describe("workerSecrets", () => {
  it("keeps the application's secrets and leaves out empty ones, Vercel's and the bucket's keys", () => {
    const values = { DATABASE_URL: "postgres://x", APNS_KEY_ID: "", VERCEL_OIDC_TOKEN: "t", R2_SECRET_ACCESS_KEY: "k" };

    expect(workerSecrets(values, () => "made up")).toEqual({ DATABASE_URL: "postgres://x", CRON_SECRET: "made up" });
  });

  it("keeps the file's own cron secret", () => {
    expect(workerSecrets({ CRON_SECRET: "mine" }, () => "made up")).toEqual({ CRON_SECRET: "mine" });
  });
});
