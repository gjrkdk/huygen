ALTER TABLE "workspaces" ADD COLUMN "tax_name" text DEFAULT 'VAT' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" RENAME COLUMN "chamber_of_commerce_number" TO "company_registration_number";--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_tax_name_check" CHECK (btrim("workspaces"."tax_name") <> '');
