import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("describes every existing invoice line by its project and task, also on a finalised invoice, and marks none as changed", async () => {
  await database.migrateThrough("0020_invoice_numbering");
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
  const [draft, finalised] = await sql`
    insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end)
    values
      (${workspaceId}, ${client!.id}, 'Acme', 'draft', '2026-11-01', '2026-11-30'),
      (${workspaceId}, ${client!.id}, 'Acme', 'draft', '2026-10-01', '2026-10-31')
    returning id`;
  await sql`
    insert into invoice_lines
      (workspace_id, invoice_id, position, project_id, project_name, task_id, task_name,
       minutes, rate_amount, rate_currency, amount, vat_rate_basis_points)
    values
      (${workspaceId}, ${draft!.id}, 0, ${project!.id}, 'Website', null, null, 60, 9550, 'EUR', 9550, 2100),
      (${workspaceId}, ${draft!.id}, 1, ${project!.id}, 'Website', ${task!.id}, 'Design', 30, 9550, 'EUR', 4775, 2100),
      (${workspaceId}, ${finalised!.id}, 0, ${project!.id}, 'Website', ${task!.id}, 'Design', 90, 9550, 'EUR', 14325, 2100)`;
  await sql.begin(async (transaction) => {
    await transaction`
      update invoices set status = 'finalised', number = '2026-0001', invoice_date = '2026-11-01', due_date = '2026-11-15'
      where id = ${finalised!.id}`;
    await transaction`
      insert into invoice_pdfs (workspace_id, invoice_id, content, sha256)
      values (${workspaceId}, ${finalised!.id}, '\\x00', ${"0".repeat(64)})`;
  });

  await database.migrateAll();

  const lines = await sql`
    select description, original_minutes, original_rate_amount from invoice_lines order by invoice_id = ${finalised!.id}, position`;
  expect(lines.map((line) => ({ ...line }))).toEqual([
    { description: "Website", original_minutes: null, original_rate_amount: null },
    { description: "Website, Design", original_minutes: null, original_rate_amount: null },
    { description: "Website, Design", original_minutes: null, original_rate_amount: null },
  ]);
  await expect(sql`update invoice_lines set description = 'Changed' where invoice_id = ${finalised!.id}`).rejects.toThrow(
    "cannot be changed",
  );
});
