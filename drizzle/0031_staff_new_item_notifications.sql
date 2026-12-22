-- New Booking and Inquiry staff notifications (issue #38, docs/email.md).
-- Each new Booking or Inquiry queues one email_outbox row per Staff
-- Account that is active, holds an active Role and has notifications on.
-- Queuing is driven by triggers on the data, so submit_booking() and the
-- public Inquiry insert are unchanged.

-- staff_notified_of_new_items(): whether a Staff Account gets the new
-- Booking and Inquiry emails. The account must be active and hold at
-- least one active Role (an active staff_roles row for a Role active in
-- roles, as held_roles() counts them). Its notify_new_items choice decides;
-- with no choice made (null) the default is on while it holds the admin
-- Role and off otherwise, so the default follows Admin being granted or
-- revoked. Internal: only the SECURITY DEFINER functions below call it.
CREATE FUNCTION "public"."staff_notified_of_new_items"("account_id" uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    (
      SELECT coalesce(sa."notify_new_items", bool_or(sr."role" = 'admin'))
      FROM "public"."staff_accounts" AS sa
      JOIN "public"."staff_roles" AS sr ON sr."staff_account_id" = sa."id" AND sr."is_active"
      JOIN "public"."roles" AS r ON r."key" = sr."role" AND r."is_active"
      WHERE sa."id" = staff_notified_of_new_items.account_id
        AND sa."is_active"
      GROUP BY sa."id", sa."notify_new_items"
    ),
    false
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."staff_notified_of_new_items"(uuid) FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."staff_notified_of_new_items"(uuid) TO "service_role";
--> statement-breakpoint

-- site_origin(): the site's https origin from the active site_url Setting,
-- with any trailing / dropped, for every link into the site an email
-- carries. Null when there is no such Setting or it is not an https origin
-- (a host name, an optional port, no path, user part or other text).
-- Internal: only the owner and service_role may execute it.
CREATE FUNCTION "public"."site_origin"()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT origin
  FROM (
    SELECT rtrim(btrim(s."value"), '/') AS origin
    FROM "public"."settings" AS s
    WHERE s."key" = 'site_url' AND s."is_active"
  ) AS site
  WHERE origin ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$';
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."site_origin"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."site_origin"() TO "service_role";
--> statement-breakpoint

-- staff_admin_url(): the full address of an admin section, site_origin()
-- then /admin/<section>, for the link in a staff email. Null, so the email
-- has no link, when site_origin() is null. Internal, like the function
-- above.
CREATE FUNCTION "public"."staff_admin_url"("section" text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT "public"."site_origin"() || '/admin/' || staff_admin_url.section;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."staff_admin_url"(text) FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."staff_admin_url"(text) TO "service_role";
--> statement-breakpoint

-- queue_staff_new_booking(): queues a staff_new_booking email to every
-- notified Staff Account (staff_notified_of_new_items()) with a
-- deliverable address. It runs as a deferred constraint trigger, at
-- commit, so the Booking's items are saved and counted; submit_booking()
-- is unchanged. The payload is what the staff_new_booking template
-- (supabase/functions/_shared/email/templates.ts) renders and nothing
-- more: the Customer's name, the event date, the Delivery Zone's name
-- (null outside every zone), the number of items booked and the admin
-- link. The Customer's contact details stay in the Booking.
--
-- SECURITY DEFINER, because Bookings are inserted by the public (through
-- submit_booking()) and the public has no access to email_outbox or
-- staff_accounts. A trigger function cannot be called directly, and
-- EXECUTE is revoked from everyone but the owner; PostgreSQL does not
-- check EXECUTE when a trigger fires, so a public insert still queues.
-- The idempotency key, staff_new_booking:<booking id>:<staff account id>,
-- makes a repeat a no-op. Any error while queuing is caught and reported
-- as a warning with its SQLSTATE only (never a value from the row), so a
-- notification that cannot be queued never undoes the Booking.
CREATE FUNCTION "public"."queue_staff_new_booking"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  payload jsonb;
BEGIN
  BEGIN
    SELECT jsonb_build_object(
      'customer_name', "b"."customer_name",
      'event_date', to_char("b"."event_date", 'YYYY-MM-DD'),
      'delivery_zone', "dz"."name",
      'item_count', (
        SELECT coalesce(sum("bi"."quantity"), 0)::integer
        FROM "public"."booking_items" AS "bi"
        WHERE "bi"."booking_id" = "b"."id" AND "bi"."is_active"
      ),
      'admin_url', "public"."staff_admin_url"('bookings')
    )
    INTO payload
    FROM "public"."bookings" AS "b"
    LEFT JOIN "public"."delivery_zones" AS "dz" ON "dz"."id" = "b"."delivery_zone_id"
    WHERE "b"."id" = NEW."id";

    INSERT INTO "public"."email_outbox" ("template", "idempotency_key", "booking_id", "to_address", "payload")
    SELECT 'staff_new_booking', 'staff_new_booking:' || NEW."id" || ':' || "sa"."id", NEW."id", btrim("sa"."email"), payload
    FROM "public"."staff_accounts" AS "sa"
    WHERE "public"."staff_notified_of_new_items"("sa"."id")
      AND "public"."is_deliverable_address"(btrim("sa"."email"))
    ON CONFLICT ("idempotency_key") DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'staff_new_booking: notifications not queued for booking % (SQLSTATE %)', NEW."id", SQLSTATE;
  END;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."queue_staff_new_booking"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "queue_staff_new_booking" AFTER INSERT ON "public"."bookings"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "public"."queue_staff_new_booking"();
--> statement-breakpoint

-- queue_staff_new_inquiry(): as queue_staff_new_booking(), for a new
-- Inquiry, straight after its insert (an Inquiry has no items to wait
-- for). The payload is the Customer's name, the event date, the guest
-- count (null when not given or not above zero), an excerpt of the note (whitespace collapsed to single spaces,
-- at most 140 characters, ending in an ellipsis when cut; null for no
-- note) and the admin link. Never the contact details or the whole note.
CREATE FUNCTION "public"."queue_staff_new_inquiry"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  note text;
  payload jsonb;
BEGIN
  BEGIN
    note := nullif(btrim(regexp_replace(coalesce(NEW."note", ''), '[[:space:][:cntrl:]]+', ' ', 'g')), '');
    IF char_length(note) > 140 THEN
      note := left(note, 139) || '…';
    END IF;

    payload := jsonb_build_object(
      'customer_name', NEW."customer_name",
      'event_date', to_char(NEW."event_date", 'YYYY-MM-DD'),
      'guest_count', CASE WHEN NEW."guest_count" > 0 THEN NEW."guest_count" END,
      'excerpt', note,
      'admin_url', "public"."staff_admin_url"('inquiries')
    );

    INSERT INTO "public"."email_outbox" ("template", "idempotency_key", "to_address", "payload")
    SELECT 'staff_new_inquiry', 'staff_new_inquiry:' || NEW."id" || ':' || "sa"."id", btrim("sa"."email"), payload
    FROM "public"."staff_accounts" AS "sa"
    WHERE "public"."staff_notified_of_new_items"("sa"."id")
      AND "public"."is_deliverable_address"(btrim("sa"."email"))
    ON CONFLICT ("idempotency_key") DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'staff_new_inquiry: notifications not queued for inquiry % (SQLSTATE %)', NEW."id", SQLSTATE;
  END;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."queue_staff_new_inquiry"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE TRIGGER "queue_staff_new_inquiry" AFTER INSERT ON "public"."inquiries"
FOR EACH ROW EXECUTE FUNCTION "public"."queue_staff_new_inquiry"();
--> statement-breakpoint

-- my_notifications(): whether the calling Staff Account gets the new
-- Booking and Inquiry emails (staff_notified_of_new_items()); false for a
-- signed-in user who is not active staff. SECURITY DEFINER so it can read
-- the Roles list the same way for every caller; it only ever answers for
-- the caller.
CREATE FUNCTION "public"."my_notifications"()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT "public"."staff_notified_of_new_items"((SELECT "auth"."uid"()));
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."my_notifications"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."my_notifications"() TO "authenticated", "service_role";
--> statement-breakpoint

-- set_my_notifications(): switches the calling Staff Account's new
-- Booking and Inquiry emails on or off, and returns the new state. It
-- changes only notify_new_items, only on the caller's own row, and only
-- while that account is active and holds an active Role. Non-Admin staff
-- have no UPDATE on staff_accounts through RLS; this is their only way to
-- change anything there. The change is audited and logged like any other.
CREATE FUNCTION "public"."set_my_notifications"("enabled" boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF set_my_notifications.enabled IS NULL THEN
    RAISE EXCEPTION 'notifications must be on or off' USING ERRCODE = 'null_value_not_allowed';
  END IF;

  UPDATE "public"."staff_accounts" AS sa
  SET "notify_new_items" = set_my_notifications.enabled
  WHERE sa."id" = (SELECT "auth"."uid"())
    AND sa."is_active"
    AND EXISTS (SELECT 1 FROM "public"."held_roles"());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'only an active Staff Account with a Role can change its notifications'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN set_my_notifications.enabled;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."set_my_notifications"(boolean) FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."set_my_notifications"(boolean) TO "authenticated", "service_role";
