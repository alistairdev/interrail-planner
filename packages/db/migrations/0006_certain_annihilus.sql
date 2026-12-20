ALTER TABLE "trip" ADD COLUMN "travellers" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "trip" ADD CONSTRAINT "trip_travellers_check" CHECK ("trip"."travellers" >= 1);