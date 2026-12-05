CREATE TABLE "audit_records" (
	"workspace_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"action" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"before" jsonb,
	"after" jsonb,
	CONSTRAINT "audit_records_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "audit_records_action_check" CHECK ("audit_records"."action" in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted'))
);
--> statement-breakpoint
CREATE TABLE "time_entries" (
	"workspace_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"date" date NOT NULL,
	"duration_minutes" integer NOT NULL,
	"note" text,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"hourly_rate_amount" integer NOT NULL,
	"hourly_rate_currency" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_entries_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "time_entries_duration_minutes_check" CHECK ("time_entries"."duration_minutes" between 1 and 1440),
	CONSTRAINT "time_entries_ends_after_start_check" CHECK ("time_entries"."ends_at" > "time_entries"."starts_at"),
	CONSTRAINT "time_entries_hourly_rate_amount_check" CHECK ("time_entries"."hourly_rate_amount" >= 0),
	CONSTRAINT "time_entries_hourly_rate_currency_check" CHECK ("time_entries"."hourly_rate_currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_workspace_id_user_id_members_workspace_id_user_id_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."members"("workspace_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_workspace_id_project_id_projects_workspace_id_id_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."projects"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_records_workspace_id_subject_id_index" ON "audit_records" USING btree ("workspace_id","subject_id");--> statement-breakpoint
CREATE INDEX "time_entries_workspace_id_user_id_date_index" ON "time_entries" USING btree ("workspace_id","user_id","date");--> statement-breakpoint
CREATE INDEX "time_entries_workspace_id_project_id_index" ON "time_entries" USING btree ("workspace_id","project_id");--> statement-breakpoint
SELECT isolate_by_workspace('time_entries');
--> statement-breakpoint
SELECT isolate_by_workspace('audit_records');
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON audit_records FROM huygen_app;
