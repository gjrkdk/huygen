ALTER TABLE "invoices" ADD COLUMN "tax_name" text DEFAULT 'VAT';--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "tax_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "tax_name" text DEFAULT 'VAT' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" RENAME COLUMN "chamber_of_commerce_number" TO "company_registration_number";--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tax_name_check" CHECK ("invoices"."status" = 'draft' or "invoices"."tax_name" is not null);--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_tax_name_check" CHECK (btrim("workspaces"."tax_name") <> '');--> statement-breakpoint
SET CONSTRAINTS "invoices_finalised_have_their_pdf" IMMEDIATE;--> statement-breakpoint
UPDATE "invoices" SET "tax_name" = NULL WHERE "status" = 'draft';--> statement-breakpoint
SET CONSTRAINTS "invoices_finalised_have_their_pdf" DEFERRED;
