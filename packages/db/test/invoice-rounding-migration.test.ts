import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("gives every entry already on an invoice its real duration as invoiced minutes, and none to the others", async () => {
  await database.migrateThrough("0015_invoice_details");
  const [workspace] = await database.sql`insert into workspaces default values returning id`;
  const [user] = await database.sql`insert into users (id, name, email) values ('user-1', 'Ada', 'ada@example.com') returning id`;
  await database.sql`insert into members (workspace_id, user_id, role) values (${workspace!.id}, ${user!.id}, 'owner')`;
  const [client] = await database.sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspace!.id}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const [project] = await database.sql`
    insert into projects (workspace_id, client_id, name) values (${workspace!.id}, ${client!.id}, 'Website') returning id`;
  const [invoice] = await database.sql`
    insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end)
    values (${workspace!.id}, ${client!.id}, 'Acme', 'draft', '2026-11-01', '2026-11-30')
    returning id`;
  const [line] = await database.sql`
    insert into invoice_lines (workspace_id, invoice_id, position, project_id, project_name, minutes, rate_amount, rate_currency, amount, vat_rate_basis_points)
    values (${workspace!.id}, ${invoice!.id}, 0, ${project!.id}, 'Website', 7, 6000, 'EUR', 700, 2100)
    returning id`;
  await database.sql`
    insert into time_entries (workspace_id, user_id, project_id, date, duration_minutes, hourly_rate_amount, hourly_rate_currency, invoice_line_id, note)
    values
      (${workspace!.id}, ${user!.id}, ${project!.id}, '2026-11-02', 7, 6000, 'EUR', ${line!.id}, 'invoiced'),
      (${workspace!.id}, ${user!.id}, ${project!.id}, '2026-11-03', 20, 6000, 'EUR', null, 'not invoiced')`;

  await database.migrateAll();

  const entries = await database.sql`select note, invoiced_minutes from time_entries order by date`;
  expect(entries.map((entry) => ({ ...entry }))).toEqual([
    { note: "invoiced", invoiced_minutes: 7 },
    { note: "not invoiced", invoiced_minutes: null },
  ]);
});
