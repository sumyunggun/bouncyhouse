-- reviews.rating, when given, is 1 to 5: the range the review form offers
-- and submit_review() (0032) accepts. The only other writer is Admin
-- through the API, which nothing held to the range before; if an existing
-- row is outside it, adding the constraint fails and this migration
-- applies nothing, so that row has to be corrected first.
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range" CHECK ("reviews"."rating" between 1 and 5);
