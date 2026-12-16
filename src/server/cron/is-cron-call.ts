import "server-only";

import { timingSafeEqual } from "node:crypto";

import { getServerEnv } from "@/server/env";

/** Whether a request carries the scheduled jobs' bearer token (`CRON_SECRET`), compared in constant time. */
export function isCronCall(request: Request): boolean {
  const secret = getServerEnv().CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
