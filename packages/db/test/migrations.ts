import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, expect } from "vitest";
import { startTemporaryPostgres, type RunningPostgres } from "../src/postgres";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

async function migrationsThrough(tag: string) {
  const folder = await mkdtemp(join(tmpdir(), "huygen-migrations-"));
  try {
    await cp(migrationsFolder, folder, { recursive: true });
    const journalPath = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8"));
    const through = journal.entries.findIndex((entry: { tag: string }) => entry.tag === tag);
    expect(through).toBeGreaterThanOrEqual(0);
    journal.entries = journal.entries.slice(0, through + 1);
    await writeFile(journalPath, JSON.stringify(journal));
    return folder;
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}

export function databaseForMigrationTests() {
  let server: RunningPostgres;
  let sql: postgres.Sql;

  beforeAll(async () => {
    server = await startTemporaryPostgres();
    sql = postgres(server.url, { max: 1, onnotice: () => {} });
  });

  afterAll(async () => {
    await sql.end();
    await server.stop();
  });

  async function migrateWithFolder(folder: string) {
    const connection = postgres(server.url, { max: 1, onnotice: () => {} });
    try {
      await migrate(drizzle(connection), { migrationsFolder: folder });
    } finally {
      await connection.end();
    }
  }

  return {
    get sql() {
      return sql;
    },
    migrateThrough: async (tag: string) => {
      const folder = await migrationsThrough(tag);
      try {
        await migrateWithFolder(folder);
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
    migrateAll: () => migrateWithFolder(migrationsFolder),
  };
}
