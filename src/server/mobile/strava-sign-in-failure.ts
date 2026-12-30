import { StravaApiError } from "@/server/strava/strava-client";

/** What the app is told when Strava does not hand over an athlete; it writes the sentence in the runner's language. */
export type StravaSignInFailure = "strava_full" | "exchange_failed";

/**
 * Strava answers 403 to an athlete beyond the number the application may connect: a bad code or secret is a 400 or
 * 401, and a deactivated application says so in its details.
 */
export function toStravaSignInFailure(error: unknown): StravaSignInFailure {
  const isFull = error instanceof StravaApiError && error.status === 403 && !error.isApplicationInactive;
  return isFull ? "strava_full" : "exchange_failed";
}
