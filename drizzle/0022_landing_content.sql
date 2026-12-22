-- Landing content (issue #39).
--
-- 1. The landing-images Storage bucket: public-read, so the storefront
-- shows an image by its public URL without a policy, and limited by the
-- Storage API to PNG, JPEG and WebP of at most 2 MiB
-- (src/app/core/landing-content/model.ts holds the same limits for the form).
INSERT INTO "storage"."buckets" ("id", "name", "public", "file_size_limit", "allowed_mime_types")
VALUES ('landing-images', 'landing-images', true, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp']);
--> statement-breakpoint
-- 2. Who may list, upload, change and delete its objects: Admin and Content
-- Writer only. An object's name must be `<image key>/<uuid>.<png|jpg|webp>`,
-- the form content_image_object_name (0021) requires of an image row's
-- value, so an upload can never land under a name the page would not use.
-- Replacing an image uploads a new object and then points its content row
-- at it, so the row never names an object that is not there yet; the old
-- object is kept, so an earlier value in the events log still resolves.
CREATE POLICY "landing_images_staff_select" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated"
  USING ("bucket_id" = 'landing-images' AND ((select public.has_role('admin')) OR (select public.has_role('content_writer'))));
--> statement-breakpoint
CREATE POLICY "landing_images_staff_insert" ON "storage"."objects" AS PERMISSIVE FOR INSERT TO "authenticated"
  WITH CHECK (
    "bucket_id" = 'landing-images'
    AND ((select public.has_role('admin')) OR (select public.has_role('content_writer')))
    AND "name" ~ '^[a-z0-9_.]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$'
    AND split_part("name", '/', 1) LIKE '%.image'
  );
--> statement-breakpoint
CREATE POLICY "landing_images_staff_update" ON "storage"."objects" AS PERMISSIVE FOR UPDATE TO "authenticated"
  USING ("bucket_id" = 'landing-images' AND ((select public.has_role('admin')) OR (select public.has_role('content_writer'))))
  WITH CHECK (
    "bucket_id" = 'landing-images'
    AND ((select public.has_role('admin')) OR (select public.has_role('content_writer')))
    AND "name" ~ '^[a-z0-9_.]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$'
    AND split_part("name", '/', 1) LIKE '%.image'
  );
--> statement-breakpoint
CREATE POLICY "landing_images_staff_delete" ON "storage"."objects" AS PERMISSIVE FOR DELETE TO "authenticated"
  USING ("bucket_id" = 'landing-images' AND ((select public.has_role('admin')) OR (select public.has_role('content_writer'))));
--> statement-breakpoint
-- 3. The landing page's current copy as its first content rows, so the
-- page reads the same once it reads them. Image rows are not seeded: until
-- one is uploaded the page shows its bundled placeholder.
INSERT INTO "public"."content" ("section_key", "value") VALUES
  ('hero.eyebrow', 'Event hire · North West, South Africa'),
  ('hero.headline', 'Bouncy castles, bars & everything'),
  ('hero.headline_accent', 'in between.'),
  ('hero.lede', 'Jumping castles, tents, a mobile fridge, generators, decor and a staffed bar. Send us your date and delivery zone, and we''ll confirm the details with you.'),
  ('hero.sticker', E'Free\nLocal\ndelivery'),
  ('hero.ticker', E'Jumping castles\nStretch & cabana tents\nStaffed bar\nMobile fridge\nGenerators\nTables & chairs\nThemed decor\nFree Local delivery'),
  ('showcase.headline', 'Everything for the'),
  ('showcase.headline_accent', 'party.'),
  ('why_us.headline', 'Less fuss,'),
  ('why_us.headline_accent', 'more party.'),
  ('why_us.body', 'Castles, shade, seating, power and a staffed bar from one place. Send one booking request and we''ll confirm the details with you.'),
  ('why_us.feature_1.title', 'Delivered to you'),
  ('why_us.feature_1.text', 'We deliver to your event.'),
  ('why_us.feature_2.title', 'Free Local delivery'),
  ('why_us.feature_2.text', 'No delivery fee in our Local zone. Further out, we confirm the price with you.'),
  ('why_us.feature_3.title', 'A staffed bar'),
  ('why_us.feature_3.text', 'A staffed bar service, so you can be a guest.'),
  ('why_us.feature_4.title', 'No account needed'),
  ('why_us.feature_4.text', 'Request a Booking with just your contact details and date.'),
  ('moods.headline', 'One call.'),
  ('moods.headline_accent', 'Any party.'),
  ('moods.mood_1.title', 'Kids'' party'),
  ('moods.mood_1.text', 'A castle to bounce in, shade for the grown-ups, cold drinks for everyone.'),
  ('moods.mood_2.title', 'Wedding'),
  ('moods.mood_2.text', 'A stretch tent, tables and chairs, decor and a staffed bar.'),
  ('moods.mood_3.title', 'Corporate day'),
  ('moods.mood_3.text', 'Shade, seating and power for the whole team.'),
  ('bar.headline', 'A bar that comes'),
  ('bar.headline_accent', 'staffed.'),
  ('bar.lede', 'A staffed bar service for your event, so the host gets to enjoy the party too.'),
  ('bar.spec_1.term', 'Bartender'),
  ('bar.spec_1.detail', 'Staffed for your event'),
  ('bar.spec_2.term', 'Cold drinks'),
  ('bar.spec_2.detail', 'We also hire out a mobile fridge'),
  ('bar.spec_3.term', 'Booking'),
  ('bar.spec_3.detail', 'We confirm the details with you'),
  ('reviews.headline', 'Kind words from'),
  ('reviews.headline_accent', 'real parties.'),
  ('how.headline', 'See it. Book it.'),
  ('how.headline_accent', 'Party.'),
  ('how.step_1.title', 'Browse'),
  ('how.step_1.text', 'See what we offer in the catalog.'),
  ('how.step_2.title', 'Request'),
  ('how.step_2.text', 'Send your name, contact details, date and delivery zone.'),
  ('how.step_3.title', 'We confirm'),
  ('how.step_3.text', 'We confirm the details with you, including availability and delivery.'),
  ('how.step_4.title', 'Delivery'),
  ('how.step_4.text', 'We deliver to your event.'),
  ('how.step_5.title', 'Party'),
  ('how.step_5.text', 'Enjoy the day.'),
  ('promo.eyebrow', 'Peak season'),
  ('promo.headline', 'Booking for December?'),
  ('promo.headline_accent', 'Get in early.'),
  ('promo.lede', 'Send us your date now and we''ll confirm what''s available.'),
  ('promo.sticker', E'Book\nearly')
ON CONFLICT ON CONSTRAINT "content_section_key_locale_unique" DO NOTHING;
