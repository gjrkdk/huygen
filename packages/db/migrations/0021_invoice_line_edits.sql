ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "invoice_lines" DISABLE TRIGGER "invoice_lines_of_finalised_invoices_are_unchangeable";--> statement-breakpoint
UPDATE "invoice_lines" SET "description" = "project_name" || coalesce(', ' || "task_name", '');--> statement-breakpoint
ALTER TABLE "invoice_lines" ENABLE TRIGGER "invoice_lines_of_finalised_invoices_are_unchangeable";--> statement-breakpoint
ALTER TABLE "invoice_lines" ALTER COLUMN "description" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "original_minutes" integer;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "original_rate_amount" integer;--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.changed'));--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_description_check" CHECK (btrim("invoice_lines"."description") <> '');--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_original_check" CHECK (("invoice_lines"."original_minutes" is null) = ("invoice_lines"."original_rate_amount" is null));
