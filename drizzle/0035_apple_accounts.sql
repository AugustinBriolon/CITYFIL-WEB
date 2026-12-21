-- Additive only: Sign in with Apple, so a runner no longer needs Strava to have an account.
CREATE TABLE IF NOT EXISTS "apple_accounts" (
	"subject" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"refresh_token_encrypted" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "apple_accounts_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "apple_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade
);
