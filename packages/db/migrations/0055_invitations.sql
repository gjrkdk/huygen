CREATE TABLE "invitations" (
	"workspace_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by_user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by_user_id" text,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "invitations_role_check" CHECK ("invitations"."role" in ('admin', 'member')),
	CONSTRAINT "invitations_accepted_check" CHECK (("invitations"."accepted_at" is null) = ("invitations"."accepted_by_user_id" is null))
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_token_hash_index" ON "invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "invitations_workspace_id_email_index" ON "invitations" USING btree ("workspace_id","email");--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_added', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.time_entry_taken_off', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'invoice.tax_treatment_changed', 'invoice.language_changed', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.added', 'client.changed', 'client.vat_checked', 'workspace.peppol_connected', 'workspace.peppol_verification_changed', 'invoice.peppol_send_attempted', 'invoice.peppol_delivery_changed', 'invoice.currency_changed', 'invoice.marked_as_sent', 'invoice.marked_as_paid', 'invoice.payment_cleared', 'invoice.emailed', 'workspace.app_connected', 'workspace.app_revoked', 'project.added', 'import.confirmed', 'import.undone', 'workspace.member_invited', 'workspace.invitation_accepted', 'workspace.invitation_revoked'));--> statement-breakpoint
SELECT isolate_by_workspace('invitations');
--> statement-breakpoint
CREATE FUNCTION current_invitation_token_hash() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('huygen.invitation_token_hash', true), '')
$$;
--> statement-breakpoint
CREATE POLICY own_invitation ON invitations FOR SELECT USING (token_hash = current_invitation_token_hash());
