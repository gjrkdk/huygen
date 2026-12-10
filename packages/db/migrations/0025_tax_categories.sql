ALTER TABLE "invoice_lines" ADD COLUMN "tax_category" text;--> statement-breakpoint
ALTER TABLE "invoice_lines" DISABLE TRIGGER "invoice_lines_of_finalised_invoices_are_unchangeable";--> statement-breakpoint
UPDATE "invoice_lines" SET "tax_category" = CASE WHEN "vat_rate_basis_points" = 0 THEN 'Z' ELSE 'S' END;--> statement-breakpoint
ALTER TABLE "invoice_lines" ENABLE TRIGGER "invoice_lines_of_finalised_invoices_are_unchangeable";--> statement-breakpoint
ALTER TABLE "invoice_lines" ALTER COLUMN "tax_category" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "tax_treatment" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "tax_treatment" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "tax_exemption_reason" text;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_tax_category_check" CHECK ("invoice_lines"."tax_category" in ('S', 'Z', 'E', 'AE', 'O'));--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_tax_category_rate_check" CHECK (("invoice_lines"."tax_category" = 'S') = ("invoice_lines"."vat_rate_basis_points" > 0));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tax_treatment_check" CHECK ("invoices"."tax_treatment" in ('standard', 'reverse_charge', 'outside_scope', 'exempt'));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tax_exemption_reason_check" CHECK (("invoices"."tax_treatment" = 'exempt') = ("invoices"."tax_exemption_reason" is not null and btrim("invoices"."tax_exemption_reason") <> ''));