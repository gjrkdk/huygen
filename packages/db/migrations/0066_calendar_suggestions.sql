CREATE TABLE "calendar_decisions" (
	"user_id" text NOT NULL,
	"calendar" text NOT NULL,
	"event_id" text NOT NULL,
	"decision" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_decisions_user_id_calendar_event_id_pk" PRIMARY KEY("user_id","calendar","event_id"),
	CONSTRAINT "calendar_decisions_calendar_check" CHECK ("calendar_decisions"."calendar" in ('google')),
	CONSTRAINT "calendar_decisions_decision_check" CHECK ("calendar_decisions"."decision" in ('approved', 'ignored'))
);
--> statement-breakpoint
ALTER TABLE "time_entries" DROP CONSTRAINT "time_entries_source_check";--> statement-breakpoint
ALTER TABLE "calendar_decisions" ADD CONSTRAINT "calendar_decisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_source_check" CHECK ("time_entries"."source" in ('web', 'api', 'mcp', 'import', 'calendar'));--> statement-breakpoint
ALTER TABLE "calendar_decisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "calendar_decisions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_calendar_decisions ON calendar_decisions USING (user_id = current_member_user_id());
