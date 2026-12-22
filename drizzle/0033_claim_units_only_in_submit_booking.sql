-- claim_units_for_date(): as in drizzle/0019, but it now refuses any call
-- made outside submit_booking() (issue #58). It stays executable by anon
-- and authenticated, because submit_booking() is SECURITY INVOKER and
-- calls it under the caller's own rights, so a direct call through the
-- API used to hand back the ids of the free Units on a date and lock them
-- for the rest of that call. The public learns free counts only, through
-- item_availability().
--
-- It checks the app.submitting_booking flag that submit_booking() sets for
-- its own transaction, the same flag the bookings and booking_items insert
-- policies (drizzle/0015, drizzle/0016) and queue_booking_confirmation()
-- (drizzle/0028) check. The API cannot set it, and the check runs before
-- any Unit is read or locked. Signature, SECURITY DEFINER, search_path,
-- grants and what it returns inside submit_booking() are unchanged.
CREATE OR REPLACE FUNCTION "public"."claim_units_for_date"(
  "catalog_item_id" uuid,
  "event_date" date,
  "qty" integer
)
RETURNS SETOF uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(current_setting('app.submitting_booking', true), '') <> 'on' THEN
    RAISE EXCEPTION 'only submit_booking() may claim Units' USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT "u"."id"
  FROM "public"."units" "u"
  WHERE "u"."catalog_item_id" = claim_units_for_date.catalog_item_id
    AND "u"."is_active"
    AND NOT EXISTS (
      SELECT 1 FROM "public"."booking_item_units" "biu"
      WHERE "biu"."unit_id" = "u"."id" AND "biu"."event_date" = claim_units_for_date.event_date
    )
  ORDER BY "u"."id"
  LIMIT claim_units_for_date.qty
  FOR UPDATE OF "u" SKIP LOCKED;
END;
$$;
