CREATE TABLE "agent_events" (
	"user_id" text NOT NULL,
	"machine_id" uuid NOT NULL,
	"agent" text NOT NULL,
	"session_id" text NOT NULL,
	"kind" text NOT NULL,
	"reported_at" timestamp with time zone NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"place_kind" text NOT NULL,
	"place_id" text NOT NULL,
	"place_name" text NOT NULL,
	"branch" text,
	CONSTRAINT "agent_events_pk" PRIMARY KEY("user_id","machine_id","agent","session_id","kind","reported_at"),
	CONSTRAINT "agent_events_kind_check" CHECK ("agent_events"."kind" in ('session_start', 'prompt', 'stop', 'sign_of_life', 'session_end')),
	CONSTRAINT "agent_events_place_kind_check" CHECK ("agent_events"."place_kind" in ('repository', 'folder'))
);
--> statement-breakpoint
CREATE TABLE "machines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"types_prompts" boolean NOT NULL,
	"token_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_reported_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "machines_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "machines_revoked_check" CHECK (("machines"."token_hash" is null) = ("machines"."revoked_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "agent_events" ADD CONSTRAINT "agent_events_machine_fk" FOREIGN KEY ("user_id","machine_id") REFERENCES "public"."machines"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "machines_token_hash_index" ON "machines" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "machines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "machines" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_machines ON machines USING (user_id = current_member_user_id());--> statement-breakpoint
CREATE FUNCTION current_machine_token_hash() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('huygen.machine_token_hash', true), '')
$$;
--> statement-breakpoint
CREATE POLICY machine_of_token ON machines FOR SELECT USING (token_hash = current_machine_token_hash());--> statement-breakpoint
ALTER TABLE "agent_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY own_agent_events ON agent_events USING (user_id = current_member_user_id());
