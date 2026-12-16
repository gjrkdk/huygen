import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("records who did each credited time entry that still exists, and keeps the record unchangeable", async () => {
  await database.migrateThrough("0057_member_rates_and_billing_mode");
  const { sql } = database;
  const [workspace] = await sql`insert into workspaces default values returning id`;
  const workspaceId = workspace!.id;
  await sql`insert into users (id, name, email) values ('grace', 'Grace Hopper', 'grace@example.com')`;
  await sql`insert into members (workspace_id, user_id, role) values (${workspaceId}, 'grace', 'owner')`;
  const [client] = await sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspaceId}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const [project] = await sql`
    insert into projects (workspace_id, client_id, name) values (${workspaceId}, ${client!.id}, 'Website') returning id`;
  const [invoice] = await sql`
    insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end, tax_treatment)
    values (${workspaceId}, ${client!.id}, 'Acme', 'draft', '2026-11-01', '2026-11-30', 'standard')
    returning id`;
  const [line] = await sql`
    insert into invoice_lines
      (workspace_id, invoice_id, position, kind, project_id, project_name, description,
       minutes, rate_amount, rate_currency, amount, vat_rate_basis_points, tax_category)
    values (${workspaceId}, ${invoice!.id}, 0, 'time', ${project!.id}, 'Website', 'Website', 60, 9550, 'EUR', 9550, 2100, 'S')
    returning id`;
  const [entry] = await sql`
    insert into time_entries (workspace_id, user_id, project_id, date, duration_minutes, hourly_rate_amount, hourly_rate_currency)
    values (${workspaceId}, 'grace', ${project!.id}, '2026-11-02', 60, 9550, 'EUR')
    returning id`;
  const deletedEntryId = randomUUID();
  await sql`
    insert into credited_time_entries (workspace_id, invoice_line_id, time_entry_id, date, duration_minutes, invoiced_minutes)
    values
      (${workspaceId}, ${line!.id}, ${entry!.id}, '2026-11-02', 60, 60),
      (${workspaceId}, ${line!.id}, ${deletedEntryId}, '2026-11-03', 30, 30)`;

  await database.migrateAll();

  const credited = await sql`select time_entry_id, user_id from credited_time_entries order by date`;
  expect(credited.map((row) => ({ ...row }))).toEqual([
    { time_entry_id: entry!.id, user_id: "grace" },
    { time_entry_id: deletedEntryId, user_id: null },
  ]);
  await expect(sql`update credited_time_entries set duration_minutes = 1`).rejects.toThrow("cannot be changed");
});
