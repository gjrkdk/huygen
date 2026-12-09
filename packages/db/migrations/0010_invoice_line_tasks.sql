ALTER TABLE "invoice_lines" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "task_name" text;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_task_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_task_check" CHECK (("invoice_lines"."task_id" is null) = ("invoice_lines"."task_name" is null));