CREATE TABLE "invoice_numbering" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"prefix" text,
	CONSTRAINT "invoice_numbering_prefix_check" CHECK ("invoice_numbering"."prefix" ~ '^[A-Za-z0-9./_-]{0,19}[A-Za-z./_-]$' and "invoice_numbering"."prefix" ~ '[A-Za-z]')
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "invoice_number_series" DROP CONSTRAINT "invoice_number_series_next_number_check";--> statement-breakpoint
ALTER TABLE "invoice_number_series" ADD COLUMN "last_used_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_numbering" ADD CONSTRAINT "invoice_numbering_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.changed'));--> statement-breakpoint
ALTER TABLE "invoice_number_series" ADD CONSTRAINT "invoice_number_series_last_used_number_check" CHECK ("invoice_number_series"."last_used_number" >= 0);--> statement-breakpoint
ALTER TABLE "invoice_number_series" ADD CONSTRAINT "invoice_number_series_next_number_check" CHECK ("invoice_number_series"."next_number" > "invoice_number_series"."last_used_number");--> statement-breakpoint
UPDATE "invoice_number_series" SET "last_used_number" = "next_number" - 1;
--> statement-breakpoint
SELECT isolate_by_workspace('invoice_numbering');
