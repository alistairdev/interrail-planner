CREATE TABLE "routing_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"response" jsonb NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "routing_usage" (
	"day" date PRIMARY KEY NOT NULL,
	"count" integer NOT NULL
);
