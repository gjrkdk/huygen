import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

const day = 24 * 60 * 60 * 1000;

function daysFromNow(moment: Date) {
  return (moment.getTime() - Date.now()) / day;
}

it("gives every workspace that exists 3 months of free access from the release, and a new one 30 days", async () => {
  await database.migrateThrough("0064_account_deletion");
  await database.sql`insert into workspaces (id, created_at) values ('5b1d2a4e-8f3c-4d6a-9b7e-1c2d3e4f5a6b', '2026-01-01')`;

  await database.migrateAll();

  const [existing] = await database.sql`select free_access_until from workspaces`;
  expect(daysFromNow(existing!.free_access_until)).toBeGreaterThan(88);
  expect(daysFromNow(existing!.free_access_until)).toBeLessThan(93);
  const [created] = await database.sql`insert into workspaces default values returning free_access_until, created_at`;
  expect(created!.free_access_until.getTime() - created!.created_at.getTime()).toBe(30 * day);
});
