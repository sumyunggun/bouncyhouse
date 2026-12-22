-- save_promotion(): creates a Promotion, or edits the one promotion_id
-- names, and makes its active promotion_items rows exactly the chosen
-- Catalog Items, all in one transaction (issue #59). Any failure, the
-- Promotion's own checks or any one item, saves nothing. Returns the
-- Promotion's id.
--
-- Links are never deleted: an item no longer chosen has its row
-- deactivated, an item chosen again has its row reactivated, and only an
-- item the Promotion never had gets a new row. Each item is named once
-- however often it is passed, and a Promotion needs at least one.
-- Editing leaves is_active on the Promotion as it was.
--
-- SECURITY INVOKER: every write runs under the caller's row-level
-- security, which lets only Admin write promotions and promotion_items.
-- Anyone else is refused on create by the insert policy, and on edit
-- finds no Promotion they may change. Editing locks the Promotion's row
-- first, so two saves of one Promotion run one after the other.
CREATE FUNCTION "public"."save_promotion"(
  "name" text,
  "percent_off" integer,
  "starts_at" timestamptz,
  "ends_at" timestamptz,
  "catalog_item_ids" uuid[],
  "promotion_id" uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  saved_id uuid := save_promotion.promotion_id;
  chosen uuid[];
BEGIN
  IF array_position(save_promotion.catalog_item_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'a Catalog Item id is missing' USING ERRCODE = 'not_null_violation';
  END IF;

  SELECT coalesce(array_agg(DISTINCT "t"."item"), '{}') INTO chosen
    FROM unnest(save_promotion.catalog_item_ids) AS "t"("item");

  IF cardinality(chosen) = 0 THEN
    RAISE EXCEPTION 'a Promotion needs at least one Catalog Item' USING ERRCODE = 'check_violation';
  END IF;

  IF saved_id IS NULL THEN
    INSERT INTO "public"."promotions" ("name", "percent_off", "starts_at", "ends_at")
    VALUES (save_promotion.name, save_promotion.percent_off, save_promotion.starts_at, save_promotion.ends_at)
    RETURNING "id" INTO saved_id;
  ELSE
    UPDATE "public"."promotions"
       SET "name" = save_promotion.name,
           "percent_off" = save_promotion.percent_off,
           "starts_at" = save_promotion.starts_at,
           "ends_at" = save_promotion.ends_at
     WHERE "id" = saved_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Promotion not found' USING ERRCODE = 'no_data_found';
    END IF;
  END IF;

  UPDATE "public"."promotion_items"
     SET "is_active" = ("catalog_item_id" = ANY (chosen))
   WHERE "promotion_id" = saved_id
     AND "is_active" IS DISTINCT FROM ("catalog_item_id" = ANY (chosen));

  INSERT INTO "public"."promotion_items" ("promotion_id", "catalog_item_id")
  SELECT saved_id, "t"."item"
    FROM unnest(chosen) AS "t"("item")
   WHERE NOT EXISTS (
     SELECT 1 FROM "public"."promotion_items" "pi"
      WHERE "pi"."promotion_id" = saved_id AND "pi"."catalog_item_id" = "t"."item"
   )
   ORDER BY "t"."item";

  RETURN saved_id;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION "public"."save_promotion"(text, integer, timestamptz, timestamptz, uuid[], uuid) FROM PUBLIC, "anon";
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."save_promotion"(text, integer, timestamptz, timestamptz, uuid[], uuid) TO "authenticated", "service_role";
