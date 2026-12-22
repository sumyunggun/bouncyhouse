CREATE TABLE "promotion_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"promotion_id" uuid NOT NULL,
	"catalog_item_id" uuid NOT NULL,
	"date_created" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"date_modified" timestamp with time zone,
	"modified_by" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "promotion_items_promotion_catalog_item" UNIQUE("promotion_id","catalog_item_id")
);
--> statement-breakpoint
ALTER TABLE "promotion_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "promotions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"percent_off" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"date_created" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"date_modified" timestamp with time zone,
	"modified_by" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "promotions_percent_off_range" CHECK ("promotions"."percent_off" between 1 and 100),
	CONSTRAINT "promotions_ends_after_starts" CHECK ("promotions"."ends_at" > "promotions"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "promotions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_catalog_item_id_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content" ADD CONSTRAINT "content_section_key_locale_unique" UNIQUE("section_key","locale");--> statement-breakpoint
ALTER TABLE "content" ADD CONSTRAINT "content_value_not_blank" CHECK (btrim("content"."value") <> '');--> statement-breakpoint
ALTER TABLE "content" ADD CONSTRAINT "content_value_length" CHECK (char_length("content"."value") <= 2000);--> statement-breakpoint
ALTER TABLE "content" ADD CONSTRAINT "content_image_object_name" CHECK ("content"."section_key" not like '%.image' or ("content"."value" ~ '^[a-z0-9_.]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$' and split_part("content"."value", '/', 1) = "content"."section_key"));--> statement-breakpoint
CREATE POLICY "promotion_items_public_select" ON "promotion_items" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("promotion_items"."is_active" and exists (select 1 from "promotions" where "promotions"."id" = "promotion_items"."promotion_id" and "promotions"."is_active" and "promotions"."starts_at" <= now() and now() < "promotions"."ends_at"));--> statement-breakpoint
CREATE POLICY "promotion_items_admin_all" ON "promotion_items" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "promotions_public_select" ON "promotions" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("promotions"."is_active" and "promotions"."starts_at" <= now() and now() < "promotions"."ends_at");--> statement-breakpoint
CREATE POLICY "promotions_admin_all" ON "promotions" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));