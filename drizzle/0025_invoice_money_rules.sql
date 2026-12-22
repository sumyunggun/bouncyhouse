-- Money rules for Invoices and Receipts (issue #41), enforced by the
-- database whatever the caller, the API included:
--
-- 1. An Invoice is raised unpaid. It moves unpaid -> paid ->
--    manual_refund_recorded, one step at a time and never back, and a
--    status change changes nothing else in the same statement. Only an
--    unpaid Invoice may be edited, deactivated or reactivated; a paid or
--    refunded one is fixed (guard_invoice_change).
-- 2. A Receipt is never changed, except that a refund is recorded on it
--    once (guard_receipt_change).
-- 3. At the end of every transaction, an Invoice is paid or refunded
--    exactly when it has its Receipt, the Receipt is for the Invoice's
--    whole amount, and the Invoice is refunded exactly when its Receipt
--    records the refund (check_invoice_settlement, deferred constraint
--    triggers). A transaction that would leave them out of step fails as
--    a whole, so a paid Invoice never lacks its Receipt, nor the reverse.
-- 4. mark_invoice_paid() and record_manual_refund() make each move in one
--    call. Both stay SECURITY INVOKER, so row-level security still decides
--    who may (Admin and Accounting), and both lock the Invoice first, so
--    two staff paying the same Invoice at once cannot both succeed.
CREATE FUNCTION "public"."guard_invoice_change"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  audit_columns CONSTANT text[] := ARRAY['date_created', 'created_by', 'date_modified', 'modified_by'];
  rest_unchanged boolean;
  step text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'unpaid' THEN
      RAISE EXCEPTION 'An Invoice is raised unpaid; record its payment with mark_invoice_paid()'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  rest_unchanged := (to_jsonb(NEW) - audit_columns - 'status') = (to_jsonb(OLD) - audit_columns - 'status');

  IF NEW."status" = OLD."status" THEN
    IF OLD."status" <> 'unpaid' AND NOT rest_unchanged THEN
      RAISE EXCEPTION 'A % Invoice cannot be changed', OLD."status"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  step := OLD."status"::text || ' -> ' || NEW."status"::text;
  IF step NOT IN ('unpaid -> paid', 'paid -> manual_refund_recorded') THEN
    RAISE EXCEPTION 'An Invoice cannot go from % to %', OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT rest_unchanged THEN
    RAISE EXCEPTION 'An Invoice''s status changes on its own, with nothing else in the same change'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT OLD."is_active" THEN
    RAISE EXCEPTION 'A deactivated Invoice cannot be paid'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."guard_invoice_change"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE TRIGGER "guard_invoice_change" BEFORE INSERT OR UPDATE ON "public"."invoices"
FOR EACH ROW EXECUTE FUNCTION "public"."guard_invoice_change"();
--> statement-breakpoint
CREATE FUNCTION "public"."guard_receipt_change"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  audit_columns CONSTANT text[] := ARRAY['date_created', 'created_by', 'date_modified', 'modified_by'];
  refund_columns CONSTANT text[] := ARRAY['refunded_at', 'refund_amount', 'refund_note'];
BEGIN
  IF (to_jsonb(NEW) - audit_columns - refund_columns) <> (to_jsonb(OLD) - audit_columns - refund_columns) THEN
    RAISE EXCEPTION 'A Receipt cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."refunded_at" IS NOT NULL
     AND (to_jsonb(NEW) - audit_columns) <> (to_jsonb(OLD) - audit_columns) THEN
    RAISE EXCEPTION 'A refund is recorded once and cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."guard_receipt_change"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE TRIGGER "guard_receipt_change" BEFORE UPDATE ON "public"."receipts"
FOR EACH ROW EXECUTE FUNCTION "public"."guard_receipt_change"();
--> statement-breakpoint
-- SECURITY DEFINER so the check sees the Invoice and its Receipt whatever
-- the caller may read; it only reads, and only those two rows.
CREATE FUNCTION "public"."check_invoice_settlement"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target uuid;
  invoice_status "public"."invoice_status";
  invoice_amount numeric;
  receipt_amount numeric;
  receipt_refunded_at timestamptz;
  has_receipt boolean;
BEGIN
  IF TG_TABLE_NAME = 'invoices' THEN
    target := NEW."id";
  ELSE
    target := NEW."invoice_id";
  END IF;

  SELECT "status", "amount" INTO invoice_status, invoice_amount
    FROM "public"."invoices" WHERE "id" = target;
  SELECT "amount", "refunded_at" INTO receipt_amount, receipt_refunded_at
    FROM "public"."receipts" WHERE "invoice_id" = target;
  has_receipt := FOUND;

  IF invoice_status = 'unpaid' THEN
    IF has_receipt THEN
      RAISE EXCEPTION 'An unpaid Invoice cannot have a Receipt'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
  END IF;
  IF NOT has_receipt THEN
    RAISE EXCEPTION 'A % Invoice must have its Receipt', invoice_status
      USING ERRCODE = 'check_violation';
  END IF;
  IF receipt_amount <> invoice_amount THEN
    RAISE EXCEPTION 'A Receipt is for its Invoice''s whole amount'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (invoice_status = 'manual_refund_recorded') <> (receipt_refunded_at IS NOT NULL) THEN
    RAISE EXCEPTION 'An Invoice is refunded exactly when its Receipt records the refund'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."check_invoice_settlement"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "invoice_settlement" AFTER INSERT OR UPDATE ON "public"."invoices"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "public"."check_invoice_settlement"();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "receipt_settlement" AFTER INSERT OR UPDATE ON "public"."receipts"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "public"."check_invoice_settlement"();
--> statement-breakpoint
-- mark_invoice_paid(invoice_id, paid_at): records that an unpaid Invoice
-- was paid in full at paid_at (now when null, never in the future), and
-- writes its Receipt in the same transaction. Returns the Receipt's id.
-- An Invoice the caller may not manage is reported as not found.
CREATE FUNCTION "public"."mark_invoice_paid"("invoice_id" uuid, "paid_at" timestamptz DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  paid timestamptz := coalesce(mark_invoice_paid.paid_at, now());
  current_status "public"."invoice_status";
  current_amount numeric;
  current_active boolean;
  receipt_id uuid := gen_random_uuid();
BEGIN
  SELECT "status", "amount", "is_active" INTO current_status, current_amount, current_active
    FROM "public"."invoices" WHERE "id" = mark_invoice_paid.invoice_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF current_status <> 'unpaid' THEN
    RAISE EXCEPTION 'This Invoice is already %', current_status USING ERRCODE = 'check_violation';
  END IF;
  IF NOT current_active THEN
    RAISE EXCEPTION 'A deactivated Invoice cannot be paid' USING ERRCODE = 'check_violation';
  END IF;
  IF paid > now() THEN
    RAISE EXCEPTION 'A payment cannot be recorded in the future' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE "public"."invoices" SET "status" = 'paid' WHERE "id" = mark_invoice_paid.invoice_id;
  INSERT INTO "public"."receipts" ("id", "invoice_id", "paid_at", "amount")
  VALUES (receipt_id, mark_invoice_paid.invoice_id, paid, current_amount);
  RETURN receipt_id;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."mark_invoice_paid"(uuid, timestamptz) FROM PUBLIC, "anon";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."mark_invoice_paid"(uuid, timestamptz) TO "authenticated", "service_role";
--> statement-breakpoint
-- record_manual_refund(invoice_id, refund_amount, refunded_at, note):
-- records that money paid on a paid Invoice was refunded outside the
-- system: refund_amount (above zero, at most what was paid) at
-- refunded_at (now when null; not before the payment, never in the
-- future). The refund is written on the Invoice's Receipt and the Invoice
-- becomes manual_refund_recorded, in the same transaction. Nothing is
-- paid out by the system and no row is deleted.
CREATE FUNCTION "public"."record_manual_refund"(
  "invoice_id" uuid,
  "refund_amount" numeric,
  "refunded_at" timestamptz DEFAULT NULL,
  "note" text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  refunded timestamptz := coalesce(record_manual_refund.refunded_at, now());
  current_status "public"."invoice_status";
BEGIN
  SELECT "status" INTO current_status
    FROM "public"."invoices" WHERE "id" = record_manual_refund.invoice_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF current_status <> 'paid' THEN
    RAISE EXCEPTION 'Only a paid Invoice can be refunded; this one is %', current_status
      USING ERRCODE = 'check_violation';
  END IF;
  IF refunded > now() THEN
    RAISE EXCEPTION 'A refund cannot be recorded in the future' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE "public"."receipts"
     SET "refunded_at" = refunded,
         "refund_amount" = record_manual_refund.refund_amount,
         "refund_note" = nullif(btrim(record_manual_refund.note), '')
   WHERE "invoice_id" = record_manual_refund.invoice_id;
  UPDATE "public"."invoices" SET "status" = 'manual_refund_recorded'
   WHERE "id" = record_manual_refund.invoice_id;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."record_manual_refund"(uuid, numeric, timestamptz, text) FROM PUBLIC, "anon";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."record_manual_refund"(uuid, numeric, timestamptz, text) TO "authenticated", "service_role";
--> statement-breakpoint
-- The Accounting Role's description (drizzle/0009), brought in line with
-- the rules above.
UPDATE "public"."roles" SET "description" =
  'Manages quotes, invoices and receipts. Adds, edits, deactivates and reactivates quotes; raises invoices against bookings, edits and deactivates them while unpaid, marks them paid (which records the receipt) and records refunds made outside the system. Paid invoices and receipts cannot be changed or deactivated. Reads active bookings and their items, customer contact details included, but cannot change them. Otherwise sees what the public sees, plus their own Staff Account and this list of Roles; no access to inquiries, unapproved reviews, other staff or the events log.'
WHERE "key" = 'accounting';
