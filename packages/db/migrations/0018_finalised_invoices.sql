CREATE TABLE "invoice_number_series" (
	"workspace_id" uuid NOT NULL,
	"key" text NOT NULL,
	"next_number" integer NOT NULL,
	CONSTRAINT "invoice_number_series_workspace_id_key_pk" PRIMARY KEY("workspace_id","key"),
	CONSTRAINT "invoice_number_series_next_number_check" CHECK ("invoice_number_series"."next_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "invoice_pdfs" (
	"workspace_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"content" "bytea" NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_pdfs_workspace_id_invoice_id_pk" PRIMARY KEY("workspace_id","invoice_id"),
	CONSTRAINT "invoice_pdfs_sha256_check" CHECK ("invoice_pdfs"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_status_check";--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "number" text;--> statement-breakpoint
ALTER TABLE "invoice_number_series" ADD CONSTRAINT "invoice_number_series_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_pdfs" ADD CONSTRAINT "invoice_pdfs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_pdfs" ADD CONSTRAINT "invoice_pdfs_workspace_id_invoice_id_invoices_workspace_id_id_fk" FOREIGN KEY ("workspace_id","invoice_id") REFERENCES "public"."invoices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_number_unique" UNIQUE("workspace_id","number");--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.finalised', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'client.changed'));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_finalised_check" CHECK (("invoices"."status" = 'draft') = ("invoices"."number" is null) and ("invoices"."status" = 'draft' or ("invoices"."invoice_date" is not null and "invoices"."due_date" is not null)));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_status_check" CHECK ("invoices"."status" in ('draft', 'finalised'));--> statement-breakpoint
SELECT isolate_by_workspace('invoice_number_series');
--> statement-breakpoint
SELECT isolate_by_workspace('invoice_pdfs');
--> statement-breakpoint
CREATE FUNCTION refuse_to_change_a_finalised_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'Invoice % is finalised and cannot be changed or deleted.', OLD.number USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER invoices_finalised_are_unchangeable BEFORE UPDATE OR DELETE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION refuse_to_change_a_finalised_invoice();
--> statement-breakpoint
CREATE FUNCTION is_finalised_invoice(workspace uuid, invoice uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT FROM "invoices" WHERE "workspace_id" = workspace AND "id" = invoice AND "status" <> 'draft')
$$;
--> statement-breakpoint
CREATE FUNCTION refuse_to_change_the_lines_of_a_finalised_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF is_finalised_invoice(OLD.workspace_id, OLD.invoice_id) THEN
      RAISE EXCEPTION 'The lines of a finalised invoice cannot be changed or deleted.' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF is_finalised_invoice(NEW.workspace_id, NEW.invoice_id) THEN
      RAISE EXCEPTION 'A finalised invoice cannot get new lines.' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_lines_of_finalised_invoices_are_unchangeable BEFORE INSERT OR UPDATE OR DELETE ON "invoice_lines"
  FOR EACH ROW EXECUTE FUNCTION refuse_to_change_the_lines_of_a_finalised_invoice();
--> statement-breakpoint
CREATE FUNCTION refuse_to_change_a_stored_invoice_pdf() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT is_finalised_invoice(NEW.workspace_id, NEW.invoice_id) THEN
      RAISE EXCEPTION 'Only a finalised invoice has a stored PDF; a draft cannot get one.' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The stored PDF of an invoice cannot be changed or deleted.' USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_pdfs_are_unchangeable BEFORE INSERT OR UPDATE OR DELETE ON "invoice_pdfs"
  FOR EACH ROW EXECUTE FUNCTION refuse_to_change_a_stored_invoice_pdf();
--> statement-breakpoint
CREATE FUNCTION refuse_a_finalised_invoice_without_its_pdf() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'draft' AND NOT EXISTS (
    SELECT FROM "invoice_pdfs" WHERE "workspace_id" = NEW.workspace_id AND "invoice_id" = NEW.id
  ) THEN
    RAISE EXCEPTION 'Invoice % is finalised but has no stored PDF.', NEW.number USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER invoices_finalised_have_their_pdf AFTER INSERT OR UPDATE ON "invoices"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION refuse_a_finalised_invoice_without_its_pdf();
