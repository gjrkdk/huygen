ALTER TABLE "activity_choices" DROP CONSTRAINT "activity_choices_place_kind_check";--> statement-breakpoint
ALTER TABLE "activity_choices" ADD CONSTRAINT "activity_choices_place_kind_check" CHECK ("activity_choices"."place_kind" in ('repository', 'folder', 'linear_project', 'linear_team'));--> statement-breakpoint
DELETE FROM "activity_choices" "older" USING "activity_choices" "newer"
WHERE "older"."place_kind" = 'repository' AND "newer"."place_kind" = 'repository'
  AND "older"."workspace_id" = "newer"."workspace_id" AND "older"."user_id" = "newer"."user_id"
  AND lower("older"."place_id") = lower("newer"."place_id")
  AND ("older"."chosen_at", "older"."place_id") < ("newer"."chosen_at", "newer"."place_id");--> statement-breakpoint
UPDATE "activity_choices" SET "place_id" = lower("place_id") WHERE "place_kind" = 'repository' AND "place_id" <> lower("place_id");