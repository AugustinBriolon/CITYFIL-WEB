-- Additive only: the one badge a runner wears on their photo, among those they hold.
ALTER TABLE "runner_badges" ADD COLUMN IF NOT EXISTS "worn" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "runner_badges_one_worn_idx" ON "runner_badges" USING btree ("user_id") WHERE "runner_badges"."worn";
