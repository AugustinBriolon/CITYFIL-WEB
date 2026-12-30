# 107. Delete an account only when Strava refuses its own grant

Date: 2026-12-30

## Status

Accepted. Narrows how [ADR 0005](0005-import-runs-from-summary-polylines-and-verify-webhooks.md) confirms a departure.

## Context

Strava's webhook events are unsigned, so a deauthorization is confirmed by refreshing the athlete's token. Any 400, 401
or 403 read as "this runner left", and an account that only opens with Strava was deleted on it. Strava answers with the
same codes when it deactivates the application or refuses its secret: those hit every athlete at once. Had it also sent
the events, every Strava-only account would have gone, for a fault that was not theirs.

## Decision

**A departure is a 400 or 401 whose details say `invalid` about something other than the `Application`**, as Strava does
for a refresh token (`RefreshToken`, `refresh_token`, `invalid`). Every other refusal is an error: logged, nothing deleted.

## Options considered

- **Exclude only the deactivated application.** Smaller, but a wrong secret or an answer not seen yet still deletes.
- **Suspend, then delete after some days.** Safest, but it needs a state, a job and a screen, and the privacy policy
  promises deletion on departure.

## Consequences

- A fault of the application deletes nobody.
- If Strava words a real departure differently, that account stays until it is deleted by hand. The log says so:
  "Failed to process Strava webhook event".
- The wording comes from Strava's developer forum, not its documentation, and no real departure has been seen since.
