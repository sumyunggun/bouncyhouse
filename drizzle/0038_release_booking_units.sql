-- Availability follows what still stands (issue #36): a Booking that is
-- cancelled, rejected or deactivated frees its Units, and nothing inactive
-- (Unit, Catalog Item or Delivery Zone) can be booked.
--
-- An active booking_item_units row holds its Unit for its date; an
-- inactive one does not, and is outside the unique index (0037).
--
-- sync_booking_units(): keeps those rows in step with the Booking and the
-- Booking Item they belong to. When a Booking stops standing (cancelled,
-- rejected or deactivated) or a Booking Item is deactivated, its rows are
-- deactivated. When it is restored they are reactivated, as long as both
-- the Booking and the item stand; if another Booking has taken one of the
-- Units for that date the whole change is refused. Other status changes
-- leave the rows alone. SECURITY INVOKER: only Admin may change Bookings
-- and Booking Items, and Admin manages booking_item_units too.
CREATE FUNCTION "public"."sync_booking_units"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  held boolean;
  holds boolean;
BEGIN
  IF TG_TABLE_NAME = 'bookings' THEN
    held := OLD."is_active" AND OLD."status" NOT IN ('cancelled', 'rejected');
    holds := NEW."is_active" AND NEW."status" NOT IN ('cancelled', 'rejected');
  ELSE
    held := OLD."is_active";
    holds := NEW."is_active";
  END IF;
  IF held = holds THEN
    RETURN NULL;
  END IF;

  UPDATE "public"."booking_item_units" AS "biu"
  SET "is_active" = holds
  FROM "public"."booking_items" AS "bi"
  JOIN "public"."bookings" AS "b" ON "b"."id" = "bi"."booking_id"
  WHERE "biu"."booking_item_id" = "bi"."id"
    AND CASE WHEN TG_TABLE_NAME = 'bookings' THEN "b"."id" ELSE "bi"."id" END = NEW."id"
    AND "biu"."is_active" <> holds
    AND (NOT holds OR ("bi"."is_active" AND "b"."is_active" AND "b"."status" NOT IN ('cancelled', 'rejected')));
  RETURN NULL;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'A Unit of this Booking has since been booked by someone else for that date'
    USING ERRCODE = 'unique_violation';
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."sync_booking_units"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE TRIGGER "sync_booking_units" AFTER UPDATE OF "status", "is_active" ON "public"."bookings"
FOR EACH ROW EXECUTE FUNCTION "public"."sync_booking_units"();
--> statement-breakpoint
CREATE TRIGGER "sync_booking_units" AFTER UPDATE OF "is_active" ON "public"."booking_items"
FOR EACH ROW EXECUTE FUNCTION "public"."sync_booking_units"();
--> statement-breakpoint
-- Bookings and items that had already stopped standing release their Units.
UPDATE "public"."booking_item_units" AS "biu"
SET "is_active" = false
FROM "public"."booking_items" AS "bi"
JOIN "public"."bookings" AS "b" ON "b"."id" = "bi"."booking_id"
WHERE "biu"."booking_item_id" = "bi"."id"
  AND "biu"."is_active"
  AND NOT ("bi"."is_active" AND "b"."is_active" AND "b"."status" NOT IN ('cancelled', 'rejected'));
--> statement-breakpoint

-- has_units(): whether a Catalog Item tracks Units, deactivated ones
-- included, so an item whose every Unit is deactivated has none to give
-- rather than being booked without one. The public cannot see deactivated
-- Units, so it runs SECURITY DEFINER; it tells no more than
-- item_availability() does.
CREATE FUNCTION "public"."has_units"("catalog_item_id" uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM "public"."units" "u" WHERE "u"."catalog_item_id" = has_units.catalog_item_id);
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."has_units"(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."has_units"(uuid) TO "anon", "authenticated", "service_role";
--> statement-breakpoint

-- item_availability(): as in 0029, except that only active
-- booking_item_units rows hold a Unit, and an item with Units that are all
-- deactivated is tracked with none free.
CREATE OR REPLACE FUNCTION "public"."item_availability"("event_date" date)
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
        WHERE "u"."is_active" AND NOT EXISTS (
          SELECT 1 FROM "public"."booking_item_units" "biu"
          WHERE "biu"."unit_id" = "u"."id" AND "biu"."event_date" = item_availability.event_date AND "biu"."is_active"
        )
      ))::integer
    END
  FROM "public"."catalog_items" "c"
  LEFT JOIN "public"."units" "u" ON "u"."catalog_item_id" = "c"."id"
  WHERE "c"."is_active"
  GROUP BY "c"."id";
END;
$$;
--> statement-breakpoint

-- claim_units_for_date(): as in 0034, except that only active
-- booking_item_units rows hold a Unit.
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
      WHERE "biu"."unit_id" = "u"."id" AND "biu"."event_date" = claim_units_for_date.event_date AND "biu"."is_active"
    )
  ORDER BY "u"."id"
  LIMIT claim_units_for_date.qty
  FOR UPDATE OF "u" SKIP LOCKED;
END;
$$;
--> statement-breakpoint

-- submit_booking(): as in 0028, except that for every caller
-- - a deactivated Delivery Zone is refused. The foreign key alone accepts
--   one, because foreign-key checks bypass row-level security. The check
--   follows the idempotency check, so a retry of a saved Booking succeeds;
-- - a deactivated or unknown Catalog Item, an item whose Units are all
--   deactivated, and a Unit another Booking takes at the same moment are
--   refused with "Not enough available for that date".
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

  IF submit_booking.delivery_zone_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "public"."delivery_zones" "dz"
    WHERE "dz"."id" = submit_booking.delivery_zone_id AND "dz"."is_active"
  ) THEN
    RAISE EXCEPTION 'That Delivery Zone is no longer available' USING ERRCODE = 'check_violation';
  END IF;

  FOR item_record IN
    SELECT "i"."catalog_item_id", "i"."quantity"
    FROM jsonb_to_recordset(submit_booking.items) AS "i"("catalog_item_id" uuid, "quantity" integer)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM "public"."catalog_items" "ci"
      WHERE "ci"."id" = item_record.catalog_item_id AND "ci"."is_active"
    ) THEN
      RAISE EXCEPTION 'Not enough available for that date' USING ERRCODE = 'check_violation';
    END IF;

    item_id := gen_random_uuid();
    INSERT INTO "public"."booking_items" ("id", "booking_id", "catalog_item_id", "quantity", "unit_price")
    VALUES (
      item_id,
      new_booking_id,
      item_record.catalog_item_id,
      item_record.quantity,
      (SELECT "public"."effective_price"("ci") FROM "public"."catalog_items" "ci" WHERE "ci"."id" = item_record.catalog_item_id)
    );

    IF "public"."has_units"(item_record.catalog_item_id) THEN
      claimed_count := 0;
      FOR claimed_unit_id IN
        SELECT * FROM "public"."claim_units_for_date"(item_record.catalog_item_id, submit_booking.event_date, item_record.quantity)
      LOOP
        BEGIN
          INSERT INTO "public"."booking_item_units" ("booking_item_id", "unit_id", "event_date")
          VALUES (item_id, claimed_unit_id, submit_booking.event_date);
        EXCEPTION WHEN unique_violation THEN
          RAISE EXCEPTION 'Not enough available for that date' USING ERRCODE = 'check_violation';
        END;
        claimed_count := claimed_count + 1;
      END LOOP;

      IF claimed_count < item_record.quantity THEN
        RAISE EXCEPTION 'Not enough available for that date' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END LOOP;

  PERFORM "public"."queue_booking_confirmation"(new_booking_id);
END;
$$;
