CREATE TABLE "roles" (
	"key" "role" PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"date_created" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"date_modified" timestamp with time zone,
	"modified_by" uuid,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "roles_admin_all" ON "roles" AS PERMISSIVE FOR ALL TO "authenticated" USING ((select public.has_role('admin'))) WITH CHECK ((select public.has_role('admin')));--> statement-breakpoint
CREATE POLICY "roles_content_writer_select" ON "roles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select public.has_role('content_writer')) and "roles"."is_active");--> statement-breakpoint
CREATE POLICY "roles_accounting_select" ON "roles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((select public.has_role('accounting')) and "roles"."is_active");