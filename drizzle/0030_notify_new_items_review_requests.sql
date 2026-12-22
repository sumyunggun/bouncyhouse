CREATE TABLE "review_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"date_created" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"date_modified" timestamp with time zone,
	"modified_by" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "review_requests_booking_id_unique" UNIQUE("booking_id"),
	CONSTRAINT "review_requests_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "review_requests_token_hash_sha256" CHECK ("review_requests"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "review_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "review_request_id" uuid;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN "notify_new_items" boolean;--> statement-breakpoint
ALTER TABLE "review_requests" ADD CONSTRAINT "review_requests_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_review_request_id_review_requests_id_fk" FOREIGN KEY ("review_request_id") REFERENCES "public"."review_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_review_request_id_unique" UNIQUE("review_request_id");--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_display_name_length" CHECK (char_length("reviews"."display_name") between 1 and 60);--> statement-breakpoint
CREATE POLICY "review_requests_admin_select" ON "review_requests" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select public.has_role('admin')));