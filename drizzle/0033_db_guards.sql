-- reviews.rating, when given, is 1 to 5: the range the review form offers
-- and submit_review() (0032) accepts. The only other writer is Admin
-- through the API, which nothing held to the range before; if an existing
-- row is outside it, adding the constraint fails and this migration
-- applies nothing, so that row has to be corrected first.
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range" CHECK ("reviews"."rating" between 1 and 5);--> statement-breakpoint

-- The last active Admin can never be removed. An active Admin is an
-- active staff_roles row for the admin Role on an active Staff Account
-- (held_roles(), 0011; the admin Role itself is always active, 0011
-- roles_keep_admin_active). The API cannot delete either row (0006), so
-- the ways to remove one are deactivating the Staff Account, and
-- deactivating the assignment or moving it to another Role or account;
-- deletes by sessions that may are covered too. Applies to every session,
-- signed in or not.
--
-- lock_admin_holders(): before any statement that changes or deletes
-- staff_accounts or staff_roles rows, waits for every other transaction
-- doing the same to finish, so two Admins removing each other at once are
-- checked one after the other, and the second sees the first's change.
CREATE FUNCTION "public"."lock_admin_holders"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.keep_an_admin'));
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."lock_admin_holders"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
-- keep_an_admin(): after a statement removes a row that was, or may have
-- been, part of an active Admin, refuses it when no active Admin is left.
-- Such a row is an active admin assignment that is deactivated, moved to
-- another Role or account, or deleted, or an active Staff Account with an
-- admin assignment that is deactivated, given another id, or deleted;
-- other changes to those rows are left alone. It runs once the whole
-- statement is done, so changes to several rows, or to both tables in one
-- statement, are judged together.
-- The remaining Admin rows are share-locked: a transaction whose snapshot
-- predates a concurrent removal of them (repeatable read or serializable)
-- fails to serialize instead of trusting what it saw. SECURITY DEFINER so
-- the check sees every Staff Account whoever the caller is.
CREATE FUNCTION "public"."keep_an_admin"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'staff_roles' THEN
    IF TG_OP = 'UPDATE' AND NEW."is_active" AND NEW."role" = 'admin'
       AND NEW."staff_account_id" = OLD."staff_account_id" THEN
      RETURN NULL;
    END IF;
  ELSE
    IF TG_OP = 'UPDATE' AND NEW."is_active" AND NEW."id" = OLD."id" THEN
      RETURN NULL;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM "public"."staff_roles" AS sr
       WHERE sr."staff_account_id" = OLD."id" AND sr."role" = 'admin'
    ) THEN
      RETURN NULL;
    END IF;
  END IF;

  PERFORM 1
    FROM "public"."staff_roles" AS sr
    JOIN "public"."staff_accounts" AS sa ON sa."id" = sr."staff_account_id"
   WHERE sr."role" = 'admin' AND sr."is_active" AND sa."is_active"
     FOR SHARE OF sr, sa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the last active Admin cannot be removed: make another Staff Account an Admin first'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."keep_an_admin"() FROM PUBLIC, "anon", "authenticated";
--> statement-breakpoint
CREATE TRIGGER "lock_admin_holders" BEFORE UPDATE OR DELETE ON "public"."staff_roles"
FOR EACH STATEMENT EXECUTE FUNCTION "public"."lock_admin_holders"();
--> statement-breakpoint
CREATE TRIGGER "lock_admin_holders" BEFORE UPDATE OR DELETE ON "public"."staff_accounts"
FOR EACH STATEMENT EXECUTE FUNCTION "public"."lock_admin_holders"();
--> statement-breakpoint
-- An admin assignment that was active.
CREATE TRIGGER "keep_an_admin" AFTER UPDATE OR DELETE ON "public"."staff_roles"
FOR EACH ROW WHEN (OLD."role" = 'admin' AND OLD."is_active")
EXECUTE FUNCTION "public"."keep_an_admin"();
--> statement-breakpoint
-- An active Staff Account.
CREATE TRIGGER "keep_an_admin" AFTER UPDATE OR DELETE ON "public"."staff_accounts"
FOR EACH ROW WHEN (OLD."is_active")
EXECUTE FUNCTION "public"."keep_an_admin"();
