CREATE TABLE "peppol_sends" (
	"workspace_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"status" text NOT NULL,
	"recipient_scheme" text NOT NULL,
	"recipient_value" text NOT NULL,
	"document_id" text,
	"reason" text,
	CONSTRAINT "peppol_sends_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "peppol_sends_status_check" CHECK ("peppol_sends"."status" in ('not_on_peppol', 'sending', 'delivered', 'failed')),
	CONSTRAINT "peppol_sends_document_id_check" CHECK (case "peppol_sends"."status" when 'not_on_peppol' then "peppol_sends"."document_id" is null when 'failed' then true else "peppol_sends"."document_id" is not null end),
	CONSTRAINT "peppol_sends_reason_check" CHECK (("peppol_sends"."reason" is not null) = ("peppol_sends"."status" in ('not_on_peppol', 'failed')))
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "peppol_sends" ADD CONSTRAINT "peppol_sends_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "peppol_sends" ADD CONSTRAINT "peppol_sends_workspace_id_invoice_id_invoices_workspace_id_id_fk" FOREIGN KEY ("workspace_id","invoice_id") REFERENCES "public"."invoices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "peppol_sends_workspace_id_invoice_id_index" ON "peppol_sends" USING btree ("workspace_id","invoice_id");--> statement-breakpoint
CREATE INDEX "peppol_sends_workspace_id_document_id_index" ON "peppol_sends" USING btree ("workspace_id","document_id");--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_added', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.time_entry_taken_off', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'invoice.tax_treatment_changed', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.changed', 'client.vat_checked', 'workspace.peppol_connected', 'workspace.peppol_verification_changed', 'invoice.peppol_send_attempted', 'invoice.peppol_delivery_changed'));--> statement-breakpoint
SELECT isolate_by_workspace('peppol_sends');
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON peppol_sends FROM huygen_app;
