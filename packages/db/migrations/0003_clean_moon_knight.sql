ALTER TABLE "stay" ADD COLUMN "ticket_file_id" uuid;--> statement-breakpoint
ALTER TABLE "stay" ADD CONSTRAINT "stay_ticket_file_id_file_id_fk" FOREIGN KEY ("ticket_file_id") REFERENCES "public"."file"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stay_ticket_file_id_idx" ON "stay" USING btree ("ticket_file_id");