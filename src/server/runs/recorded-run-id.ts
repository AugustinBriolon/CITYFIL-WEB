/**
 * The external id a run recorded in the app carries, in Cityfil and in the copy sent to Strava. The prefix predates
 * the Cityfil name; it stays so copies already on Strava keep matching.
 */
export function recordedRunExternalId(clientRunId: string): string {
  return `planet-run-${clientRunId}`;
}

/** The external id inside what Strava echoes back, which may carry a file extension after it. */
export function recordedRunExternalIdIn(stravaExternalId: string | null | undefined): string | null {
  return stravaExternalId?.match(/^planet-run-[A-Za-z0-9-]{8,64}/)?.[0] ?? null;
}

/** The external id of a run read from Apple Health; never sent to Strava. */
export function healthRunExternalId(workoutId: string): string {
  return `health-${workoutId.toLowerCase()}`;
}
