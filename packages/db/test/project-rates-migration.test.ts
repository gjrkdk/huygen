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

it("gives every existing project its rate as first rate, from its creation date in UTC, and drops the old columns", async () => {
  await migrateWithFolder(await migrationsThrough("0010_invoice_line_tasks"));
  await sql`alter database postgres set timezone to 'Europe/Amsterdam'`;
  const [workspace] = await sql`insert into workspaces default values returning id`;
  const [client] = await sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspace!.id}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const projects = await sql`
    insert into projects (workspace_id, client_id, name, hourly_rate_amount, hourly_rate_currency, created_at)
    values
      (${workspace!.id}, ${client!.id}, 'Website', 9550, 'EUR', '2026-03-14 10:00:00+00'),
      (${workspace!.id}, ${client!.id}, 'Late evening', 12000, 'EUR', '2026-11-30 23:30:00+00'),
      (${workspace!.id}, ${client!.id}, 'Free', 0, 'EUR', '2026-12-01 00:00:00+00')
    returning id, name`;

  await migrateWithFolder(migrationsFolder);

  const rates = await sql`
    select p.name, r.workspace_id, r.hourly_rate_amount, r.hourly_rate_currency, r.starts_on::text as starts_on
    from project_rates r join projects p on p.workspace_id = r.workspace_id and p.id = r.project_id
    order by p.name`;
  expect(rates).toHaveLength(projects.length);
  expect(rates.map((rate) => ({ ...rate }))).toEqual([
    { name: "Free", workspace_id: workspace!.id, hourly_rate_amount: 0, hourly_rate_currency: "EUR", starts_on: "2026-12-01" },
    { name: "Late evening", workspace_id: workspace!.id, hourly_rate_amount: 12000, hourly_rate_currency: "EUR", starts_on: "2026-11-30" },
    { name: "Website", workspace_id: workspace!.id, hourly_rate_amount: 9550, hourly_rate_currency: "EUR", starts_on: "2026-03-14" },
  ]);
  const oldColumns = await sql`
    select column_name from information_schema.columns
    where table_name = 'projects' and column_name like 'hourly_rate_%'`;
  expect(oldColumns).toEqual([]);
});
