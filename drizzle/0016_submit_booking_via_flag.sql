-- submit_booking() now marks its own transaction before either insert, so
-- the public insert policies on bookings and booking_items (drizzle/0015)
-- can tell a submit_booking() insert from a direct one and allow only the
-- former. set_config(..., true) is local to the current transaction, so it
-- is gone by the time this function (and the single statement that called
-- it) finishes — nothing to reset.
--
-- Still SECURITY INVOKER: the insert runs, and is still checked, under the
-- caller's own role and rights.
CREATE OR REPLACE FUNCTION "public"."submit_booking"(
  "customer_name" text,
  "customer_contact" text,
  "customer_email" text,
  "event_date" date,
  "delivery_zone_id" uuid,
  "items" jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  new_booking_id uuid := gen_random_uuid();
BEGIN
  IF jsonb_typeof(submit_booking.items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(submit_booking.items) = 0 THEN
    RAISE EXCEPTION 'a Booking needs at least one item' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM set_config('app.submitting_booking', 'on', true);

  INSERT INTO "public"."bookings" ("id", "customer_name", "customer_contact", "customer_email", "event_date", "delivery_zone_id")
  VALUES (
    new_booking_id,
    submit_booking.customer_name,
    submit_booking.customer_contact,
    submit_booking.customer_email,
    submit_booking.event_date,
    submit_booking.delivery_zone_id
  );

  INSERT INTO "public"."booking_items" ("booking_id", "catalog_item_id", "quantity")
  SELECT new_booking_id, i."catalog_item_id", i."quantity"
  FROM jsonb_to_recordset(submit_booking.items) AS i("catalog_item_id" uuid, "quantity" integer);
END;
$$;
