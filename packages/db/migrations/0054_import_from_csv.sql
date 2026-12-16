ALTER TABLE "imported_records" DROP CONSTRAINT "imported_records_source_check";--> statement-breakpoint
ALTER TABLE "imports" DROP CONSTRAINT "imports_source_check";--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "tool" text;--> statement-breakpoint
UPDATE "imports" SET "tool" = 'Harvest';--> statement-breakpoint
ALTER TABLE "imports" ALTER COLUMN "tool" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "imported_records" ADD CONSTRAINT "imported_records_source_check" CHECK ("imported_records"."source" in ('harvest', 'csv'));--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_source_check" CHECK ("imports"."source" in ('harvest', 'csv'));