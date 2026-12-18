CREATE TABLE "booking_item_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_item_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"event_date" date NOT NULL,
	"date_created" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"date_modified" timestamp with time zone,
	"modified_by" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "booking_item_units_unit_event_date" UNIQUE("unit_id","event_date")
);
--> statement-breakpoint
ALTER TABLE "booking_item_units" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "unit_price" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "idempotency_key" uuid;--> statement-breakpoint
ALTER TABLE "booking_item_units" ADD CONSTRAINT "booking_item_units_booking_item_id_booking_items_id_fk" FOREIGN KEY ("booking_item_id") REFERENCES "public"."booking_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_item_units" ADD CONSTRAINT "booking_item_units_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_idempotency_key_unique" UNIQUE("idempotency_key");--> statement-breakpoint
CREATE POLICY "booking_item_units_public_insert" ON "booking_item_units" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (coalesce(current_setting('app.submitting_booking', true), '') = 'on' and exists (select 1 from "units" where "units"."id" = "booking_item_units"."unit_id" and "units"."is_active") and "booking_item_units"."is_active");--> statement-breakpoint
CREATE POLICY "booking_item_units_admin_all" ON "booking_item_units" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "booking_item_units_accounting_select" ON "booking_item_units" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select public.has_role('accounting')) and "booking_item_units"."is_active");