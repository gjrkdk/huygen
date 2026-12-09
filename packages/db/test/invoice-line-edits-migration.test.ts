import { expect, it } from "vitest";
import { migrationsFolder, migrationsThrough, temporaryPostgres } from "./migrations";

const database = temporaryPostgres();

it("describes every existing invoice line by its project and task, and marks none as changed", async () => {
  await database.migrateWith(await migrationsThrough("0015_invoice_details"));
  const { sql } = database;
  const [workspace] = await sql`insert into workspaces default values returning id`;
  const workspaceId = workspace!.id;
  const [client] = await sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspaceId}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const [project] = await sql`
    insert into projects (workspace_id, client_id, name) values (${workspaceId}, ${client!.id}, 'Website') returning id`;
  const [task] = await sql`
    insert into tasks (workspace_id, name, billable) values (${workspaceId}, 'Design', true) returning id`;
  const [invoice] = await sql`
    insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end)
    values (${workspaceId}, ${client!.id}, 'Acme', 'draft', '2026-11-01', '2026-11-30')
    returning id`;
  await sql`
    insert into invoice_lines
      (workspace_id, invoice_id, position, project_id, project_name, task_id, task_name,
       minutes, rate_amount, rate_currency, amount, vat_rate_basis_points)
    values
      (${workspaceId}, ${invoice!.id}, 0, ${project!.id}, 'Website', null, null, 60, 9550, 'EUR', 9550, 2100),
      (${workspaceId}, ${invoice!.id}, 1, ${project!.id}, 'Website', ${task!.id}, 'Design', 30, 9550, 'EUR', 4775, 2100)`;

  await database.migrateWith(migrationsFolder);

  const lines = await sql`
    select description, original_minutes, original_rate_amount from invoice_lines order by position`;
  expect(lines.map((line) => ({ ...line }))).toEqual([
    { description: "Website", original_minutes: null, original_rate_amount: null },
    { description: "Website, Design", original_minutes: null, original_rate_amount: null },
  ]);
});
