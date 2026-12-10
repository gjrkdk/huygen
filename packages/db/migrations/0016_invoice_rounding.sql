ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "invoice_lines" DROP CONSTRAINT "invoice_lines_minutes_check";--> statement-breakpoint
ALTER TABLE "time_entries" ADD COLUMN "invoiced_minutes" integer;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "invoice_rounding_step_minutes" integer;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "invoice_rounding_direction" text DEFAULT 'up' NOT NULL;--> statement-breakpoint
UPDATE "time_entries" SET "invoiced_minutes" = "duration_minutes" WHERE "invoice_line_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'client.changed'));--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_minutes_check" CHECK ("invoice_lines"."minutes" >= 0);--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_invoiced_minutes_check" CHECK ("time_entries"."invoiced_minutes" between 0 and 1440);--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_invoiced_minutes_only_on_an_invoice_check" CHECK (("time_entries"."invoiced_minutes" is null) = ("time_entries"."invoice_line_id" is null));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_invoice_rounding_step_minutes_check" CHECK ("workspaces"."invoice_rounding_step_minutes" in (6, 15, 30));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_invoice_rounding_direction_check" CHECK ("workspaces"."invoice_rounding_direction" in ('up', 'nearest'));