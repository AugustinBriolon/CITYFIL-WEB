# 93. Disconnect Strava from an account

Date: 2026-12-22

## Status

Accepted. Completes [ADR 0090](0090-sign-in-with-apple-beside-strava.md).

## Context

A runner could take Strava off Cityfil only by deleting their account, or from Strava's own settings. Apple's guideline
5.1.1(v) asks for a way to disconnect a social account inside the app. Letting an athlete leave an account must not let
their runs count in two accounts.

## Decision

- `DELETE /api/mobile/auth/strava/link` revokes Cityfil's access on Strava, then deletes the athlete, their photo link
  and every run imported from Strava, and recounts the runner's streets. Runs recorded in the app or read from Apple
  Health stay. Neighbourhoods and badges already earned stay too, as when Strava reports the revocation itself.
- It is refused (409) when the account does not also open with Apple: nobody could sign in to it again.
- One athlete, one account, at any time: `strava_accounts` keys on the athlete and is unique per user, so of two accounts
  linking the same athlete at once, one is refused. A disconnected athlete may join another account.
- Runs from Strava are stored only while their runner has a Strava account, checked under a lock in the same
  transaction. An import still in flight would otherwise write runs back after the disconnection, and keep them from the
  account the athlete joins next.
- Strava failing to revoke does not stop the disconnection, as for an account deletion.

## Options considered

### Option A — Delete the runs imported from Strava (chosen)

- Pros: nothing of an athlete stays in an account they left; the same runs never fill two maps.
- Cons: a map filled by Strava alone empties. The app says so before asking.

### Option B — Keep the runs

- Pros: the map stays.
- Cons: the same runs would block, or fill, the next account; Strava's terms ask for its data to be deleted.

## Consequences

- Connecting Strava again imports the history again.
- Signing in with a disconnected Strava, in the app or on the website, opens a new account. That athlete then belongs to
  it, and the first account cannot take them back until the new one lets them go.
