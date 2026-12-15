-- has_role(r): true when the calling Supabase Auth user holds Role r in
-- staff_roles. SECURITY DEFINER so RLS policies can consult staff_roles
-- without recursing into staff_roles' own policies.
CREATE FUNCTION "public"."has_role"("r" "public"."role")
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM "public"."staff_roles" AS sr
    WHERE sr."staff_account_id" = (SELECT "auth"."uid"())
      AND sr."role" = r
  );
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."has_role"("public"."role") FROM PUBLIC, "anon";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."has_role"("public"."role") TO "authenticated", "service_role";
--> statement-breakpoint
-- Staff other than Admin may change only reviews.status (approve/reject).
-- Applies to signed-in users; service-role and migration sessions carry no
-- auth.uid() and are not restricted.
CREATE FUNCTION "public"."reviews_guard_status_only"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (SELECT "auth"."uid"()) IS NOT NULL
     AND NOT "public"."has_role"('admin')
     AND (NEW."id", NEW."booking_id", NEW."text", NEW."rating")
         IS DISTINCT FROM (OLD."id", OLD."booking_id", OLD."text", OLD."rating") THEN
    RAISE EXCEPTION 'only reviews.status may be changed by this role'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."reviews_guard_status_only"() FROM PUBLIC, "anon";
--> statement-breakpoint
CREATE TRIGGER "reviews_guard_status_only"
BEFORE UPDATE ON "public"."reviews"
FOR EACH ROW EXECUTE FUNCTION "public"."reviews_guard_status_only"();
