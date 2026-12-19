-- A city nobody runs in keeps its row and page, not its streets: a runner's arrival imports them again (ADR 0089).
ALTER TABLE "areas" ADD COLUMN IF NOT EXISTS "streets_archived_at" timestamp with time zone;
