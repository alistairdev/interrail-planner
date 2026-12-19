CREATE TABLE "manual_fx_rate" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"currency" char(3) NOT NULL,
	"rate_date" date NOT NULL,
	"rate" numeric NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fx_rates" DROP CONSTRAINT "fx_rates_source_check";--> statement-breakpoint
-- Manual rates now belong to a user. Old ones have no owner to move to, so they are dropped.
DELETE FROM "fx_rates" WHERE "source" = 'manual';--> statement-breakpoint
ALTER TABLE "manual_fx_rate" ADD CONSTRAINT "manual_fx_rate_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "manual_fx_rate_owner_currency_idx" ON "manual_fx_rate" USING btree ("owner_id","currency","rate_date");--> statement-breakpoint
ALTER TABLE "fx_rates" ADD CONSTRAINT "fx_rates_source_check" CHECK ("fx_rates"."source" in ('frankfurter'));