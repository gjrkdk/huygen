CREATE TABLE "invoice_xmls" (
	"workspace_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"content" "bytea" NOT NULL,
	"sha256" text NOT NULL,
	"format" text NOT NULL,
	"rules_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_xmls_workspace_id_invoice_id_pk" PRIMARY KEY("workspace_id","invoice_id"),
	CONSTRAINT "invoice_xmls_sha256_check" CHECK ("invoice_xmls"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "invoice_xmls_format_check" CHECK ("invoice_xmls"."format" in ('peppol-bis-3')),
	CONSTRAINT "invoice_xmls_rules_version_check" CHECK (btrim("invoice_xmls"."rules_version") <> '')
);
--> statement-breakpoint
ALTER TABLE "invoice_xmls" ADD CONSTRAINT "invoice_xmls_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_xmls" ADD CONSTRAINT "invoice_xmls_workspace_id_invoice_id_invoices_workspace_id_id_fk" FOREIGN KEY ("workspace_id","invoice_id") REFERENCES "public"."invoices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
SELECT isolate_by_workspace('invoice_xmls');
--> statement-breakpoint
CREATE FUNCTION refuse_to_change_a_stored_invoice_xml() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT is_finalised_invoice(NEW.workspace_id, NEW.invoice_id) THEN
      RAISE EXCEPTION 'Only a finalised invoice has a stored XML; a draft cannot get one.' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The stored XML of an invoice cannot be changed or deleted.' USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_xmls_are_unchangeable BEFORE INSERT OR UPDATE OR DELETE ON "invoice_xmls"
  FOR EACH ROW EXECUTE FUNCTION refuse_to_change_a_stored_invoice_xml();
