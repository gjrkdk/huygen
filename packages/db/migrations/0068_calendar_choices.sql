CREATE TABLE "calendar_choices" (
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"calendar" text NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"project_id" uuid NOT NULL,
	"task_id" uuid,
	"chosen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_choices_workspace_id_user_id_calendar_kind_key_pk" PRIMARY KEY("workspace_id","user_id","calendar","kind","key"),
	CONSTRAINT "calendar_choices_calendar_check" CHECK ("calendar_choices"."calendar" in ('google', 'microsoft')),
	CONSTRAINT "calendar_choices_kind_check" CHECK ("calendar_choices"."kind" in ('series', 'title'))
);
--> statement-breakpoint
ALTER TABLE "calendar_choices" ADD CONSTRAINT "calendar_choices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_choices" ADD CONSTRAINT "calendar_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_choices" ADD CONSTRAINT "calendar_choices_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."projects"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_choices" ADD CONSTRAINT "calendar_choices_task_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE SET NULL ("task_id") ON UPDATE no action;--> statement-breakpoint
SELECT isolate_by_workspace('calendar_choices');--> statement-breakpoint
CREATE POLICY own_calendar_choices ON calendar_choices AS RESTRICTIVE USING (user_id = current_member_user_id());
