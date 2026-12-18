-- booking_item_units (0017): table grants and the audit/events-log
-- triggers every table carries (issue #29). Same shape as
-- bookings/booking_items: the public may only insert (and, per their own
-- RLS policy, only through submit_booking()); nobody but service_role may
-- delete.
REVOKE ALL ON TABLE "public"."booking_item_units" FROM "anon", "authenticated";
--> statement-breakpoint
GRANT INSERT ON TABLE "public"."booking_item_units" TO "anon";
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "public"."booking_item_units" TO "authenticated";
--> statement-breakpoint
GRANT ALL ON TABLE "public"."booking_item_units" TO "service_role";
--> statement-breakpoint
CREATE TRIGGER "set_audit_columns" BEFORE INSERT OR UPDATE ON "public"."booking_item_units"
FOR EACH ROW EXECUTE FUNCTION "public"."set_audit_columns"();
--> statement-breakpoint
CREATE TRIGGER "log_event" AFTER INSERT OR UPDATE ON "public"."booking_item_units"
FOR EACH ROW EXECUTE FUNCTION "public"."log_event"();
