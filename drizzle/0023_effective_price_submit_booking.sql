-- effective_price(): what a Catalog Item costs right now, after its best
-- live Promotion (issue #55). A Promotion is live while it is active and
-- starts_at <= now() < ends_at, and counts for an item only through an
-- active promotion_items row. When live Promotions overlap on an item, the
-- largest percent_off wins; they never stack. The result is rounded to the
-- cent, half away from zero (numeric round()).
--
-- Its argument is a catalog_items row, so PostgREST exposes it as a
-- computed column: the storefront selects `effective_price` alongside
-- `price` and never works a discount out itself.
--
-- SECURITY INVOKER, so it reads promotions under the caller's RLS; it
-- still checks liveness itself, so Admin, who can read every Promotion,
-- gets the same price as the public.
CREATE FUNCTION "public"."effective_price"("item" "public"."catalog_items")
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT round("item"."price" * (100 - coalesce(max("p"."percent_off"), 0)) / 100, 2)
  FROM "public"."promotion_items" "pi"
  JOIN "public"."promotions" "p" ON "p"."id" = "pi"."promotion_id"
  WHERE "pi"."catalog_item_id" = "item"."id"
    AND "pi"."is_active"
    AND "p"."is_active"
    AND "p"."starts_at" <= now()
    AND now() < "p"."ends_at";
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."effective_price"("public"."catalog_items") FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."effective_price"("public"."catalog_items") TO "anon", "authenticated", "service_role";
--> statement-breakpoint

-- submit_booking(): as in drizzle/0019, except that each Booking Item's
-- unit_price is the Catalog Item's effective price at submission (above),
-- worked out here in the database from the Catalog Item id alone. Any
-- price the caller sends with an item is never read. Signature, SECURITY
-- INVOKER, the app.submitting_booking flag, idempotency and Unit claims
-- are unchanged.
CREATE OR REPLACE FUNCTION "public"."submit_booking"(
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
    RETURN;
  END;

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
      (SELECT "public"."effective_price"("ci") FROM "public"."catalog_items" "ci" WHERE "ci"."id" = item_record.catalog_item_id)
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
