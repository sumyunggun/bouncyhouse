-- Deactivating a Role in roles revokes it for every Staff Account holding
-- it, and reactivating it restores it.
--
-- held_roles(): the Roles the calling Supabase Auth user holds, which is
-- the one place that says what holding a Role means: an active staff_roles
-- row, on an active Staff Account, for a Role that is active in roles.
-- has_role() (every RLS policy), log_event() (events_log.actor_roles) and
-- the staff_roles_self_select policy (the app reading its own Roles) all
-- use it. SECURITY DEFINER so policies can consult staff_roles and roles
-- without recursing into their policies. It only ever reports the caller's
-- own Roles, which the caller may already read from staff_roles.
CREATE FUNCTION "public"."held_roles"()
RETURNS SETOF "public"."role"
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT sr."role"
  FROM "public"."staff_roles" AS sr
  JOIN "public"."staff_accounts" AS sa ON sa."id" = sr."staff_account_id"
  JOIN "public"."roles" AS r ON r."key" = sr."role"
  WHERE sr."staff_account_id" = (SELECT "auth"."uid"())
    AND sr."is_active"
    AND sa."is_active"
    AND r."is_active";
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."held_roles"() FROM PUBLIC, "anon";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."held_roles"() TO "authenticated", "service_role";
--> statement-breakpoint
-- has_role(r): true when the caller holds Role r (held_roles()).
CREATE OR REPLACE FUNCTION "public"."has_role"("r" "public"."role")
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM "public"."held_roles"() AS h WHERE h = r);
$$;
--> statement-breakpoint
-- log_event(): as in 0006_audit_triggers, but actor_roles is the Roles the
-- actor holds (held_roles()), so a Role deactivated in roles is not
-- recorded as held.
CREATE OR REPLACE FUNCTION "public"."log_event"()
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

  SELECT coalesce(array_agg(h ORDER BY h), '{}')
    INTO roles
    FROM "public"."held_roles"() AS h;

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
-- roles_keep_admin_active(): the admin Role is never inactive. Deactivating
-- it would revoke it from every Admin, and only Admin can reactivate a
-- Role, so nobody could undo it through the API. Applies to every session,
-- signed in or not.
CREATE FUNCTION "public"."roles_keep_admin_active"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW."key" = 'admin' AND NOT NEW."is_active" THEN
    RAISE EXCEPTION 'the admin Role cannot be deactivated: every Admin would lose access'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."roles_keep_admin_active"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE TRIGGER "roles_keep_admin_active" BEFORE INSERT OR UPDATE ON "public"."roles"
FOR EACH ROW EXECUTE FUNCTION "public"."roles_keep_admin_active"();
