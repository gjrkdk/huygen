CREATE TABLE "agent_session_bookings" (
	"user_id" text NOT NULL,
	"machine_id" uuid NOT NULL,
	"agent" text NOT NULL,
	"session_id" text NOT NULL,
	"date" date NOT NULL,
	"workspace_id" uuid NOT NULL,
	"time_entry_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_session_bookings_pk" PRIMARY KEY("user_id","machine_id","agent","session_id","date")
);
--> statement-breakpoint
ALTER TABLE "time_entries" DROP CONSTRAINT "time_entries_source_check";--> statement-breakpoint
ALTER TABLE "agent_session_bookings" ADD CONSTRAINT "agent_session_bookings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_session_bookings" ADD CONSTRAINT "agent_session_bookings_machine_fk" FOREIGN KEY ("user_id","machine_id") REFERENCES "public"."machines"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_session_bookings" ADD CONSTRAINT "agent_session_bookings_time_entry_fk" FOREIGN KEY ("workspace_id","time_entry_id") REFERENCES "public"."time_entries"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_session_bookings_time_entry_index" ON "agent_session_bookings" USING btree ("workspace_id","time_entry_id");--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_source_check" CHECK ("time_entries"."source" in ('web', 'api', 'mcp', 'import', 'calendar', 'activity', 'agent'));--> statement-breakpoint
SELECT isolate_by_workspace('agent_session_bookings');--> statement-breakpoint
CREATE POLICY own_agent_session_bookings ON agent_session_bookings AS RESTRICTIVE USING (user_id = current_member_user_id());--> statement-breakpoint
CREATE POLICY own_bookings_in_every_workspace ON agent_session_bookings FOR SELECT USING (user_id = current_member_user_id());--> statement-breakpoint
CREATE POLICY delete_own_bookings_in_every_workspace ON agent_session_bookings FOR DELETE USING (user_id = current_member_user_id());
