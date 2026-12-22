-- Review via tokenized link (issue #42, docs/email.md "Review links").
-- review_requests (previous migration) holds one row per Booking asked
-- for a Review, with only the SHA-256 of the link's token. This file adds
-- its grants and triggers, the daily sweep that queues the links, the two
-- functions the public review page calls, and keeps the token out of the
-- outbox and the events log once it is no longer needed.

-- pgcrypto ships enabled in the extensions schema of every hosted
-- project; this is a no-op there.
CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";
--> statement-breakpoint

-- review_requests: like email_outbox, anon gets no privilege at all and
-- signed-in users only SELECT, which RLS limits to Admin. Rows are written
-- only by queue_review_requests() and submit_review(), as the owner.
REVOKE ALL ON TABLE "public"."review_requests" FROM "anon", "authenticated";
--> statement-breakpoint
GRANT SELECT ON TABLE "public"."review_requests" TO "authenticated";
--> statement-breakpoint
GRANT ALL ON TABLE "public"."review_requests" TO "service_role";
--> statement-breakpoint
CREATE TRIGGER "set_audit_columns" BEFORE INSERT OR UPDATE ON "public"."review_requests"
FOR EACH ROW EXECUTE FUNCTION "public"."set_audit_columns"();
--> statement-breakpoint
CREATE TRIGGER "log_event" AFTER INSERT OR UPDATE ON "public"."review_requests"
FOR EACH ROW EXECUTE FUNCTION "public"."log_event"();
--> statement-breakpoint

-- reviews_guard_status_only(): as in 0001_rls_functions, but compares the
-- whole row, so the columns added since (review_request_id, display_name)
-- are covered too: a signed-in non-Admin may change only status. The
-- audit columns are set by set_audit_columns(), and is_active stays under
-- the row-level security policies, which keep Content Writer from
-- deactivating a Review.
CREATE OR REPLACE FUNCTION "public"."reviews_guard_status_only"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  free_columns CONSTANT text[] := ARRAY['status', 'is_active', 'date_created', 'created_by', 'date_modified', 'modified_by'];
BEGIN
  IF (SELECT "auth"."uid"()) IS NOT NULL
     AND NOT "public"."has_role"('admin')
     AND (to_jsonb(NEW) - free_columns) IS DISTINCT FROM (to_jsonb(OLD) - free_columns) THEN
    RAISE EXCEPTION 'only reviews.status may be changed by this role'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- sa_today(): today's date in South Africa, where every event takes place.
-- The database and pg_cron run in UTC, so between 22:00 and 24:00 UTC the
-- UTC date is already a day behind South Africa's.
CREATE FUNCTION "public"."sa_today"()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (now() AT TIME ZONE 'Africa/Johannesburg')::date;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."sa_today"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint

-- review_token_hash(): how a review link's token is stored and looked up,
-- as lower-case hex SHA-256 of its text.
CREATE FUNCTION "public"."review_token_hash"("token" text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT encode(sha256(convert_to(coalesce("token", ''), 'UTF8')), 'hex');
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."review_token_hash"(text) FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint

-- without_secrets(): an outbox payload without its secret_* keys. A
-- template that needs a secret value, such as the review link, reads it
-- from a secret_ key, which the outbox keeps only while the email may
-- still be sent, and which the events log never records.
CREATE FUNCTION "public"."without_secrets"("payload" jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN jsonb_typeof("payload") = 'object' THEN
      (SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) FROM jsonb_each("payload") AS e WHERE e.key !~ '^secret_')
    ELSE "payload"
  END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."without_secrets"(jsonb) FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint

-- email_outbox_drop_secrets(): once a row is sent or failed, its secret_
-- payload keys go. Retries keep them, since the email still needs them.
CREATE FUNCTION "public"."email_outbox_drop_secrets"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW."status" <> 'pending' THEN
    NEW."payload" := "public"."without_secrets"(NEW."payload");
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."email_outbox_drop_secrets"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE TRIGGER "email_outbox_drop_secrets" BEFORE INSERT OR UPDATE ON "public"."email_outbox"
FOR EACH ROW EXECUTE FUNCTION "public"."email_outbox_drop_secrets"();
--> statement-breakpoint

-- log_event(): as in 0011_role_deactivation_revokes, but an email_outbox
-- payload is recorded without its secret_ keys, so the events log, which
-- is append-only and readable by Admin, never holds a review link.
CREATE OR REPLACE FUNCTION "public"."log_event"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  audit_columns CONSTANT text[] := ARRAY['date_created', 'created_by', 'date_modified', 'modified_by'];
  actor uuid := (SELECT "auth"."uid"());
  new_row jsonb := to_jsonb(NEW) - audit_columns;
  old_row jsonb;
  key jsonb;
  roles "public"."role"[];
  act "public"."event_action";
  diff jsonb;
BEGIN
  IF TG_TABLE_NAME = 'email_outbox' THEN
    new_row := jsonb_set(new_row, '{payload}', "public"."without_secrets"(new_row -> 'payload'));
  END IF;

  SELECT jsonb_object_agg(a.attname, new_row -> a.attname)
    INTO key
    FROM "pg_catalog"."pg_index" AS i
    JOIN "pg_catalog"."pg_attribute" AS a
      ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
   WHERE i.indrelid = TG_RELID AND i.indisprimary;

  SELECT coalesce(array_agg(h ORDER BY h), '{}')
    INTO roles
    FROM "public"."held_roles"() AS h;

  IF TG_OP = 'INSERT' THEN
    act := 'insert';
    diff := new_row;
  ELSE
    old_row := to_jsonb(OLD) - audit_columns;
    IF TG_TABLE_NAME = 'email_outbox' THEN
      old_row := jsonb_set(old_row, '{payload}', "public"."without_secrets"(old_row -> 'payload'));
    END IF;
    act := CASE
      WHEN OLD."is_active" AND NOT NEW."is_active" THEN 'deactivate'
      WHEN NOT OLD."is_active" AND NEW."is_active" THEN 'reactivate'
      ELSE 'update'
    END;
    SELECT coalesce(jsonb_object_agg(n.key, jsonb_build_object('old', old_row -> n.key, 'new', n.value)), '{}')
      INTO diff
      FROM jsonb_each(new_row) AS n
     WHERE n.value IS DISTINCT FROM old_row -> n.key;
    IF diff = '{}' THEN
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO "public"."events_log" ("actor_id", "actor_roles", "table_name", "row_id", "action", "changes")
  VALUES (actor, roles, TG_TABLE_NAME, key, act, diff);
  RETURN NULL;
END;
$$;
--> statement-breakpoint

-- queue_review_requests(): the daily sweep (supabase/sql/
-- schedule-review-requests.sql). For each eligible Booking it makes a
-- 256-bit random token, stores its hash in review_requests, and queues the
-- review_request email with the link in the payload's secret_review_url.
-- Returns how many it queued.
--
-- A Booking is eligible when it is active, not cancelled or rejected, its
-- event date (a South African date) is between 14 and 1 days before today
-- in South Africa, it has a deliverable email address, and it has no
-- review request and no Review yet. The 14-day window lets the sweep catch
-- up after missed runs without asking about events long past.
--
-- The link expires at the end of the 60th day after the event, South
-- African time. Its base is the site_url setting, which must be an https
-- origin; without one the sweep raises, so a failed cron run shows it.
--
-- One request per Booking (review_requests.booking_id is unique) and one
-- email per Booking (idempotency key review_request:<booking id>): a
-- second sweep, or two running at once, queue nothing twice.
--
-- Not SECURITY DEFINER, and no API role may execute it: only the owner
-- (pg_cron runs as postgres) can run it, so nobody can queue mail with it.
CREATE FUNCTION "public"."queue_review_requests"()
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  today date := "public"."sa_today"();
  site text;
  booking record;
  token text;
  request_id uuid;
  queued integer := 0;
BEGIN
  SELECT rtrim(btrim("value"), '/') INTO site
  FROM "public"."settings"
  WHERE "key" = 'site_url' AND "is_active";

  IF site IS NULL OR site !~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$' THEN
    RAISE EXCEPTION 'the site_url setting must be the site''s https origin, such as https://example.co.za'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  FOR booking IN
    SELECT "b"."id", "b"."customer_name", btrim("b"."customer_email") AS "address", "b"."event_date"
    FROM "public"."bookings" "b"
    WHERE "b"."is_active"
      AND "b"."status" NOT IN ('cancelled', 'rejected')
      AND "b"."event_date" < today
      AND "b"."event_date" >= today - 14
      AND "public"."is_deliverable_address"(btrim("b"."customer_email"))
      AND NOT EXISTS (SELECT 1 FROM "public"."review_requests" "r" WHERE "r"."booking_id" = "b"."id")
      AND NOT EXISTS (SELECT 1 FROM "public"."reviews" "v" WHERE "v"."booking_id" = "b"."id")
    ORDER BY "b"."event_date", "b"."id"
  LOOP
    token := translate(encode("extensions"."gen_random_bytes"(32), 'base64'), '+/=', '-_');

    INSERT INTO "public"."review_requests" ("booking_id", "token_hash", "expires_at")
    VALUES (
      booking.id,
      "public"."review_token_hash"(token),
      ((booking.event_date + 61)::timestamp AT TIME ZONE 'Africa/Johannesburg')
    )
    ON CONFLICT ("booking_id") DO NOTHING
    RETURNING "id" INTO request_id;

    CONTINUE WHEN request_id IS NULL;

    INSERT INTO "public"."email_outbox" ("template", "idempotency_key", "booking_id", "to_address", "payload")
    VALUES (
      'review_request',
      'review_request:' || booking.id,
      booking.id,
      booking.address,
      jsonb_build_object(
        'customer_name', booking.customer_name,
        'event_date', to_char(booking.event_date, 'YYYY-MM-DD'),
        'expires_on', to_char(booking.event_date + 60, 'YYYY-MM-DD'),
        'secret_review_url', site || '/review/' || token
      )
    )
    ON CONFLICT ("idempotency_key") DO NOTHING;

    queued := queued + 1;
  END LOOP;

  RETURN queued;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."queue_review_requests"() FROM PUBLIC, "anon", "authenticated", "service_role";
--> statement-breakpoint

-- review_link_greeting(): what the public review page shows before the
-- form: the Customer's first name (up to 40 characters, or null when
-- there is none) while the link can still be used, and null otherwise.
-- Every unusable link, unknown, used, expired or for a Booking that no
-- longer qualifies, gives the same null, so it tells a caller nothing
-- submit_review() would not.
CREATE FUNCTION "public"."review_link_greeting"("token" text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('first_name', nullif(left(split_part(btrim("b"."customer_name"), ' ', 1), 40), ''))
  FROM "public"."review_requests" "r"
  JOIN "public"."bookings" "b" ON "b"."id" = "r"."booking_id"
  WHERE "r"."token_hash" = "public"."review_token_hash"(review_link_greeting.token)
    AND "r"."is_active"
    AND "r"."used_at" IS NULL
    AND "r"."expires_at" > now()
    AND "b"."is_active"
    AND "b"."event_date" < "public"."sa_today"();
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."review_link_greeting"(text) FROM PUBLIC, "anon", "authenticated", "service_role";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."review_link_greeting"(text) TO "anon", "authenticated";
--> statement-breakpoint

-- submit_review(): saves the Review a Customer writes through their link,
-- in one transaction: the link is looked up by its hash and locked, the
-- Review is saved as pending for the link's own Booking, and the link is
-- marked used. Of two submissions with one link at the same time, the
-- second waits for the lock, then finds the link used.
--
-- The rating (1 to 5), text (1 to 2000 characters once trimmed) and
-- display name (optional, up to 60) are checked first, whatever the link,
-- so a refusal for them says nothing about the link. Every unusable link
-- then gets the one answer below, SQLSTATE 22023, so a caller cannot tell
-- unknown, used, expired and no-longer-eligible apart. Guessing a token is
-- not feasible (256 random bits), so no attempt counter is kept: a wrong
-- guess matches no row to count against.
--
-- SECURITY DEFINER, because the public may neither read review_requests
-- nor insert into reviews. Only anon and authenticated may execute it.
CREATE FUNCTION "public"."submit_review"("token" text, "rating" integer, "body" text, "display_name" text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  clean_body text := btrim(submit_review.body);
  clean_name text := nullif(regexp_replace(btrim(coalesce(submit_review.display_name, '')), '\s+', ' ', 'g'), '');
  request record;
BEGIN
  IF submit_review.rating IS NULL OR submit_review.rating NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'the rating must be a whole number from 1 to 5' USING ERRCODE = 'check_violation';
  END IF;
  IF clean_body IS NULL OR char_length(clean_body) = 0 OR char_length(clean_body) > 2000 THEN
    RAISE EXCEPTION 'the review must be 1 to 2000 characters' USING ERRCODE = 'check_violation';
  END IF;
  IF char_length(clean_name) > 60 THEN
    RAISE EXCEPTION 'the name must be at most 60 characters' USING ERRCODE = 'check_violation';
  END IF;

  SELECT "r"."id", "r"."booking_id" INTO request
  FROM "public"."review_requests" "r"
  JOIN "public"."bookings" "b" ON "b"."id" = "r"."booking_id"
  WHERE "r"."token_hash" = "public"."review_token_hash"(submit_review.token)
    AND "r"."is_active"
    AND "r"."used_at" IS NULL
    AND "r"."expires_at" > now()
    AND "b"."is_active"
    AND "b"."event_date" < "public"."sa_today"()
  FOR UPDATE OF "r";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'this review link is no longer valid' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  INSERT INTO "public"."reviews" ("booking_id", "review_request_id", "text", "rating", "display_name", "status")
  VALUES (request.booking_id, request.id, clean_body, submit_review.rating, clean_name, 'pending');

  UPDATE "public"."review_requests" SET "used_at" = now() WHERE "id" = request.id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."submit_review"(text, integer, text, text) FROM PUBLIC, "anon", "authenticated", "service_role";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."submit_review"(text, integer, text, text) TO "anon", "authenticated";
