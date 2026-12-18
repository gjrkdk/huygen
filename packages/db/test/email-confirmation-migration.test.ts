import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("marks every account that exists as confirmed, so it can still sign in", async () => {
  await database.migrateThrough("0060_members_end_and_change");
  await database.sql`
    insert into users (id, name, email, email_verified) values
      ('ada', 'Ada Lovelace', 'ada@acme.example', false),
      ('grace', 'Grace Hopper', 'grace@globex.example', true)`;

  await database.migrateAll();

  const accounts = await database.sql`select id, email_verified from users order by id`;
  expect(accounts.map((account) => ({ ...account }))).toEqual([
    { id: "ada", email_verified: true },
    { id: "grace", email_verified: true },
  ]);
});
