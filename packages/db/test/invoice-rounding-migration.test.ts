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

it("gives every entry already on an invoice its real duration as invoiced minutes, and none to the others", async () => {
  await migrateWithFolder(await migrationsThrough("0015_invoice_details"));
  const [workspace] = await sql`insert into workspaces default values returning id`;
  const [user] = await sql`insert into users (id, name, email) values ('user-1', 'Ada', 'ada@example.com') returning id`;
  await sql`insert into members (workspace_id, user_id, role) values (${workspace!.id}, ${user!.id}, 'owner')`;
  const [client] = await sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspace!.id}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const [project] = await sql`
    insert into projects (workspace_id, client_id, name) values (${workspace!.id}, ${client!.id}, 'Website') returning id`;
  const [invoice] = await sql`
    insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end)
    values (${workspace!.id}, ${client!.id}, 'Acme', 'draft', '2026-11-01', '2026-11-30')
    returning id`;
  const [line] = await sql`
    insert into invoice_lines (workspace_id, invoice_id, position, project_id, project_name, minutes, rate_amount, rate_currency, amount, vat_rate_basis_points)
    values (${workspace!.id}, ${invoice!.id}, 0, ${project!.id}, 'Website', 7, 6000, 'EUR', 700, 2100)
    returning id`;
  await sql`
    insert into time_entries (workspace_id, user_id, project_id, date, duration_minutes, hourly_rate_amount, hourly_rate_currency, invoice_line_id, note)
    values
      (${workspace!.id}, ${user!.id}, ${project!.id}, '2026-11-02', 7, 6000, 'EUR', ${line!.id}, 'invoiced'),
      (${workspace!.id}, ${user!.id}, ${project!.id}, '2026-11-03', 20, 6000, 'EUR', null, 'not invoiced')`;

  await migrateWithFolder(migrationsFolder);

  const entries = await sql`select note, invoiced_minutes from time_entries order by date`;
  expect(entries.map((entry) => ({ ...entry }))).toEqual([
    { note: "invoiced", invoiced_minutes: 7 },
    { note: "not invoiced", invoiced_minutes: null },
  ]);
});
