ALTER TABLE "actual" ADD COLUMN "different_operator" text;--> statement-breakpoint
ALTER TABLE "actual" ADD COLUMN "different_service_name" text;--> statement-breakpoint
ALTER TABLE "actual" ADD COLUMN "different_departs_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "actual" ADD COLUMN "different_departs_tz" text;--> statement-breakpoint
ALTER TABLE "actual" ADD COLUMN "different_arrives_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "actual" ADD COLUMN "different_arrives_tz" text;--> statement-breakpoint
ALTER TABLE "actual" ADD CONSTRAINT "actual_different_departs_pair_check" CHECK (("actual"."different_departs_at" is null) = ("actual"."different_departs_tz" is null));--> statement-breakpoint
ALTER TABLE "actual" ADD CONSTRAINT "actual_different_arrives_pair_check" CHECK (("actual"."different_arrives_at" is null) = ("actual"."different_arrives_tz" is null));