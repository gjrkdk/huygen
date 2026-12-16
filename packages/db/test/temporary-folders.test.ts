import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTemporaryPostgres } from "../src/postgres";
import { databaseForMigrationTests } from "./migrations";

const originalTmpdir = process.env.TMPDIR;
let isolatedTmpdir: string;

beforeAll(async () => {
  isolatedTmpdir = await mkdtemp(join(tmpdir(), "huygen-folder-test-"));
  process.env.TMPDIR = isolatedTmpdir;
});

afterAll(async () => {
  process.env.TMPDIR = originalTmpdir;
  await rm(isolatedTmpdir, { recursive: true, force: true });
});

const leftovers = async (prefix: string) => (await readdir(tmpdir())).filter((name) => name.startsWith(prefix));

describe("temporary Postgres", () => {
  it("leaves no data folder behind once stopped", async () => {
    const server = await startTemporaryPostgres();
    expect(await leftovers("huygen-postgres-")).toHaveLength(1);
    await server.stop();
    expect(await leftovers("huygen-postgres-")).toEqual([]);
  });
});

describe("migration test helper", () => {
  const database = databaseForMigrationTests();

  it("removes its temporary migrations copy after a successful run", async () => {
    await database.migrateThrough("0000_identity");
    expect(await leftovers("huygen-migrations-")).toEqual([]);
  });

  it("removes its temporary migrations copy when the tag is unknown", async () => {
    await expect(database.migrateThrough("no-such-migration")).rejects.toThrow();
    expect(await leftovers("huygen-migrations-")).toEqual([]);
  });
});

describe("migration test helper with a failing migration", () => {
  const database = databaseForMigrationTests();

  it("removes its temporary migrations copy when the migration itself fails", async () => {
    await database.sql`create table accounts (id text)`;
    await expect(database.migrateThrough("0000_identity")).rejects.toThrow();
    expect(await leftovers("huygen-migrations-")).toEqual([]);
  });
});
