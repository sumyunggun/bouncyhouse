-- email_outbox (issue #37): table grants and the audit/events-log
-- triggers every table carries (issue #29). It holds customer personal
-- data, so anon gets no privilege at all and signed-in users only SELECT,
-- which RLS limits to Admin: nobody edits a queued email through the API.
-- Rows are queued by queue_booking_confirmation() below and sent and
-- updated by the send-email Edge Function, both as the table owner.
REVOKE ALL ON TABLE "public"."email_outbox" FROM "anon", "authenticated";
--> statement-breakpoint
GRANT SELECT ON TABLE "public"."email_outbox" TO "authenticated";
--> statement-breakpoint
GRANT ALL ON TABLE "public"."email_outbox" TO "service_role";
--> statement-breakpoint
CREATE TRIGGER "set_audit_columns" BEFORE INSERT OR UPDATE ON "public"."email_outbox"
FOR EACH ROW EXECUTE FUNCTION "public"."set_audit_columns"();
--> statement-breakpoint
CREATE TRIGGER "log_event" AFTER INSERT OR UPDATE ON "public"."email_outbox"
FOR EACH ROW EXECUTE FUNCTION "public"."log_event"();
--> statement-breakpoint

-- queue_booking_confirmation(): queues the confirmation email for a
-- Booking submit_booking() has just saved in this same transaction, when
-- the Customer gave a deliverable email address. Its payload is what the
-- booking_confirmation template (supabase/functions/_shared/email/
-- templates.ts) renders: the Customer's name, the event date, the
-- Delivery Zone's name (null outside every zone) and each item's Catalog
-- Item name and quantity.
--
-- SECURITY DEFINER, because submit_booking() runs as its caller and the
-- public has no access to email_outbox. The public must hold EXECUTE for
-- that nested call to work, so it can call this directly too; that gets
-- it nothing:
--   * it takes only a Booking id and reads everything else from the
--     Booking, so a caller cannot choose an address or any text;
--   * it refuses unless the app.submitting_booking flag submit_booking()
--     sets is on, which the public API offers no way to set;
--   * it queues only for a Booking created in the current transaction
--     (date_created = now()), so even a caller who sets the flag by hand
--     cannot queue mail about an existing Booking;
--   * it returns nothing, and the idempotency key makes a repeat a no-op.
-- An address that is blank or not deliverable queues nothing, so the
-- Booking is still saved.
CREATE FUNCTION "public"."queue_booking_confirmation"("booking_id" uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  booking record;
  address text;
BEGIN
  IF coalesce(current_setting('app.submitting_booking', true), '') <> 'on' THEN
    RAISE EXCEPTION 'only submit_booking() may queue a booking confirmation' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT "b"."id", "b"."customer_name", "b"."customer_email", "b"."event_date", "dz"."name" AS "zone_name"
  INTO booking
  FROM "public"."bookings" "b"
  LEFT JOIN "public"."delivery_zones" "dz" ON "dz"."id" = "b"."delivery_zone_id"
  WHERE "b"."id" = queue_booking_confirmation.booking_id
    AND "b"."date_created" = now();

  IF NOT FOUND THEN
    RETURN;
  END IF;

  address := btrim(booking.customer_email);
  IF address IS NULL OR NOT "public"."is_deliverable_address"(address) THEN
    RETURN;
  END IF;

  INSERT INTO "public"."email_outbox" ("template", "idempotency_key", "booking_id", "to_address", "payload")
  VALUES (
    'booking_confirmation',
    'booking_confirmation:' || booking.id,
    booking.id,
    address,
    jsonb_build_object(
      'customer_name', booking.customer_name,
      'event_date', to_char(booking.event_date, 'YYYY-MM-DD'),
      'delivery_zone', booking.zone_name,
      'items', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('name', "ci"."name", 'quantity', "bi"."quantity") ORDER BY "ci"."name", "bi"."quantity"), '[]'::jsonb)
        FROM "public"."booking_items" "bi"
        JOIN "public"."catalog_items" "ci" ON "ci"."id" = "bi"."catalog_item_id"
        WHERE "bi"."booking_id" = booking.id
      )
    )
  )
  ON CONFLICT ("idempotency_key") DO NOTHING;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."queue_booking_confirmation"(uuid) FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."queue_booking_confirmation"(uuid) TO "anon", "authenticated", "service_role";
--> statement-breakpoint

-- submit_booking(): as in drizzle/0024, and then, still inside the same
-- transaction, queues the Booking's confirmation email through
-- queue_booking_confirmation() (above). The email is saved with the
-- Booking or not at all, and sending it happens later, outside this
-- transaction, so a mail failure never undoes a Booking. A retry with the
-- same idempotency key returns before reaching the queue, so it never
-- queues a second email. Signature, SECURITY INVOKER, the
-- app.submitting_booking flag, idempotency, Unit claims and the effective
-- price snapshot are unchanged.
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

  PERFORM "public"."queue_booking_confirmation"(new_booking_id);
END;
$$;
