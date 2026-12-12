CREATE TABLE "reference_rate_fetches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"first_day" date NOT NULL,
	"last_day" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reference_rate_fetches_days_check" CHECK ("reference_rate_fetches"."first_day" <= "reference_rate_fetches"."last_day")
);
--> statement-breakpoint
CREATE TABLE "reference_rates" (
	"currency" text NOT NULL,
	"published_on" date NOT NULL,
	"per_euro" numeric NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reference_rates_currency_published_on_pk" PRIMARY KEY("currency","published_on"),
	CONSTRAINT "reference_rates_currency_check" CHECK ("reference_rates"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "reference_rates_per_euro_check" CHECK ("reference_rates"."per_euro" > 0)
);
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON reference_rates FROM huygen_app;--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON reference_rate_fetches FROM huygen_app;