ALTER TABLE "api_token" DROP CONSTRAINT "api_token_scopes_check";--> statement-breakpoint
ALTER TABLE "api_token" ALTER COLUMN "scopes" SET DATA TYPE text[] USING ARRAY["scopes"];--> statement-breakpoint
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_scopes_check" CHECK ("api_token"."scopes" is null or "api_token"."scopes" <@ array['read', 'write']::text[]);