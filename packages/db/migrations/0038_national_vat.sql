ALTER TABLE "invoices" ADD COLUMN "national_vat_amount" integer;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "national_vat_currency" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "exchange_rate_source" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "exchange_rate_date" date;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "exchange_rate_from_per_euro" numeric;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "exchange_rate_to_per_euro" numeric;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_exchange_rate_source_check" CHECK ("invoices"."exchange_rate_source" in ('ecb'));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_national_vat_check" CHECK (("invoices"."national_vat_amount" is null) = ("invoices"."national_vat_currency" is null) and ("invoices"."national_vat_amount" is null) = ("invoices"."exchange_rate_source" is null) and ("invoices"."national_vat_amount" is null) = ("invoices"."exchange_rate_date" is null) and ("invoices"."national_vat_amount" is null) = ("invoices"."exchange_rate_from_per_euro" is null) and ("invoices"."national_vat_amount" is null) = ("invoices"."exchange_rate_to_per_euro" is null) and ("invoices"."national_vat_amount" is null or "invoices"."status" <> 'draft'));