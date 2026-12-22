-- promotions and promotion_items: table grants and the audit/events-log
-- triggers every table carries (issue #29). The public reads the live
-- rows its RLS policies let through; signed-in users get the usual
-- SELECT, INSERT, UPDATE, with RLS leaving writes to Admin; nobody but
-- service_role may delete.
REVOKE ALL ON TABLE "public"."promotions", "public"."promotion_items" FROM "anon", "authenticated";
--> statement-breakpoint
GRANT SELECT ON TABLE "public"."promotions", "public"."promotion_items" TO "anon";
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "public"."promotions", "public"."promotion_items" TO "authenticated";
--> statement-breakpoint
GRANT ALL ON TABLE "public"."promotions", "public"."promotion_items" TO "service_role";
--> statement-breakpoint
CREATE TRIGGER "set_audit_columns" BEFORE INSERT OR UPDATE ON "public"."promotions"
FOR EACH ROW EXECUTE FUNCTION "public"."set_audit_columns"();
--> statement-breakpoint
CREATE TRIGGER "log_event" AFTER INSERT OR UPDATE ON "public"."promotions"
FOR EACH ROW EXECUTE FUNCTION "public"."log_event"();
--> statement-breakpoint
CREATE TRIGGER "set_audit_columns" BEFORE INSERT OR UPDATE ON "public"."promotion_items"
FOR EACH ROW EXECUTE FUNCTION "public"."set_audit_columns"();
--> statement-breakpoint
CREATE TRIGGER "log_event" AFTER INSERT OR UPDATE ON "public"."promotion_items"
FOR EACH ROW EXECUTE FUNCTION "public"."log_event"();
