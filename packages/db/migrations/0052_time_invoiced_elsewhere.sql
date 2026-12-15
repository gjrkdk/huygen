ALTER TABLE "time_entries" ADD COLUMN "invoiced_elsewhere_in" text;--> statement-breakpoint
ALTER TABLE "time_entries" ADD COLUMN "invoiced_elsewhere_number" text;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_invoiced_in_one_place_check" CHECK ("time_entries"."invoice_line_id" is null or "time_entries"."invoiced_elsewhere_in" is null);--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_invoiced_elsewhere_number_check" CHECK ("time_entries"."invoiced_elsewhere_number" is null or "time_entries"."invoiced_elsewhere_in" is not null);