CREATE TABLE "credited_time_entries" (
	"workspace_id" uuid NOT NULL,
	"invoice_line_id" uuid NOT NULL,
	"time_entry_id" uuid NOT NULL,
	"date" date NOT NULL,
	"duration_minutes" integer NOT NULL,
	"note" text,
	"invoiced_minutes" integer NOT NULL,
	CONSTRAINT "credited_time_entries_workspace_id_invoice_line_id_time_entry_id_pk" PRIMARY KEY("workspace_id","invoice_line_id","time_entry_id")
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "invoice_lines" DROP CONSTRAINT "invoice_lines_minutes_check";--> statement-breakpoint
ALTER TABLE "invoice_lines" DROP CONSTRAINT "invoice_lines_amount_check";--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_status_check";--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "credited_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "credited_time_entries" ADD CONSTRAINT "credited_time_entries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credited_time_entries" ADD CONSTRAINT "credited_time_entries_workspace_id_invoice_line_id_invoice_lines_workspace_id_id_fk" FOREIGN KEY ("workspace_id","invoice_line_id") REFERENCES "public"."invoice_lines"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_credited_invoice_fk" FOREIGN KEY ("workspace_id","credited_invoice_id") REFERENCES "public"."invoices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_credited_once_unique" UNIQUE("workspace_id","credited_invoice_id");--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'client.changed'));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_credit_note_check" CHECK (("invoices"."status" = 'credit_note') = ("invoices"."credited_invoice_id" is not null));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_status_check" CHECK ("invoices"."status" in ('draft', 'finalised', 'credit_note'));--> statement-breakpoint
SELECT isolate_by_workspace('credited_time_entries');
--> statement-breakpoint
CREATE FUNCTION refuse_to_credit_anything_but_a_finalised_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM "invoices" WHERE "workspace_id" = NEW.workspace_id AND "id" = NEW.credited_invoice_id AND "status" = 'finalised'
  ) THEN
    RAISE EXCEPTION 'Only a finalised invoice can be credited; a draft or a credit note cannot.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER invoices_credit_only_finalised_invoices BEFORE INSERT OR UPDATE ON "invoices"
  FOR EACH ROW WHEN (NEW.credited_invoice_id IS NOT NULL) EXECUTE FUNCTION refuse_to_credit_anything_but_a_finalised_invoice();
--> statement-breakpoint
CREATE FUNCTION refuse_to_change_credited_time_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The record of the time entries a credited invoice held cannot be changed or deleted.' USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
CREATE TRIGGER credited_time_entries_are_unchangeable BEFORE UPDATE OR DELETE ON "credited_time_entries"
  FOR EACH ROW EXECUTE FUNCTION refuse_to_change_credited_time_entries();
