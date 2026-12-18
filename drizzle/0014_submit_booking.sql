-- submit_booking(): the storefront saves a Booking and its items in one
-- call, so they are saved together or not at all: a failed item never
-- leaves a Booking without its items. items is a JSON list of
-- {"catalog_item_id", "quantity"} objects and must not be empty.
--
-- SECURITY INVOKER: it runs with the caller's own rights, so the public
-- insert policies and grants on bookings and booking_items still decide
-- what is saved (a pending Booking, items for active Catalog Items only).
-- The Booking's id is made here rather than read back, because the public
-- cannot read Bookings, and the function returns nothing.
CREATE FUNCTION "public"."submit_booking"(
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
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."submit_booking"(text, text, text, date, uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."submit_booking"(text, text, text, date, uuid, jsonb) TO "anon", "authenticated", "service_role";
