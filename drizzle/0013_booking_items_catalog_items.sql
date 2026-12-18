-- A Booking's items name the Catalog Item the Customer picked and how many.
-- Items saved before this migration named only a Unit: they take that
-- Unit's Catalog Item and a quantity of one.
ALTER TABLE "booking_items" ADD COLUMN "catalog_item_id" uuid;--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "quantity" integer;--> statement-breakpoint
UPDATE "booking_items" SET "catalog_item_id" = "units"."catalog_item_id", "quantity" = 1
FROM "units" WHERE "units"."id" = "booking_items"."unit_id";--> statement-breakpoint
ALTER TABLE "booking_items" ALTER COLUMN "catalog_item_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_items" ALTER COLUMN "quantity" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "customer_email" text;--> statement-breakpoint
ALTER TABLE "booking_items" ADD CONSTRAINT "booking_items_catalog_item_id_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_items" ADD CONSTRAINT "booking_items_quantity_positive" CHECK ("booking_items"."quantity" > 0);--> statement-breakpoint
ALTER POLICY "booking_items_public_insert" ON "booking_items" TO anon,authenticated WITH CHECK (exists (select 1 from "catalog_items" where "catalog_items"."id" = "booking_items"."catalog_item_id" and "catalog_items"."is_active") and "booking_items"."is_active");
