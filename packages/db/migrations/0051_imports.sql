CREATE TABLE "imported_records" (
	"workspace_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"record_id" uuid NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	CONSTRAINT "imported_records_workspace_id_kind_record_id_pk" PRIMARY KEY("workspace_id","kind","record_id"),
	CONSTRAINT "imported_records_kind_check" CHECK ("imported_records"."kind" in ('client', 'project', 'task', 'time_entry')),
	CONSTRAINT "imported_records_source_check" CHECK ("imported_records"."source" in ('harvest'))
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"workspace_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"staged_data" jsonb,
	"staged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	"counts" jsonb,
	CONSTRAINT "imports_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "imports_source_check" CHECK ("imports"."source" in ('harvest')),
	CONSTRAINT "imports_staged_or_confirmed_check" CHECK (("imports"."staged_data" is null) = ("imports"."confirmed_at" is not null) and ("imports"."counts" is null) = ("imports"."confirmed_at" is null))
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "time_entries" DROP CONSTRAINT "time_entries_source_app_only_for_mcp_check";--> statement-breakpoint
ALTER TABLE "time_entries" DROP CONSTRAINT "time_entries_source_check";--> statement-breakpoint
ALTER TABLE "imported_records" ADD CONSTRAINT "imported_records_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imported_records" ADD CONSTRAINT "imported_records_workspace_id_import_id_imports_workspace_id_id_fk" FOREIGN KEY ("workspace_id","import_id") REFERENCES "public"."imports"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_workspace_id_user_id_members_workspace_id_user_id_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."members"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "imported_records_source_id_index" ON "imported_records" USING btree ("workspace_id","source","kind","source_id");--> statement-breakpoint
CREATE INDEX "imported_records_workspace_id_import_id_index" ON "imported_records" USING btree ("workspace_id","import_id");--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_added', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.time_entry_taken_off', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'invoice.tax_treatment_changed', 'invoice.language_changed', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.added', 'client.changed', 'client.vat_checked', 'workspace.peppol_connected', 'workspace.peppol_verification_changed', 'invoice.peppol_send_attempted', 'invoice.peppol_delivery_changed', 'invoice.currency_changed', 'invoice.marked_as_sent', 'invoice.marked_as_paid', 'invoice.payment_cleared', 'invoice.emailed', 'workspace.app_connected', 'workspace.app_revoked', 'project.added', 'import.confirmed'));--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_source_app_only_for_mcp_and_import_check" CHECK (("time_entries"."source_app" is not null) = ("time_entries"."source" in ('mcp', 'import')));--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_source_check" CHECK ("time_entries"."source" in ('web', 'api', 'mcp', 'import'));--> statement-breakpoint
SELECT isolate_by_workspace('imports');
--> statement-breakpoint
SELECT isolate_by_workspace('imported_records');
