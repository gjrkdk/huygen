import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, expect } from "vitest";
import { startTemporaryPostgres, type RunningPostgres } from "../src/postgres";

export const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

export function temporaryPostgres() {
  let server: RunningPostgres;
  const database = {} as { sql: postgres.Sql; migrateWith: (folder: string) => Promise<void> };

  beforeAll(async () => {
    server = await startTemporaryPostgres();
    database.sql = postgres(server.url, { max: 1, onnotice: () => {} });
    database.migrateWith = async (folder) => {
      const connection = postgres(server.url, { max: 1, onnotice: () => {} });
      try {
        await migrate(drizzle(connection), { migrationsFolder: folder });
      } finally {
        await connection.end();
      }
    };
  });

  afterAll(async () => {
    await database.sql.end();
    await server.stop();
  });

  return database;
}

export async function migrationsThrough(tag: string) {
  const folder = await mkdtemp(join(tmpdir(), "huygen-migrations-"));
  await cp(migrationsFolder, folder, { recursive: true });
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalPath, "utf8"));
  const through = journal.entries.findIndex((entry: { tag: string }) => entry.tag === tag);
  expect(through).toBeGreaterThanOrEqual(0);
  journal.entries = journal.entries.slice(0, through + 1);
  await writeFile(journalPath, JSON.stringify(journal));
  return folder;
}
