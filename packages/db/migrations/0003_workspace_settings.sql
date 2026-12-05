ALTER TABLE "workspaces" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "street" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "postal_code" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "vat_number" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "default_vat_rate_basis_points" integer DEFAULT 2100 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_country_check" CHECK ("workspaces"."country" ~ '^[A-Z]{2}$');--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_default_vat_rate_check" CHECK ("workspaces"."default_vat_rate_basis_points" between 0 and 10000);