CREATE TABLE "handled_billing_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"handled_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "stripe_customer_id" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "subscription_id" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "subscription_status" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "subscription_interval" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "subscription_quantity" integer;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "subscription_period_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "subscription_price_per_member_amount" integer;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "subscription_price_per_member_currency" text;--> statement-breakpoint
ALTER TABLE "handled_billing_events" ADD CONSTRAINT "handled_billing_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_subscription_id_index" ON "workspaces" USING btree ("subscription_id");--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_added', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.time_entry_taken_off', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'invoice.tax_treatment_changed', 'invoice.language_changed', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.added', 'client.changed', 'client.vat_checked', 'workspace.peppol_connected', 'workspace.peppol_verification_changed', 'invoice.peppol_send_attempted', 'invoice.peppol_delivery_changed', 'invoice.currency_changed', 'invoice.marked_as_sent', 'invoice.marked_as_paid', 'invoice.payment_cleared', 'invoice.emailed', 'workspace.app_connected', 'workspace.app_revoked', 'project.added', 'import.confirmed', 'import.undone', 'workspace.member_invited', 'workspace.invitation_accepted', 'workspace.invitation_revoked', 'member.rate_added', 'project.billing_mode_changed', 'project.member_rate_added', 'workspace.member_removed', 'workspace.member_left', 'workspace.role_changed', 'workspace.ownership_transferred', 'workspace.subscription_changed'));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_subscription_status_check" CHECK ("workspaces"."subscription_status" in ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused'));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_subscription_interval_check" CHECK ("workspaces"."subscription_interval" in ('month', 'year'));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_subscription_check" CHECK (("workspaces"."subscription_id" is null) = ("workspaces"."subscription_status" is null) and ("workspaces"."subscription_id" is null) = ("workspaces"."subscription_interval" is null) and ("workspaces"."subscription_id" is null) = ("workspaces"."subscription_quantity" is null) and ("workspaces"."subscription_id" is null) = ("workspaces"."subscription_period_end" is null));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_subscription_price_check" CHECK (("workspaces"."subscription_price_per_member_amount" is null) = ("workspaces"."subscription_price_per_member_currency" is null));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_subscription_price_currency_check" CHECK ("workspaces"."subscription_price_per_member_currency" ~ '^[A-Z]{3}$');--> statement-breakpoint
SELECT isolate_by_workspace('handled_billing_events');
