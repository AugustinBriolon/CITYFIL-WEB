# 69. Store city street files in Cloudflare R2

Date: 2026-12-15

## Status

Accepted. Completes [ADR 0068](0068-keep-city-streets-in-files-outside-the-database.md).

## Context

ADR 0068 keeps one street file per city outside the database and left the store open. The product owner has since
decided to move the product off Vercel step by step, towards Cloudflare, while the database stays on Neon. The first
store considered, Vercel Blob, would have added a Vercel-only service on the day that decision was taken.

The store's job is small: write one gzipped object per city (188 kB for Colombes), read it back by key, tell a
missing object from a failure. The application runs on Vercel today and must keep working there during the move.

## Decision

We will store the files in a Cloudflare R2 bucket, one object per city at `city-streets/<osm relation id>.json.gz`,
through R2's S3-compatible API.

`createR2CityStreetFiles` signs its two requests (GET and PUT) itself with AWS Signature Version 4 on `node:crypto`,
checked in a unit test against the worked example of the Amazon S3 API reference. It is built in the composition
root when `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` are all set; otherwise plans
read the database as before.

## Options considered

### Option A — Vercel Blob

Pros: one dashboard today, an official SDK. Cons: a new dependency on the host being left; a second migration of
the files later.

### Option B — Cloudflare R2 over its S3 API (chosen)

Pros: no egress fee on reads, reachable from Vercel now and from Workers later, no lock-in beyond S3's API. Cons:
credentials to create and rotate by hand; requests cross from Vercel to Cloudflare until the application moves.

### Option C — R2 with the AWS SDK

Pros: signing maintained by someone else. Cons: a large dependency for two calls on plain keys; the signing here is
forty lines with a published test vector.

## Consequences

### Positive

- City streets no longer depend on the host of the application, and reading them is not billed by volume.

### Negative

- The signing code only covers what the store sends: no query string, no key that needs escaping. Anything else has
  to extend it first.
- A leaked R2 token gives write access to the bucket; it must be scoped to this bucket only.

### Neutral

- Once the application runs on Workers, the same interface can be backed by an R2 binding with no credentials.

## References

- [ADR 0068](0068-keep-city-streets-in-files-outside-the-database.md)
- `src/server/streets/r2-city-street-files.ts`
