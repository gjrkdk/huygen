ALTER TABLE "clients" ADD COLUMN "fixed_peppol_scheme" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "fixed_peppol_value" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "buyer_reference" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "fixed_peppol_scheme" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "fixed_peppol_value" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "contact_name" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "contact_phone" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_fixed_peppol_scheme_check" CHECK ("clients"."fixed_peppol_scheme" ~ '^[0-9]{4}$');--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_fixed_peppol_identifier_check" CHECK (("clients"."fixed_peppol_scheme" is null) = ("clients"."fixed_peppol_value" is null));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_fixed_peppol_scheme_check" CHECK ("workspaces"."fixed_peppol_scheme" ~ '^[0-9]{4}$');--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_fixed_peppol_identifier_check" CHECK (("workspaces"."fixed_peppol_scheme" is null) = ("workspaces"."fixed_peppol_value" is null));