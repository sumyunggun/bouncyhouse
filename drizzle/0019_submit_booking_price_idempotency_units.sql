-- claim_units_for_date(): finds up to qty free Units of a Catalog Item for
-- a given event_date and locks the ones it finds (FOR UPDATE SKIP LOCKED)
-- for the rest of the caller's transaction, so two concurrent submissions
-- for the same date never walk away with the same Unit (issue #36).
--
-- SECURITY DEFINER: the public may not read booking_item_units directly
-- (that would let it work out which dates are busy, GLOSSARY.md "Booking"
-- / docs/spec.md §2), so this runs with its own rights to see every row,
-- not just whatever the caller's RLS would let it see (which, for anon
-- and most authenticated callers, is nothing). submit_booking() below
-- stays SECURITY INVOKER and calls this instead of querying the table
-- itself.
--
-- A Catalog Item with no Units at all (admin has not provisioned any yet)
-- is treated by submit_booking() as not Unit-tracked and skipped, so this
-- never gets called for it — see the comment there.
CREATE FUNCTION "public"."claim_units_for_date"(
  "catalog_item_id" uuid,
  "event_date" date,
  "qty" integer
)
RETURNS SETOF uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT "u"."id"
  FROM "public"."units" "u"
  WHERE "u"."catalog_item_id" = "claim_units_for_date"."catalog_item_id"
    AND "u"."is_active"
    AND NOT EXISTS (
      SELECT 1 FROM "public"."booking_item_units" "biu"
      WHERE "biu"."unit_id" = "u"."id" AND "biu"."event_date" = "claim_units_for_date"."event_date"
    )
  ORDER BY "u"."id"
  LIMIT "claim_units_for_date"."qty"
  FOR UPDATE OF "u" SKIP LOCKED;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."claim_units_for_date"(uuid, date, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."claim_units_for_date"(uuid, date, integer) TO "anon", "authenticated", "service_role";
--> statement-breakpoint

-- submit_booking() gains three things, all inside its existing single
-- transaction:
--
-- 1. A price snapshot: each Booking Item records the Catalog Item's price
--    as it was at submission (unit_price), so a later price change in the
--    Catalog never changes what an existing Booking is shown or was
--    charged for.
--
-- 2. Idempotency: idempotency_key is the booking wizard's own key, made
--    once per submission attempt. bookings.idempotency_key is unique, so
--    a retry sent with the same key (a lost response, a double-click)
--    hits that unique_violation on the insert below; caught and treated
--    as a no-op success, not an error the UI has to show, and nothing
--    past the Booking row is touched twice.
--
-- 3. Per-Unit allocation (issue #36): for each item whose Catalog Item
--    has any Units at all, submit_booking() claims `quantity` free ones
--    for the event date via claim_units_for_date() and records the claim
--    in booking_item_units; fewer free Units than asked for rolls back
--    the whole submission with a clear message. A Catalog Item with no
--    Units provisioned yet (e.g. Bar Service, staffed and scheduled by
--    hand rather than drawn from a pool — GLOSSARY.md "Bar Service") is
--    left exactly as before: quantity recorded, no Unit assigned, no
--    availability check. This keeps a Catalog Item bookable from the day
--    it is added, before Admin has entered its Units.
DROP FUNCTION "public"."submit_booking"(text, text, text, date, uuid, jsonb);
--> statement-breakpoint
CREATE FUNCTION "public"."submit_booking"(
  "customer_name" text,
  "customer_contact" text,
  "customer_email" text,
  "event_date" date,
  "delivery_zone_id" uuid,
  "items" jsonb,
  "idempotency_key" uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  new_booking_id uuid := gen_random_uuid();
  item_record record;
  item_id uuid;
  claimed_unit_id uuid;
  claimed_count integer;
BEGIN
  IF jsonb_typeof(submit_booking.items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(submit_booking.items) = 0 THEN
    RAISE EXCEPTION 'a Booking needs at least one item' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM set_config('app.submitting_booking', 'on', true);

  BEGIN
    INSERT INTO "public"."bookings" ("id", "customer_name", "customer_contact", "customer_email", "event_date", "delivery_zone_id", "idempotency_key")
    VALUES (
      new_booking_id,
      submit_booking.customer_name,
      submit_booking.customer_contact,
      submit_booking.customer_email,
      submit_booking.event_date,
      submit_booking.delivery_zone_id,
      submit_booking.idempotency_key
    );
  EXCEPTION WHEN unique_violation THEN
    -- A retry of an already-submitted idempotency_key: report success
    -- without making a second Booking.
    RETURN;
  END;

  -- Plain loop, not INSERT ... RETURNING: the public has no SELECT grant
  -- on booking_items (table grants, drizzle/0003), and RETURNING needs
  -- one even inside this SECURITY INVOKER function, same reason
  -- submit_booking never reads bookings back either. Generating the id
  -- here means it never needs reading back.
  FOR item_record IN
    SELECT "i"."catalog_item_id", "i"."quantity"
    FROM jsonb_to_recordset(submit_booking.items) AS "i"("catalog_item_id" uuid, "quantity" integer)
  LOOP
    item_id := gen_random_uuid();
    INSERT INTO "public"."booking_items" ("id", "booking_id", "catalog_item_id", "quantity", "unit_price")
    VALUES (
      item_id,
      new_booking_id,
      item_record.catalog_item_id,
      item_record.quantity,
      (SELECT "price" FROM "public"."catalog_items" WHERE "id" = item_record.catalog_item_id)
    );

    IF EXISTS (SELECT 1 FROM "public"."units" WHERE "catalog_item_id" = item_record.catalog_item_id) THEN
      claimed_count := 0;
      FOR claimed_unit_id IN
        SELECT * FROM "public"."claim_units_for_date"(item_record.catalog_item_id, submit_booking.event_date, item_record.quantity)
      LOOP
        INSERT INTO "public"."booking_item_units" ("booking_item_id", "unit_id", "event_date")
        VALUES (item_id, claimed_unit_id, submit_booking.event_date);
        claimed_count := claimed_count + 1;
      END LOOP;

      IF claimed_count < item_record.quantity THEN
        RAISE EXCEPTION 'Not enough available for that date' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."submit_booking"(text, text, text, date, uuid, jsonb, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."submit_booking"(text, text, text, date, uuid, jsonb, uuid) TO "anon", "authenticated", "service_role";
