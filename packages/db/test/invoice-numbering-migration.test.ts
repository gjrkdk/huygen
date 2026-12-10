import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startTemporaryPostgres, type RunningPostgres } from "../src/postgres";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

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

async function migrationsThrough(tag: string) {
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

async function migrateWithFolder(folder: string) {
  const connection = postgres(server.url, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(connection), { migrationsFolder: folder });
  } finally {
    await connection.end();
  }
}

it("counts the numbers a series already gave out as used", async () => {
  await migrateWithFolder(await migrationsThrough("0018_finalised_invoices"));
  const [workspace] = await sql`insert into workspaces default values returning id`;
  await sql`insert into invoice_number_series (workspace_id, key, next_number) values (${workspace!.id}, '2026', 4)`;

  await migrateWithFolder(migrationsFolder);

  const series = await sql`select key, next_number, last_used_number from invoice_number_series`;
  expect(series.map((row) => ({ ...row }))).toEqual([{ key: "2026", next_number: 4, last_used_number: 3 }]);
});
