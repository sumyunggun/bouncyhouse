ALTER TABLE "catalog_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "units" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "delivery_zones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "booking_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bookings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "inquiries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "staff_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "staff_roles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "content" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "quotes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "receipts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "catalog_items_public_select" ON "catalog_items" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "catalog_items_admin_all" ON "catalog_items" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "units_public_select" ON "units" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "units_admin_all" ON "units" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "delivery_zones_public_select" ON "delivery_zones" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "delivery_zones_admin_all" ON "delivery_zones" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "booking_items_public_insert" ON "booking_items" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "booking_items_admin_all" ON "booking_items" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "booking_items_accounting_select" ON "booking_items" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select public.has_role('accounting')));--> statement-breakpoint
CREATE POLICY "bookings_public_insert" ON "bookings" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "bookings_admin_all" ON "bookings" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "bookings_accounting_select" ON "bookings" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select public.has_role('accounting')));--> statement-breakpoint
CREATE POLICY "inquiries_public_insert" ON "inquiries" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "inquiries_admin_all" ON "inquiries" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "reviews_public_select_approved" ON "reviews" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("reviews"."status" = 'approved');--> statement-breakpoint
CREATE POLICY "reviews_admin_all" ON "reviews" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "reviews_content_writer_select" ON "reviews" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select public.has_role('content_writer')));--> statement-breakpoint
CREATE POLICY "reviews_content_writer_update" ON "reviews" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select public.has_role('content_writer'))) WITH CHECK ((select public.has_role('content_writer')));--> statement-breakpoint
CREATE POLICY "staff_accounts_self_select" ON "staff_accounts" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("staff_accounts"."id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "staff_accounts_admin_all" ON "staff_accounts" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "staff_roles_self_select" ON "staff_roles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("staff_roles"."staff_account_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "staff_roles_admin_all" ON "staff_roles" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "content_public_select" ON "content" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "content_admin_all" ON "content" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "content_content_writer_all" ON "content" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('content_writer'))) WITH CHECK ((select public.has_role('content_writer')));--> statement-breakpoint
CREATE POLICY "settings_public_select_whatsapp_number" ON "settings" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("settings"."key" = 'whatsapp_number');--> statement-breakpoint
CREATE POLICY "settings_admin_all" ON "settings" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "invoices_admin_all" ON "invoices" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "invoices_accounting_all" ON "invoices" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('accounting'))) WITH CHECK ((select public.has_role('accounting')));--> statement-breakpoint
CREATE POLICY "quotes_admin_all" ON "quotes" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "quotes_accounting_all" ON "quotes" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('accounting'))) WITH CHECK ((select public.has_role('accounting')));--> statement-breakpoint
CREATE POLICY "receipts_admin_all" ON "receipts" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "receipts_accounting_all" ON "receipts" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('accounting'))) WITH CHECK ((select public.has_role('accounting')));