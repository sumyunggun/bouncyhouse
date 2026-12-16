CREATE TYPE "public"."event_action" AS ENUM('insert', 'update', 'deactivate', 'reactivate');--> statement-breakpoint
CREATE TABLE "events_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "events_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid,
	"actor_roles" "role"[] DEFAULT '{}' NOT NULL,
	"table_name" text NOT NULL,
	"row_id" jsonb NOT NULL,
	"action" "event_action" NOT NULL,
	"changes" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bookings" RENAME COLUMN "created_at" TO "date_created";--> statement-breakpoint
ALTER TABLE "inquiries" RENAME COLUMN "created_at" TO "date_created";--> statement-breakpoint
ALTER TABLE "quotes" RENAME COLUMN "created_at" TO "date_created";--> statement-breakpoint
ALTER TABLE "bookings" ALTER COLUMN "date_created" SET DATA TYPE timestamp with time zone USING "date_created" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "inquiries" ALTER COLUMN "date_created" SET DATA TYPE timestamp with time zone USING "date_created" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "quotes" ALTER COLUMN "date_created" SET DATA TYPE timestamp with time zone USING "date_created" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "units" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "units" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "units" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "units" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "units" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_zones" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_zones" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "delivery_zones" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "delivery_zones" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "delivery_zones" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_roles" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_roles" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "staff_roles" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_roles" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "staff_roles" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "content" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "content" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "content" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "content" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "date_created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "date_modified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "modified_by" uuid;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE POLICY "events_log_admin_select" ON "events_log" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select public.has_role('admin')));--> statement-breakpoint
ALTER POLICY "catalog_items_public_select" ON "catalog_items" TO anon,authenticated USING ("catalog_items"."is_active");--> statement-breakpoint
ALTER POLICY "units_public_select" ON "units" TO anon,authenticated USING ("units"."is_active");--> statement-breakpoint
ALTER POLICY "delivery_zones_public_select" ON "delivery_zones" TO anon,authenticated USING ("delivery_zones"."is_active");--> statement-breakpoint
ALTER POLICY "booking_items_public_insert" ON "booking_items" TO anon,authenticated WITH CHECK ("booking_items"."is_active");--> statement-breakpoint
ALTER POLICY "booking_items_accounting_select" ON "booking_items" TO authenticated USING ((select public.has_role('accounting')) and "booking_items"."is_active");--> statement-breakpoint
ALTER POLICY "bookings_public_insert" ON "bookings" TO anon,authenticated WITH CHECK ("bookings"."status" = 'pending' and "bookings"."is_active");--> statement-breakpoint
ALTER POLICY "bookings_accounting_select" ON "bookings" TO authenticated USING ((select public.has_role('accounting')) and "bookings"."is_active");--> statement-breakpoint
ALTER POLICY "inquiries_public_insert" ON "inquiries" TO anon,authenticated WITH CHECK ("inquiries"."is_active");--> statement-breakpoint
ALTER POLICY "reviews_public_select_approved" ON "reviews" TO anon,authenticated USING ("reviews"."status" = 'approved' and "reviews"."is_active");--> statement-breakpoint
ALTER POLICY "reviews_content_writer_select" ON "reviews" TO authenticated USING ((select public.has_role('content_writer')) and "reviews"."is_active");--> statement-breakpoint
ALTER POLICY "reviews_content_writer_update" ON "reviews" TO authenticated USING ((select public.has_role('content_writer')) and "reviews"."is_active") WITH CHECK ((select public.has_role('content_writer')) and "reviews"."is_active");--> statement-breakpoint
ALTER POLICY "staff_accounts_self_select" ON "staff_accounts" TO authenticated USING ("staff_accounts"."id" = (select auth.uid()) and "staff_accounts"."is_active");--> statement-breakpoint
ALTER POLICY "staff_roles_self_select" ON "staff_roles" TO authenticated USING ("staff_roles"."staff_account_id" = (select auth.uid()) and "staff_roles"."is_active" and exists (select 1 from "public"."staff_accounts" as sa where sa."id" = "staff_roles"."staff_account_id" and sa."is_active"));--> statement-breakpoint
ALTER POLICY "content_public_select" ON "content" TO anon,authenticated USING ("content"."is_active");--> statement-breakpoint
ALTER POLICY "content_content_writer_all" ON "content" TO authenticated USING ((select public.has_role('content_writer')) and "content"."is_active") WITH CHECK ((select public.has_role('content_writer')) and "content"."is_active");--> statement-breakpoint
ALTER POLICY "settings_public_select_whatsapp_number" ON "settings" TO anon,authenticated USING ("settings"."key" = 'whatsapp_number' and "settings"."is_active");--> statement-breakpoint
ALTER POLICY "invoices_accounting_all" ON "invoices" TO authenticated USING ((select public.has_role('accounting')) and "invoices"."is_active") WITH CHECK ((select public.has_role('accounting')) and "invoices"."is_active");--> statement-breakpoint
ALTER POLICY "quotes_accounting_all" ON "quotes" TO authenticated USING ((select public.has_role('accounting')) and "quotes"."is_active") WITH CHECK ((select public.has_role('accounting')) and "quotes"."is_active");--> statement-breakpoint
ALTER POLICY "receipts_accounting_all" ON "receipts" TO authenticated USING ((select public.has_role('accounting')) and "receipts"."is_active") WITH CHECK ((select public.has_role('accounting')) and "receipts"."is_active");