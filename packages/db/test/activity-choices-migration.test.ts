import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("keeps one choice per repository whatever the case of its name, the last one made", async () => {
  await database.migrateThrough("0074_machines");
  await database.sql`insert into users (id, name, email) values ('ada', 'Ada Lovelace', 'ada@acme.example')`;
  await database.sql`insert into workspaces (id) values ('00000000-0000-4000-8000-000000000001')`;
  await database.sql`
    insert into activity_choices (workspace_id, user_id, place_kind, place_id, place_name, chosen_at) values
      ('00000000-0000-4000-8000-000000000001', 'ada', 'repository', 'Acme/Portal', 'Acme/Portal', '2026-12-21T10:00:00Z'),
      ('00000000-0000-4000-8000-000000000001', 'ada', 'repository', 'acme/Portal', 'acme/Portal', '2026-12-22T10:00:00Z'),
      ('00000000-0000-4000-8000-000000000001', 'ada', 'repository', 'Acme/Website', 'Acme/Website', '2026-12-21T10:00:00Z'),
      ('00000000-0000-4000-8000-000000000001', 'ada', 'linear_team', 'Team-1', 'Engineering', '2026-12-21T10:00:00Z')`;

  await database.migrateAll();

  const choices = await database.sql`select place_id, place_name from activity_choices order by lower(place_name)`;
  expect(choices.map((choice) => ({ ...choice }))).toEqual([
    { place_id: "acme/portal", place_name: "acme/Portal" },
    { place_id: "acme/website", place_name: "Acme/Website" },
    { place_id: "Team-1", place_name: "Engineering" },
  ]);
});
