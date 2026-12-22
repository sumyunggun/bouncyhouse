-- item_availability(): for each active Catalog Item, how many of its
-- Units are free on event_date, so the products page can show what can
-- still be booked before a Booking is submitted (issue #36).
--
-- It answers with counts only: the Catalog Item, whether it tracks Units,
-- and how many are free. Never which Unit, Booking or Customer. The public
-- may not read booking_item_units (GLOSSARY.md "Booking", docs/spec.md
-- §2), so it runs SECURITY DEFINER to count rows the caller cannot see.
--
-- It counts the way submit_booking() claims for the public:
-- - a Catalog Item tracks Units when it has at least one active Unit; one
--   with none is booked without a Unit and is never short (tracks_units
--   false, free_units null);
-- - a Unit is free on a date when it is active and no booking_item_units
--   row holds it for that date, active or not, as claim_units_for_date()
--   and the (unit_id, event_date) unique constraint see it.
--
-- The answer is advisory: submit_booking() claims Units itself and refuses
-- with "Not enough available for that date" when they have gone since.
--
-- Dates before today or more than two years ahead are refused, so the
-- function cannot be used to sweep the booking history or far future.
CREATE FUNCTION "public"."item_availability"("event_date" date)
RETURNS TABLE ("catalog_item_id" uuid, "tracks_units" boolean, "free_units" integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF item_availability.event_date IS NULL
     OR item_availability.event_date < current_date
     OR item_availability.event_date > (current_date + interval '2 years')::date THEN
    RAISE EXCEPTION 'Choose an event date from today up to two years ahead'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  RETURN QUERY
  SELECT
    "c"."id",
    count("u"."id") > 0,
    CASE WHEN count("u"."id") > 0 THEN
      (count("u"."id") FILTER (
        WHERE NOT EXISTS (
          SELECT 1 FROM "public"."booking_item_units" "biu"
          WHERE "biu"."unit_id" = "u"."id" AND "biu"."event_date" = item_availability.event_date
        )
      ))::integer
    END
  FROM "public"."catalog_items" "c"
  LEFT JOIN "public"."units" "u" ON "u"."catalog_item_id" = "c"."id" AND "u"."is_active"
  WHERE "c"."is_active"
  GROUP BY "c"."id";
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."item_availability"(date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."item_availability"(date) TO "anon", "authenticated", "service_role";
