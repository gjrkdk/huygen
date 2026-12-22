CREATE TABLE "ignored_gaps" (
	"user_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ignored_gaps_user_id_starts_at_ends_at_pk" PRIMARY KEY("user_id","starts_at","ends_at")
);
--> statement-breakpoint
ALTER TABLE "ignored_gaps" ADD CONSTRAINT "ignored_gaps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ignored_gaps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ignored_gaps" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_ignored_gaps ON ignored_gaps USING (user_id = current_member_user_id());
