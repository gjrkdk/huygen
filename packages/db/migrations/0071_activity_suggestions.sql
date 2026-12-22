CREATE TABLE "handled_moments" (
	"user_id" text NOT NULL,
	"moment_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "handled_moments_user_id_moment_key_pk" PRIMARY KEY("user_id","moment_key")
);
--> statement-breakpoint
ALTER TABLE "time_entries" DROP CONSTRAINT "time_entries_source_check";--> statement-breakpoint
ALTER TABLE "handled_moments" ADD CONSTRAINT "handled_moments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_source_check" CHECK ("time_entries"."source" in ('web', 'api', 'mcp', 'import', 'calendar', 'activity'));--> statement-breakpoint
ALTER TABLE "handled_moments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "handled_moments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_handled_moments ON handled_moments USING (user_id = current_member_user_id());
