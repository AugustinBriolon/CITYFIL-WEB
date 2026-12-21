# 90. Sign in with Apple beside Strava

Date: 2026-12-22

## Status

Accepted. Amends [ADR 0003](0003-sign-in-with-strava-only-and-encrypt-provider-tokens.md): Strava is no longer the only
way into an account.

## Context

A runner could only have an account through Strava, whose application is limited in how many athletes it may connect,
and since [ADR 0066](0066-store-runs-recorded-in-the-app.md) Cityfil stores runs of its own. The app needs a sign-in
that does not depend on Strava.

## Decision

- `apple_accounts` binds one Apple account to one user, as `strava_accounts` does for an athlete. A user has either or
  both.
- `POST /api/mobile/auth/apple` takes the identity token the app got from Apple. The server checks its signature against
  Apple's published keys, its issuer, that it was made for this app, and that it carries the hash of this sign-in's
  nonce. Signed out, it opens or creates the account and answers a session; with a session, it adds Apple to that
  account.
- Strava is added to an account opened with Apple through the same OAuth pages, but nothing is linked in the browser:
  the callback hands Strava's unused code back to the app, wrapped and bound to its PKCE verifier, and
  `POST /api/mobile/auth/strava/link` finishes with the app's session. Linking in the callback would let someone send a
  prepared link and receive another runner's Strava in their own account.
- An athlete or Apple account already bound to another user is refused (409). Two accounts are never merged.
- When a runner revokes Cityfil on Strava, the user is still deleted if Strava was their only sign-in. With Apple, only
  the Strava account and the runs imported from it go.
- Apple asks that deleting an account revokes its sign-in. That takes a signing key (`APPLE_SIGN_IN_KEY_ID`,
  `APPLE_SIGN_IN_PRIVATE_KEY`, with `APNS_TEAM_ID`); without it, signing in works and the revocation is skipped.

## Options considered

### Option A — Apple, checked by our own route (chosen)

- Pros: native sheet, no password, no email kept; mobile sessions already do not care who signed the runner in.
- Cons: iPhone only for now; one more key to hold.

### Option B — E-mail links

- Pros: works everywhere.
- Cons: an e-mail provider, addresses to protect, and a slower first minute.

### Option C — Accounts without any sign-in

- Pros: nothing to ask.
- Cons: a lost phone loses the map, which is the whole product.

## Consequences

- An account opened with Apple cannot sign in on the website until Apple is offered there.
- A runner who opens a second account by mistake must delete one: there is no merge.
