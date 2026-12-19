CREATE TABLE "account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "actual" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"trip_id" uuid NOT NULL,
	"type" text NOT NULL,
	"linked_id" uuid,
	"happened_at" timestamp with time zone NOT NULL,
	"happened_at_tz" text NOT NULL,
	"actual_arrival_at" timestamp with time zone,
	"actual_arrival_at_tz" text,
	"rating" integer,
	"note" text,
	"photo_file_id" uuid,
	CONSTRAINT "actual_type_check" CHECK ("actual"."type" in ('segment_taken', 'place_visited', 'day_spend')),
	CONSTRAINT "actual_rating_check" CHECK ("actual"."rating" is null or ("actual"."rating" >= 1 and "actual"."rating" <= 5)),
	CONSTRAINT "actual_arrival_pair_check" CHECK (("actual"."actual_arrival_at" is null) = ("actual"."actual_arrival_at_tz" is null))
);
--> statement-breakpoint
CREATE TABLE "apikey" (
	"id" uuid PRIMARY KEY NOT NULL,
	"config_id" text DEFAULT 'default' NOT NULL,
	"name" text,
	"start" text,
	"reference_id" uuid NOT NULL,
	"prefix" text,
	"key" text NOT NULL,
	"refill_interval" integer,
	"refill_amount" integer,
	"last_refill_at" timestamp with time zone,
	"enabled" boolean DEFAULT true,
	"rate_limit_enabled" boolean DEFAULT true,
	"rate_limit_time_window" integer DEFAULT 86400000,
	"rate_limit_max" integer DEFAULT 10,
	"request_count" integer DEFAULT 0,
	"remaining" integer,
	"last_request" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"permissions" text,
	"metadata" text
);
--> statement-breakpoint
CREATE TABLE "change_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"change_set_id" uuid NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"actor" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"before_json" jsonb,
	"after_json" jsonb NOT NULL,
	"is_undo" boolean NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "cost" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"trip_id" uuid NOT NULL,
	"stop_id" uuid,
	"category" text NOT NULL,
	"linked_type" text,
	"linked_id" uuid,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"gbp_minor" bigint NOT NULL,
	"rate" numeric NOT NULL,
	"rate_date" date NOT NULL,
	"rate_source" text NOT NULL,
	"status" text NOT NULL,
	CONSTRAINT "cost_category_check" CHECK ("cost"."category" in ('pass', 'reservation', 'transport', 'stay', 'food', 'activity', 'other')),
	CONSTRAINT "cost_rate_source_check" CHECK ("cost"."rate_source" in ('frankfurter', 'manual', 'actual')),
	CONSTRAINT "cost_status_check" CHECK ("cost"."status" in ('estimate', 'planned', 'booked', 'spent'))
);
--> statement-breakpoint
CREATE TABLE "file" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"filename" text NOT NULL,
	"mime" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"storage_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fx_rates" (
	"date" date NOT NULL,
	"base" char(3) NOT NULL,
	"currency" char(3) NOT NULL,
	"rate" numeric NOT NULL,
	CONSTRAINT "fx_rates_date_base_currency_pk" PRIMARY KEY("date","base","currency")
);
--> statement-breakpoint
CREATE TABLE "leg" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"trip_id" uuid NOT NULL,
	"from_stop_id" uuid NOT NULL,
	"to_stop_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"payment" text NOT NULL,
	"status" text NOT NULL,
	"notes" text,
	"chosen_option_ref" text,
	CONSTRAINT "leg_mode_check" CHECK ("leg"."mode" in ('train', 'bus', 'flight', 'ferry')),
	CONSTRAINT "leg_payment_check" CHECK ("leg"."payment" in ('pass', 'ticket')),
	CONSTRAINT "leg_status_check" CHECK ("leg"."status" in ('idea', 'check', 'confirmed', 'booked'))
);
--> statement-breakpoint
CREATE TABLE "pass" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"trip_id" uuid NOT NULL,
	"type" text NOT NULL,
	"class" integer NOT NULL,
	"travel_days" integer NOT NULL,
	"validity" text NOT NULL,
	"start_date" date,
	"notes" text,
	CONSTRAINT "pass_type_check" CHECK ("pass"."type" in ('global')),
	CONSTRAINT "pass_class_check" CHECK ("pass"."class" in (1, 2)),
	CONSTRAINT "pass_validity_check" CHECK ("pass"."validity" in ('P1M'))
);
--> statement-breakpoint
CREATE TABLE "place" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"subtype" text,
	"city" text,
	"country" text,
	"lat" double precision,
	"lon" double precision,
	"time_zone" text,
	"address" text,
	"priority" text,
	"status" text NOT NULL,
	"price_level" integer,
	"price_minor" bigint,
	"price_currency" char(3),
	"notes" text,
	"source" text NOT NULL,
	"meals" text[],
	"time_needed_minutes" integer,
	"booking_needed" boolean NOT NULL,
	"opening_notes" text,
	"opening_checked_at" timestamp with time zone,
	CONSTRAINT "place_kind_check" CHECK ("place"."kind" in ('stay', 'attraction', 'food', 'practical')),
	CONSTRAINT "place_priority_check" CHECK ("place"."priority" is null or "place"."priority" in ('must', 'maybe')),
	CONSTRAINT "place_status_check" CHECK ("place"."status" in ('unsorted', 'saved', 'rejected')),
	CONSTRAINT "place_price_level_check" CHECK ("place"."price_level" is null or "place"."price_level" in (1, 2, 3)),
	CONSTRAINT "place_source_check" CHECK ("place"."source" in ('manual', 'claude', 'hermes', 'link')),
	CONSTRAINT "place_meals_check" CHECK ("place"."meals" is null or "place"."meals" <@ array['breakfast', 'lunch', 'dinner', 'coffee', 'drinks']::text[]),
	CONSTRAINT "place_price_pair_check" CHECK (("place"."price_minor" is null) = ("place"."price_currency" is null))
);
--> statement-breakpoint
CREATE TABLE "place_link" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"place_id" uuid NOT NULL,
	"url" text NOT NULL,
	"label" text
);
--> statement-breakpoint
CREATE TABLE "plan_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"stop_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"date" date,
	"slot" text NOT NULL,
	"fixed_time" text,
	"booked" boolean NOT NULL,
	CONSTRAINT "plan_item_slot_check" CHECK ("plan_item"."slot" in ('morning', 'afternoon', 'evening', 'unscheduled'))
);
--> statement-breakpoint
CREATE TABLE "reservation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"segment_id" uuid NOT NULL,
	"required" text NOT NULL,
	"booked" boolean NOT NULL,
	"book_by_date" date,
	"opens_date" date,
	"reference" text,
	"coach" text,
	"seat" text,
	"ticket_file_id" uuid,
	CONSTRAINT "reservation_required_check" CHECK ("reservation"."required" in ('yes', 'no', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "segment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"leg_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"operator" text,
	"service_name" text,
	"from_station" text NOT NULL,
	"to_station" text NOT NULL,
	"from_lat" double precision,
	"from_lon" double precision,
	"to_lat" double precision,
	"to_lon" double precision,
	"departs_at" timestamp with time zone,
	"departs_tz" text,
	"arrives_at" timestamp with time zone,
	"arrives_tz" text,
	"uses_pass" boolean NOT NULL,
	"is_night" boolean NOT NULL,
	"geometry" text,
	"source" text NOT NULL,
	CONSTRAINT "segment_source_check" CHECK ("segment"."source" in ('manual', 'lookup')),
	CONSTRAINT "segment_departs_pair_check" CHECK (("segment"."departs_at" is null) = ("segment"."departs_tz" is null)),
	CONSTRAINT "segment_arrives_pair_check" CHECK (("segment"."arrives_at" is null) = ("segment"."arrives_tz" is null))
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" uuid NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "stay" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"stop_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"check_in_date" date NOT NULL,
	"check_out_date" date NOT NULL,
	"check_in_time" text,
	"free_cancel_until" timestamp with time zone,
	"free_cancel_until_tz" text,
	"reference" text,
	"status" text NOT NULL,
	CONSTRAINT "stay_status_check" CHECK ("stay"."status" in ('considering', 'booked', 'rejected')),
	CONSTRAINT "stay_free_cancel_pair_check" CHECK (("stay"."free_cancel_until" is null) = ("stay"."free_cancel_until_tz" is null))
);
--> statement-breakpoint
CREATE TABLE "stop" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"trip_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"city" text NOT NULL,
	"country" text NOT NULL,
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL,
	"time_zone" text NOT NULL,
	"nights" integer NOT NULL,
	"fixed_arrival_date" date,
	"fixed_departure_date" date,
	"budget_override" bigint,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "trip" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"name" text NOT NULL,
	"start_date" date,
	"base_currency" char(3) NOT NULL,
	"budget_total_minor" bigint NOT NULL,
	"home_country" char(2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actual" ADD CONSTRAINT "actual_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actual" ADD CONSTRAINT "actual_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actual" ADD CONSTRAINT "actual_photo_file_id_file_id_fk" FOREIGN KEY ("photo_file_id") REFERENCES "public"."file"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apikey" ADD CONSTRAINT "apikey_reference_id_user_id_fk" FOREIGN KEY ("reference_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_log" ADD CONSTRAINT "change_log_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost" ADD CONSTRAINT "cost_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost" ADD CONSTRAINT "cost_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost" ADD CONSTRAINT "cost_stop_id_stop_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file" ADD CONSTRAINT "file_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leg" ADD CONSTRAINT "leg_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leg" ADD CONSTRAINT "leg_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leg" ADD CONSTRAINT "leg_from_stop_id_stop_id_fk" FOREIGN KEY ("from_stop_id") REFERENCES "public"."stop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leg" ADD CONSTRAINT "leg_to_stop_id_stop_id_fk" FOREIGN KEY ("to_stop_id") REFERENCES "public"."stop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pass" ADD CONSTRAINT "pass_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pass" ADD CONSTRAINT "pass_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "place" ADD CONSTRAINT "place_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "place_link" ADD CONSTRAINT "place_link_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "place_link" ADD CONSTRAINT "place_link_place_id_place_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."place"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_item" ADD CONSTRAINT "plan_item_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_item" ADD CONSTRAINT "plan_item_stop_id_stop_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_item" ADD CONSTRAINT "plan_item_place_id_place_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."place"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_segment_id_segment_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."segment"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_ticket_file_id_file_id_fk" FOREIGN KEY ("ticket_file_id") REFERENCES "public"."file"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "segment" ADD CONSTRAINT "segment_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "segment" ADD CONSTRAINT "segment_leg_id_leg_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."leg"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay" ADD CONSTRAINT "stay_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay" ADD CONSTRAINT "stay_stop_id_stop_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay" ADD CONSTRAINT "stay_place_id_place_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."place"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stop" ADD CONSTRAINT "stop_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stop" ADD CONSTRAINT "stop_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip" ADD CONSTRAINT "trip_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "actual_owner_id_idx" ON "actual" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "actual_trip_id_idx" ON "actual" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "actual_photo_file_id_idx" ON "actual" USING btree ("photo_file_id");--> statement-breakpoint
CREATE INDEX "apikey_config_id_idx" ON "apikey" USING btree ("config_id");--> statement-breakpoint
CREATE INDEX "apikey_reference_id_idx" ON "apikey" USING btree ("reference_id");--> statement-breakpoint
CREATE INDEX "apikey_key_idx" ON "apikey" USING btree ("key");--> statement-breakpoint
CREATE INDEX "change_log_owner_id_idx" ON "change_log" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "change_log_owner_id_change_set_id_idx" ON "change_log" USING btree ("owner_id","change_set_id");--> statement-breakpoint
CREATE INDEX "cost_owner_id_idx" ON "cost" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "cost_trip_id_idx" ON "cost" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "cost_stop_id_idx" ON "cost" USING btree ("stop_id");--> statement-breakpoint
CREATE INDEX "file_owner_id_idx" ON "file" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "leg_owner_id_idx" ON "leg" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "leg_trip_id_idx" ON "leg" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "leg_from_stop_id_idx" ON "leg" USING btree ("from_stop_id");--> statement-breakpoint
CREATE INDEX "leg_to_stop_id_idx" ON "leg" USING btree ("to_stop_id");--> statement-breakpoint
CREATE INDEX "pass_owner_id_idx" ON "pass" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "pass_trip_id_idx" ON "pass" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "place_owner_id_idx" ON "place" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "place_link_owner_id_idx" ON "place_link" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "place_link_place_id_idx" ON "place_link" USING btree ("place_id");--> statement-breakpoint
CREATE INDEX "plan_item_owner_id_idx" ON "plan_item" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "plan_item_stop_id_idx" ON "plan_item" USING btree ("stop_id");--> statement-breakpoint
CREATE INDEX "plan_item_place_id_idx" ON "plan_item" USING btree ("place_id");--> statement-breakpoint
CREATE INDEX "reservation_owner_id_idx" ON "reservation" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "reservation_segment_id_idx" ON "reservation" USING btree ("segment_id");--> statement-breakpoint
CREATE INDEX "reservation_ticket_file_id_idx" ON "reservation" USING btree ("ticket_file_id");--> statement-breakpoint
CREATE INDEX "segment_owner_id_idx" ON "segment" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "segment_leg_id_idx" ON "segment" USING btree ("leg_id");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "stay_owner_id_idx" ON "stay" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "stay_stop_id_idx" ON "stay" USING btree ("stop_id");--> statement-breakpoint
CREATE INDEX "stay_place_id_idx" ON "stay" USING btree ("place_id");--> statement-breakpoint
CREATE INDEX "stop_owner_id_idx" ON "stop" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "stop_trip_id_idx" ON "stop" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "trip_owner_id_idx" ON "trip" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");