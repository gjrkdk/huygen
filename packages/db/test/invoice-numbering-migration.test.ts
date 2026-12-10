import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("counts the numbers a series already gave out as used", async () => {
  await database.migrateThrough("0019_credit_notes");
  const [workspace] = await database.sql`insert into workspaces default values returning id`;
  await database.sql`insert into invoice_number_series (workspace_id, key, next_number) values (${workspace!.id}, '2026', 4)`;

  await database.migrateAll();

  const series = await database.sql`select key, next_number, last_used_number from invoice_number_series`;
  expect(series.map((row) => ({ ...row }))).toEqual([{ key: "2026", next_number: 4, last_used_number: 3 }]);
});
