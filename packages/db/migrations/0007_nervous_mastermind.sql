ALTER TABLE "pass" DROP CONSTRAINT "pass_validity_check";--> statement-breakpoint
ALTER TABLE "pass" ADD COLUMN "continuous" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pass" ADD CONSTRAINT "pass_validity_check" CHECK ("pass"."validity" in ('P15D', 'P22D', 'P1M', 'P2M', 'P3M'));