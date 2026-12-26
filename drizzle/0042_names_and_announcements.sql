-- Additive only (ADR 0103): whether a runner picked their name, and what was announced to everyone.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "name_chosen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "announcements" (
	"id" text PRIMARY KEY NOT NULL,
	"announced_at" timestamp with time zone DEFAULT now() NOT NULL
);
