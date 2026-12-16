import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("names Harvest as the tool of every import made before CSV files could be imported", async () => {
  await database.migrateThrough("0053_import_undone");
  const [workspace] = await database.sql`insert into workspaces default values returning id`;
  const [user] = await database.sql`insert into users (id, name, email) values ('user-1', 'Ada', 'ada@example.com') returning id`;
  await database.sql`insert into members (workspace_id, user_id, role) values (${workspace!.id}, ${user!.id}, 'owner')`;
  await database.sql`
    insert into imports (workspace_id, user_id, source, staged_data, confirmed_at, counts)
    values (${workspace!.id}, ${user!.id}, 'harvest', null, now(), '{}'::jsonb), (${workspace!.id}, ${user!.id}, 'harvest', '{}'::jsonb, null, null)`;

  await database.migrateAll();

  const imports = await database.sql`select source, tool from imports`;
  expect(imports.map((row) => ({ ...row }))).toEqual([
    { source: "harvest", tool: "Harvest" },
    { source: "harvest", tool: "Harvest" },
  ]);
});
