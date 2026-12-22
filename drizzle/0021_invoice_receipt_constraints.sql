ALTER TABLE "receipts" ALTER COLUMN "paid_at" SET DATA TYPE timestamp with time zone;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "refunded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "refund_amount" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "refund_note" text;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_one_per_invoice" UNIQUE("invoice_id");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_amount_positive" CHECK ("invoices"."amount" > 0);--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_only_unpaid_deactivated" CHECK ("invoices"."is_active" or "invoices"."status" = 'unpaid');--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_amount_positive" CHECK ("receipts"."amount" > 0);--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_always_active" CHECK ("receipts"."is_active");--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_refund_complete" CHECK (("receipts"."refunded_at" is null and "receipts"."refund_amount" is null and "receipts"."refund_note" is null) or ("receipts"."refunded_at" is not null and "receipts"."refund_amount" is not null));--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_refund_within_payment" CHECK ("receipts"."refund_amount" is null or ("receipts"."refund_amount" > 0 and "receipts"."refund_amount" <= "receipts"."amount"));--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_refund_after_payment" CHECK ("receipts"."refunded_at" is null or "receipts"."refunded_at" >= "receipts"."paid_at");