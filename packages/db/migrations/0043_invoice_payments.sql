CREATE TABLE "invoice_payments" (
	"workspace_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"paid_on" date NOT NULL,
	CONSTRAINT "invoice_payments_workspace_id_invoice_id_pk" PRIMARY KEY("workspace_id","invoice_id")
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_workspace_id_invoice_id_invoices_workspace_id_id_fk" FOREIGN KEY ("workspace_id","invoice_id") REFERENCES "public"."invoices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_added', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.time_entry_taken_off', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'invoice.tax_treatment_changed', 'invoice.language_changed', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.added', 'client.changed', 'client.vat_checked', 'workspace.peppol_connected', 'workspace.peppol_verification_changed', 'invoice.peppol_send_attempted', 'invoice.peppol_delivery_changed', 'invoice.currency_changed', 'invoice.marked_as_sent', 'invoice.marked_as_paid', 'invoice.payment_cleared'));--> statement-breakpoint
SELECT isolate_by_workspace('invoice_payments');
--> statement-breakpoint
CREATE FUNCTION refuse_to_pay_anything_but_a_finalised_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM "invoices" WHERE "workspace_id" = NEW.workspace_id AND "id" = NEW.invoice_id AND "status" = 'finalised'
  ) THEN
    RAISE EXCEPTION 'Only a finalised invoice can be paid; a draft or a credit note cannot.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_payments_only_for_finalised_invoices BEFORE INSERT OR UPDATE ON "invoice_payments"
  FOR EACH ROW EXECUTE FUNCTION refuse_to_pay_anything_but_a_finalised_invoice();
