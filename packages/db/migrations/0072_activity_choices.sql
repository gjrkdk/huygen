CREATE TABLE "activity_choices" (
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"place_kind" text NOT NULL,
	"place_id" text NOT NULL,
	"place_name" text NOT NULL,
	"project_id" uuid,
	"task_id" uuid,
	"chosen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_choices_workspace_id_user_id_place_kind_place_id_pk" PRIMARY KEY("workspace_id","user_id","place_kind","place_id"),
	CONSTRAINT "activity_choices_place_kind_check" CHECK ("activity_choices"."place_kind" in ('repository', 'linear_project', 'linear_team')),
	CONSTRAINT "activity_choices_task_needs_project_check" CHECK ("activity_choices"."task_id" is null or "activity_choices"."project_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "activity_choices" ADD CONSTRAINT "activity_choices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_choices" ADD CONSTRAINT "activity_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_choices" ADD CONSTRAINT "activity_choices_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."projects"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_choices" ADD CONSTRAINT "activity_choices_task_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE SET NULL ("task_id") ON UPDATE no action;--> statement-breakpoint
SELECT isolate_by_workspace('activity_choices');--> statement-breakpoint
CREATE POLICY own_activity_choices ON activity_choices AS RESTRICTIVE USING (user_id = current_member_user_id());