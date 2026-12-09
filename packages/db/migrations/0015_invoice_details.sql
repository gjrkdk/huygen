ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "vat_number" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "payment_term_days" integer;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "legal_name" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "chamber_of_commerce_number" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "iban" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "bic" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "payment_term_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'client.changed'));--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_payment_term_days_check" CHECK ("clients"."payment_term_days" between 0 and 365);--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_iban_check" CHECK ("workspaces"."iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$');--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_payment_term_days_check" CHECK ("workspaces"."payment_term_days" between 0 and 365);