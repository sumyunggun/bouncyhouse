CREATE TYPE "public"."inquiry_status" AS ENUM('new', 'replied', 'closed');--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "status" "inquiry_status" DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER POLICY "inquiries_public_insert" ON "inquiries" TO anon,authenticated WITH CHECK ("inquiries"."status" = 'new' and "inquiries"."is_active");