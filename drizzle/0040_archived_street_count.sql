-- Additive only: how many named streets a city had when its streets were archived, so its page stays listed (ADR 0089).
ALTER TABLE "areas" ADD COLUMN IF NOT EXISTS "archived_street_count" integer;
