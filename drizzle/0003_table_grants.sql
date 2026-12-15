-- Table privileges for the Supabase API roles. Tables created by the
-- migrating role carry only TRUNCATE, REFERENCES, TRIGGER and MAINTAIN for
-- these roles by default; replace that with explicit least-privilege grants
-- that mirror the RLS matrix (docs/spec.md §2). RLS still decides which rows.
REVOKE ALL ON TABLE
  "public"."catalog_items", "public"."units", "public"."delivery_zones",
  "public"."content", "public"."settings", "public"."reviews",
  "public"."bookings", "public"."booking_items", "public"."inquiries",
  "public"."quotes", "public"."invoices", "public"."receipts",
  "public"."staff_accounts", "public"."staff_roles"
FROM "anon", "authenticated";
--> statement-breakpoint
-- Public visitors: read the storefront, submit bookings and inquiries.
GRANT SELECT ON TABLE
  "public"."catalog_items", "public"."units", "public"."content",
  "public"."delivery_zones", "public"."reviews", "public"."settings"
TO "anon";
--> statement-breakpoint
GRANT INSERT ON TABLE
  "public"."bookings", "public"."booking_items", "public"."inquiries"
TO "anon";
--> statement-breakpoint
-- Signed-in users: row access is decided per Role by RLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "public"."catalog_items", "public"."units", "public"."delivery_zones",
  "public"."content", "public"."settings", "public"."reviews",
  "public"."bookings", "public"."booking_items", "public"."inquiries",
  "public"."quotes", "public"."invoices", "public"."receipts",
  "public"."staff_accounts", "public"."staff_roles"
TO "authenticated";
--> statement-breakpoint
GRANT ALL ON TABLE
  "public"."catalog_items", "public"."units", "public"."delivery_zones",
  "public"."content", "public"."settings", "public"."reviews",
  "public"."bookings", "public"."booking_items", "public"."inquiries",
  "public"."quotes", "public"."invoices", "public"."receipts",
  "public"."staff_accounts", "public"."staff_roles"
TO "service_role";
