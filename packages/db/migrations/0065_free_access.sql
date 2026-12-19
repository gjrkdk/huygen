ALTER TABLE "workspaces" ADD COLUMN "free_access_until" timestamp with time zone DEFAULT now() + interval '30 days' NOT NULL;--> statement-breakpoint
UPDATE "workspaces" SET "free_access_until" = now() + interval '3 months';
