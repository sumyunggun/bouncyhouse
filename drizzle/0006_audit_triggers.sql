-- set_audit_columns(): the database, not the client, records who created
-- and last changed a row and when. Any value a client sent for these
-- columns is overwritten. auth.uid() is null for public visitors and for
-- sessions with no signed-in user (migrations, seeds), which record null.
CREATE FUNCTION "public"."set_audit_columns"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."date_created" := now();
    NEW."created_by" := (SELECT "auth"."uid"());
    NEW."date_modified" := NULL;
    NEW."modified_by" := NULL;
  ELSE
    NEW."date_created" := OLD."date_created";
    NEW."created_by" := OLD."created_by";
    NEW."date_modified" := now();
    NEW."modified_by" := (SELECT "auth"."uid"());
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."set_audit_columns"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
-- log_event(): appends one events_log row for every insert and update on
-- an audited table, whoever made it and however it arrived. SECURITY
-- DEFINER because no API role may write to events_log. row_id is the
-- primary key as an object (some keys are composite). changes is the new
-- row for an insert, otherwise only the changed columns with old and new
-- values; the audit columns are left out of both, so an update that changes
-- nothing else writes no event.
CREATE FUNCTION "public"."log_event"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  audit_columns CONSTANT text[] := ARRAY['date_created', 'created_by', 'date_modified', 'modified_by'];
  actor uuid := (SELECT "auth"."uid"());
  new_row jsonb := to_jsonb(NEW) - audit_columns;
  old_row jsonb;
  key jsonb;
  roles "public"."role"[];
  act "public"."event_action";
  diff jsonb;
BEGIN
  SELECT jsonb_object_agg(a.attname, new_row -> a.attname)
    INTO key
    FROM "pg_catalog"."pg_index" AS i
    JOIN "pg_catalog"."pg_attribute" AS a
      ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
   WHERE i.indrelid = TG_RELID AND i.indisprimary;

  SELECT coalesce(array_agg(sr."role" ORDER BY sr."role"), '{}')
    INTO roles
    FROM "public"."staff_roles" AS sr
    JOIN "public"."staff_accounts" AS sa ON sa."id" = sr."staff_account_id"
   WHERE sr."staff_account_id" = actor AND sr."is_active" AND sa."is_active";

  IF TG_OP = 'INSERT' THEN
    act := 'insert';
    diff := new_row;
  ELSE
    old_row := to_jsonb(OLD) - audit_columns;
    act := CASE
      WHEN OLD."is_active" AND NOT NEW."is_active" THEN 'deactivate'
      WHEN NOT OLD."is_active" AND NEW."is_active" THEN 'reactivate'
      ELSE 'update'
    END;
    SELECT coalesce(jsonb_object_agg(n.key, jsonb_build_object('old', old_row -> n.key, 'new', n.value)), '{}')
      INTO diff
      FROM jsonb_each(new_row) AS n
     WHERE n.value IS DISTINCT FROM old_row -> n.key;
    IF diff = '{}' THEN
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO "public"."events_log" ("actor_id", "actor_roles", "table_name", "row_id", "action", "changes")
  VALUES (actor, roles, TG_TABLE_NAME, key, act, diff);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."log_event"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'catalog_items', 'units', 'delivery_zones', 'content', 'settings', 'reviews',
    'bookings', 'booking_items', 'inquiries', 'quotes', 'invoices', 'receipts',
    'staff_accounts', 'staff_roles'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER "set_audit_columns" BEFORE INSERT OR UPDATE ON "public".%I '
      'FOR EACH ROW EXECUTE FUNCTION "public"."set_audit_columns"()',
      t
    );
    EXECUTE format(
      'CREATE TRIGGER "log_event" AFTER INSERT OR UPDATE ON "public".%I '
      'FOR EACH ROW EXECUTE FUNCTION "public"."log_event"()',
      t
    );
  END LOOP;
END
$$;
--> statement-breakpoint
-- Rows are deactivated (is_active = false), never deleted, through the API.
REVOKE DELETE ON TABLE
  "public"."catalog_items", "public"."units", "public"."delivery_zones",
  "public"."content", "public"."settings", "public"."reviews",
  "public"."bookings", "public"."booking_items", "public"."inquiries",
  "public"."quotes", "public"."invoices", "public"."receipts",
  "public"."staff_accounts", "public"."staff_roles"
FROM "anon", "authenticated";
--> statement-breakpoint
-- events_log is append-only and written only by log_event(): the API roles
-- may read it (RLS lets only Admin see rows) and nothing else.
REVOKE ALL ON TABLE "public"."events_log" FROM "anon", "authenticated", "service_role";
--> statement-breakpoint
GRANT SELECT ON TABLE "public"."events_log" TO "authenticated", "service_role";
--> statement-breakpoint
REVOKE ALL ON SEQUENCE "public"."events_log_id_seq" FROM "anon", "authenticated", "service_role";
--> statement-breakpoint
-- has_role(r): as in 0001_rls_functions, but a deactivated Role, or
-- any Role of a deactivated Staff Account, no longer counts.
CREATE OR REPLACE FUNCTION "public"."has_role"("r" "public"."role")
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM "public"."staff_roles" AS sr
    JOIN "public"."staff_accounts" AS sa ON sa."id" = sr."staff_account_id"
    WHERE sr."staff_account_id" = (SELECT "auth"."uid"())
      AND sr."role" = r
      AND sr."is_active"
      AND sa."is_active"
  );
$$;
