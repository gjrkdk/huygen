CREATE TABLE "connected_apps" (
	"workspace_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"access" text NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "connected_apps_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "connected_apps_access_check" CHECK ("connected_apps"."access" in ('full', 'read_only'))
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "connected_apps" ADD CONSTRAINT "connected_apps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD CONSTRAINT "connected_apps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD CONSTRAINT "connected_apps_client_id_oauth_clients_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_clients"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connected_apps_workspace_id_user_id_client_id_index" ON "connected_apps" USING btree ("workspace_id","user_id","client_id");--> statement-breakpoint
CREATE INDEX "connected_apps_client_id_index" ON "connected_apps" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "connected_apps_user_id_index" ON "connected_apps" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_added', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.time_entry_taken_off', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'invoice.tax_treatment_changed', 'invoice.language_changed', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.added', 'client.changed', 'client.vat_checked', 'workspace.peppol_connected', 'workspace.peppol_verification_changed', 'invoice.peppol_send_attempted', 'invoice.peppol_delivery_changed', 'invoice.currency_changed', 'invoice.marked_as_sent', 'invoice.marked_as_paid', 'invoice.payment_cleared', 'invoice.emailed', 'workspace.app_connected', 'workspace.app_revoked'));--> statement-breakpoint
INSERT INTO "connected_apps" ("workspace_id", "user_id", "client_id", "access", "connected_at")
SELECT DISTINCT ON ("members"."workspace_id", "oauth_consents"."user_id", "oauth_consents"."client_id")
  "members"."workspace_id", "oauth_consents"."user_id", "oauth_consents"."client_id", 'full', coalesce("oauth_consents"."created_at", now())
FROM "oauth_consents"
JOIN "members" ON "members"."user_id" = "oauth_consents"."user_id" AND "members"."workspace_id"::text = "oauth_consents"."reference_id"
ORDER BY "members"."workspace_id", "oauth_consents"."user_id", "oauth_consents"."client_id", "oauth_consents"."created_at";
--> statement-breakpoint
SELECT isolate_by_workspace('connected_apps');
