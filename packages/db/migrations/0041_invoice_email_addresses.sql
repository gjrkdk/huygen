ALTER TABLE "clients" ADD COLUMN "invoice_email_addresses" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "attach_e_invoice" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "invoice_email_address" text;--> statement-breakpoint
UPDATE "workspaces" SET "invoice_email_address" = (
  SELECT "users"."email" FROM "members" JOIN "users" ON "users"."id" = "members"."user_id"
  WHERE "members"."workspace_id" = "workspaces"."id" AND "members"."role" = 'owner'
  ORDER BY "members"."created_at" LIMIT 1
);
