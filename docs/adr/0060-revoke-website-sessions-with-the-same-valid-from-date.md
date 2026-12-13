# 60. Revoke website sessions with the same valid-from date

Date: 2026-12-13

## Status

Accepted

## Context

[ADR 0050](0050-revoke-mobile-sessions-with-a-valid-from-date.md) lets an admin sign a runner out of the iOS app
on every device: `users.sessions_valid_from` is set to now, and a mobile token issued before that date is refused.
The website was left out. Its Auth.js session cookie kept working until it expired, so a cookie left on a shared
computer or stolen from a browser could not be cut off, even after "Sign out everywhere".

Auth.js cannot reuse the mobile check as it stands. Its JWT is encrypted again each time the cookie is renewed, and
each renewal sets a new `iat`. The website's `iat` is therefore the last visit, not the sign-in, and checking it
against the valid-from date would let a stolen cookie that is still in use pass forever.

## Decision

We will put the Strava sign-in time in the session cookie as its own claim, `signedInAt` (epoch milliseconds). It is
set once in the `jwt` callback when the runner signs in, and kept unchanged by every renewal. `getCurrentUser`
treats a session as signed out when `isSessionRevoked(signedInAt, sessions_valid_from)` is true, the same function
the mobile API uses. Every page and server action already resolves the runner through `getCurrentUser`.

A cookie issued before this change has no `signedInAt` and is read as signed in at time 0. It keeps working while
its runner has no valid-from date, and stops at the first "Sign out everywhere". Nobody is signed out by the
release.

The admin button keeps its single action. It now ends sessions in the app and on the website alike.

## Options considered

### Option A — A sign-in time claim checked against the same date (chosen)

No migration and no extra query, since `getCurrentUser` already loads the user row. The website and the app share
one revocation date and one rule.

### Option B — Database sessions (`session: { strategy: "database" }`)

Revocation would delete rows, which is exact. But every page would cost one more query, the Auth.js adapter and its
tables would have to be added, and every runner would be signed out when the strategy changed.

### Option C — Check the JWT `iat`

Needs no new claim, but the check never fires: a renewed cookie always carries a fresh `iat`.

## Consequences

### Positive

- "Sign out everywhere" now ends website sessions too, at the next request.
- One rule, `isSessionRevoked`, decides for the app and the website.

### Negative

- A revoked cookie still reaches the sign-in page, which treats it as signed out. The cookie stays in the browser
  until the runner signs in again or it expires. It no longer opens anything.
- The admin identity is not a runner and has no valid-from date. Its sessions stay limited by the admin freshness
  window ([ADR 0016](0016-admin-console-with-a-separate-password-identity.md)), not by this check.

### Neutral

- Runners still have no "sign out everywhere" button of their own. The admin console is the only way to set the
  date.

## References

- [ADR 0050](0050-revoke-mobile-sessions-with-a-valid-from-date.md)
- `src/auth.ts` (`jwt` and `session` callbacks), `src/server/session.ts` (`getCurrentUser`)
