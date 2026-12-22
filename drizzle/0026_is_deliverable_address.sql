-- is_deliverable_address(): whether the email outbox (issue #37) will
-- send to an address. One @, then a domain with at least one dot and no
-- empty label; no whitespace or control characters anywhere, so no CR/LF
-- that could start a new mail header, and none of the characters that
-- separate, group or quote addresses in a header ( < > ( ) , : ; " [ ] \ ).
-- At most 254 characters. It is deliberately stricter than RFC 5322: an
-- address it refuses gets no email, and its Booking is still saved.
--
-- email_outbox's check constraint and queue_booking_confirmation() both
-- use it; the sender repeats the same rule in TypeScript
-- (supabase/functions/_shared/email/message.ts).
CREATE FUNCTION "public"."is_deliverable_address"("address" text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    char_length("address") <= 254
    AND "address" ~ '^[^][:space:][:cntrl:]@<>(),:;"\\[]+@[^][:space:][:cntrl:]@<>(),:;"\\.[]+(\.[^][:space:][:cntrl:]@<>(),:;"\\.[]+)+$',
    false
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."is_deliverable_address"(text) FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."is_deliverable_address"(text) TO "service_role";
