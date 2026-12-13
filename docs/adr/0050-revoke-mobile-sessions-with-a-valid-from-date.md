# 50. Revoke mobile sessions with a valid-from date

Date: 2026-12-10

## Status

Accepted. Extended to website sessions by [ADR 0060](0060-revoke-website-sessions-with-the-same-valid-from-date.md)

## Context

The iOS app holds a signed session token valid for 30 days. The server checked its signature, its expiry and that
the runner still exists, and nothing else: there was no way to end a session early. A lost phone or a leaked token
stayed good for up to a month, and the only remedies were deleting the runner's account or rotating `AUTH_SECRET`,
which signs every runner out of the app and the website at once.

## Decision

We will store, per runner, the date before which sessions no longer count: `users.sessions_valid_from`, null by
default. `requireMobileUser` refuses with 401 a token whose `iat` is earlier than that date
(`isSessionRevoked`). The admin console gets a "Sign out everywhere" button that sets the date to now.

- The check reads the user row every mobile request already loads: no extra query.
- Signing in again issues a token with a later `iat`, which passes. The runner loses nothing but the session.
- Being held or excluded from rankings ([ADR 0047](0047-activity-provenance-and-an-admin-hold-on-rankings.md)) does
  not sign a runner out: the two decisions are separate.
- A token without an `iat` claim is refused; every token the server has issued carries one.

## Options considered

### Option A — A valid-from date on the user (chosen)

One nullable column, no extra query, and it revokes every device at once, which is what a lost phone needs.
It cannot end one device's session and keep another's.

### Option B — A table of sessions, one row per token

Allows per-device revocation and a "your devices" screen, but adds a lookup and a write to every sign-in, a table to
prune, and a feature nobody asked for.

### Option C — Short-lived tokens with a refresh token

The standard answer, but the released iOS app has no refresh flow: it would sign every runner out when the short
token expires until a new build ships.

## Consequences

### Positive

- A leaked or stolen mobile session can be ended in one click, without touching the runner's data or anyone else.
- No cost on the request path.

### Negative

- Website sessions (the Auth.js cookie, also 30 days) are not covered: they still end only at expiry or by deleting
  the account.
- `iat` is in whole seconds: a runner who signs in again within the same second as the sign-out is refused once more.
- Only an admin can trigger it; runners have no "sign out everywhere" of their own.

### Neutral

- The app treats the 401 like an expired session and sends the runner back to Strava sign-in.

## References

- [ADR 0016](0016-admin-console-with-a-separate-password-identity.md) — the admin console
- `src/server/mobile/session-token.ts`, `src/server/mobile/request-auth.ts`
