-- roles (0008_roles): table grants, the audit and events-log triggers
-- every table carries, the rule that a Staff Account is only given an
-- active Role, and the three Roles themselves.
--
-- Grants: every signed-in user may select, insert and update, and RLS
-- decides which rows (staff read the active Roles, Admin manages them).
-- The public gets nothing, and no API role may delete.
REVOKE ALL ON TABLE "public"."roles" FROM "anon", "authenticated";
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "public"."roles" TO "authenticated";
--> statement-breakpoint
GRANT ALL ON TABLE "public"."roles" TO "service_role";
--> statement-breakpoint
CREATE TRIGGER "set_audit_columns" BEFORE INSERT OR UPDATE ON "public"."roles"
FOR EACH ROW EXECUTE FUNCTION "public"."set_audit_columns"();
--> statement-breakpoint
CREATE TRIGGER "log_event" AFTER INSERT OR UPDATE ON "public"."roles"
FOR EACH ROW EXECUTE FUNCTION "public"."log_event"();
--> statement-breakpoint
-- staff_roles_require_active_role(): a staff_roles row may only be made
-- active (inserted, reactivated or moved to another Role) for a Role that
-- is active in roles. Deactivating an assignment is always allowed.
-- SECURITY DEFINER so the check sees every Role whoever the caller is, and
-- callers who may not write staff_roles still get the RLS error.
CREATE FUNCTION "public"."staff_roles_require_active_role"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW."is_active"
     AND (TG_OP = 'INSERT' OR NEW."role" IS DISTINCT FROM OLD."role" OR NOT OLD."is_active")
     AND NOT EXISTS (
       SELECT 1 FROM "public"."roles" AS r WHERE r."key" = NEW."role" AND r."is_active"
     ) THEN
    RAISE EXCEPTION '% is not an active Role', NEW."role" USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."staff_roles_require_active_role"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE TRIGGER "staff_roles_require_active_role" BEFORE INSERT OR UPDATE ON "public"."staff_roles"
FOR EACH ROW EXECUTE FUNCTION "public"."staff_roles_require_active_role"();
--> statement-breakpoint
-- The Roles, described from what the RLS policies allow (docs/spec.md §2,
-- tests/rls/matrix.test.ts). Seeded before staff_roles.role references
-- roles.key (0010), so existing assignments stay valid.
INSERT INTO "public"."roles" ("key", "name", "description") VALUES
  ('admin', 'Admin',
   'Sees and changes everything: bookings, inquiries, the catalog, units, delivery zones, landing content, reviews, settings, quotes, invoices, receipts, Staff Accounts and their Roles, and this list of Roles. Sees inactive records everywhere and can deactivate and reactivate any of them. The only Role that reads the events log.'),
  ('content_writer', 'Content Writer',
   'Manages the landing-page content: adds, edits, deactivates and reactivates it. Reads every review, pending and rejected ones included, and approves or rejects them by changing their status only. Otherwise sees what the public sees, plus their own Staff Account and this list of Roles; no access to bookings, inquiries, quotes, invoices, receipts, other staff or the events log.'),
  ('accounting', 'Accounting',
   'Manages quotes, invoices and receipts: adds, edits, deactivates and reactivates them. Reads active bookings and their items, customer contact details included, but cannot change them. Otherwise sees what the public sees, plus their own Staff Account and this list of Roles; no access to inquiries, unapproved reviews, other staff or the events log.');
