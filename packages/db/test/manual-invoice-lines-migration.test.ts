import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("makes every existing invoice line a time line, also on a finalised invoice, which stays unchangeable", async () => {
  await database.migrateThrough("0021_invoice_line_edits");
  const { sql } = database;
  const [workspace] = await sql`insert into workspaces default values returning id`;
  const workspaceId = workspace!.id;
  const [client] = await sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspaceId}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const [project] = await sql`
    insert into projects (workspace_id, client_id, name) values (${workspaceId}, ${client!.id}, 'Website') returning id`;
  const [draft, finalised] = await sql`
    insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end)
    values
      (${workspaceId}, ${client!.id}, 'Acme', 'draft', '2026-11-01', '2026-11-30'),
      (${workspaceId}, ${client!.id}, 'Acme', 'draft', '2026-10-01', '2026-10-31')
    returning id`;
  await sql`
    insert into invoice_lines
      (workspace_id, invoice_id, position, description, project_id, project_name, minutes, rate_amount, rate_currency, amount, vat_rate_basis_points)
    values
      (${workspaceId}, ${draft!.id}, 0, 'Website', ${project!.id}, 'Website', 60, 9550, 'EUR', 9550, 2100),
      (${workspaceId}, ${finalised!.id}, 0, 'Website', ${project!.id}, 'Website', 90, 9550, 'EUR', 14325, 2100)`;
  await sql.begin(async (transaction) => {
    await transaction`
      update invoices set status = 'finalised', number = '2026-0001', invoice_date = '2026-11-01', due_date = '2026-11-15'
      where id = ${finalised!.id}`;
    await transaction`
      insert into invoice_pdfs (workspace_id, invoice_id, content, sha256)
      values (${workspaceId}, ${finalised!.id}, '\\x00', ${"0".repeat(64)})`;
  });

  await database.migrateAll();

  const lines = await sql`select kind, quantity_thousandths from invoice_lines order by invoice_id = ${finalised!.id}`;
  expect(lines.map((line) => ({ ...line }))).toEqual([
    { kind: "time", quantity_thousandths: null },
    { kind: "time", quantity_thousandths: null },
  ]);
  await expect(sql`update invoice_lines set kind = 'manual' where invoice_id = ${finalised!.id}`).rejects.toThrow(
    "cannot be changed",
  );
  await expect(
    sql`insert into invoice_lines (workspace_id, invoice_id, position, kind, description, rate_amount, rate_currency, amount, vat_rate_basis_points, tax_category)
        values (${workspaceId}, ${draft!.id}, 1, 'manual', 'Licence', 1000, 'EUR', 1000, 2100, 'S')`,
  ).rejects.toThrow("invoice_lines_manual_check");
});
