ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "credited_time_entries" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "credited_time_entries" ADD CONSTRAINT "credited_time_entries_workspace_id_user_id_members_workspace_id_user_id_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."members"("workspace_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "members_workspace_id_id_index" ON "members" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "members_one_owner_index" ON "members" USING btree ("workspace_id") WHERE "members"."role" = 'owner';--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_added', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.time_entry_taken_off', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'invoice.tax_treatment_changed', 'invoice.language_changed', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.added', 'client.changed', 'client.vat_checked', 'workspace.peppol_connected', 'workspace.peppol_verification_changed', 'invoice.peppol_send_attempted', 'invoice.peppol_delivery_changed', 'invoice.currency_changed', 'invoice.marked_as_sent', 'invoice.marked_as_paid', 'invoice.payment_cleared', 'invoice.emailed', 'workspace.app_connected', 'workspace.app_revoked', 'project.added', 'import.confirmed', 'import.undone', 'workspace.member_invited', 'workspace.invitation_accepted', 'workspace.invitation_revoked', 'member.rate_added', 'project.billing_mode_changed', 'project.member_rate_added', 'workspace.member_removed', 'workspace.member_left', 'workspace.role_changed', 'workspace.ownership_transferred'));--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_owner_stays_check" CHECK ("members"."role" <> 'owner' or "members"."ended_at" is null);--> statement-breakpoint
ALTER TABLE "credited_time_entries" DISABLE TRIGGER "credited_time_entries_are_unchangeable";
--> statement-breakpoint
UPDATE "credited_time_entries" SET "user_id" = "time_entries"."user_id"
FROM "time_entries"
WHERE "time_entries"."workspace_id" = "credited_time_entries"."workspace_id" AND "time_entries"."id" = "credited_time_entries"."time_entry_id";
--> statement-breakpoint
ALTER TABLE "credited_time_entries" ENABLE TRIGGER "credited_time_entries_are_unchangeable";
