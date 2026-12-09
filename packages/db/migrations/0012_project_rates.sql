CREATE TABLE "project_rates" (
	"workspace_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"starts_on" date NOT NULL,
	"hourly_rate_amount" integer NOT NULL,
	"hourly_rate_currency" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_rates_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "project_rates_project_starts_on_unique" UNIQUE("workspace_id","project_id","starts_on"),
	CONSTRAINT "project_rates_hourly_rate_amount_check" CHECK ("project_rates"."hourly_rate_amount" >= 0),
	CONSTRAINT "project_rates_hourly_rate_currency_check" CHECK ("project_rates"."hourly_rate_currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "audit_records" DROP CONSTRAINT "audit_records_action_check";--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_hourly_rate_amount_check";--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_hourly_rate_currency_check";--> statement-breakpoint
ALTER TABLE "project_rates" ADD CONSTRAINT "project_rates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_rates" ADD CONSTRAINT "project_rates_workspace_id_project_id_projects_workspace_id_id_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."projects"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
INSERT INTO "project_rates" ("workspace_id", "project_id", "starts_on", "hourly_rate_amount", "hourly_rate_currency")
SELECT "workspace_id", "id", ("created_at" AT TIME ZONE 'UTC')::date, "hourly_rate_amount", "hourly_rate_currency" FROM "projects";--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "hourly_rate_amount";--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "hourly_rate_currency";--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'invoice.draft_created', 'invoice.draft_deleted', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added'));--> statement-breakpoint
SELECT isolate_by_workspace('project_rates');
