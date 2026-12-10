import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("gives existing lines the standard or zero rated category and existing invoices the standard treatment, leaving stored PDFs untouched", async () => {
  await database.migrateThrough("0023_time_entry_taken_off");
  const { sql } = database;
  const [workspace] = await sql`insert into workspaces default values returning id`;
  const workspaceId = workspace!.id;
  const [client] = await sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspaceId}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const [draft, finalised] = await sql`
    insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end)
    values
      (${workspaceId}, ${client!.id}, 'Acme', 'draft', '2026-11-01', '2026-11-30'),
      (${workspaceId}, ${client!.id}, 'Acme', 'draft', '2026-10-01', '2026-10-31')
    returning id`;
  await sql`
    insert into invoice_lines
      (workspace_id, invoice_id, position, kind, description, quantity_thousandths, rate_amount, rate_currency, amount, vat_rate_basis_points)
    values
      (${workspaceId}, ${draft!.id}, 0, 'manual', 'Licence', 1000, 9550, 'EUR', 9550, 2100),
      (${workspaceId}, ${draft!.id}, 1, 'manual', 'Book', 1000, 1000, 'EUR', 1000, 0),
      (${workspaceId}, ${finalised!.id}, 0, 'manual', 'Licence', 1000, 9550, 'EUR', 9550, 900),
      (${workspaceId}, ${finalised!.id}, 1, 'manual', 'Book', 1000, 1000, 'EUR', 1000, 0)`;
  await sql.begin(async (transaction) => {
    await transaction`
      update invoices set status = 'finalised', number = '2026-0001', invoice_date = '2026-11-01', due_date = '2026-11-15'
      where id = ${finalised!.id}`;
    await transaction`
      insert into invoice_pdfs (workspace_id, invoice_id, content, sha256)
      values (${workspaceId}, ${finalised!.id}, '\\x01', ${"1".repeat(64)})`;
  });

  await database.migrateAll();

  const invoices = await sql`select tax_treatment, tax_exemption_reason from invoices`;
  expect(invoices.map((invoice) => ({ ...invoice }))).toEqual([
    { tax_treatment: "standard", tax_exemption_reason: null },
    { tax_treatment: "standard", tax_exemption_reason: null },
  ]);
  const lines = await sql`
    select description, tax_category from invoice_lines order by invoice_id = ${finalised!.id}, position`;
  expect(lines.map((line) => ({ ...line }))).toEqual([
    { description: "Licence", tax_category: "S" },
    { description: "Book", tax_category: "Z" },
    { description: "Licence", tax_category: "S" },
    { description: "Book", tax_category: "Z" },
  ]);
  const [pdf] = await sql`select content, sha256 from invoice_pdfs`;
  expect({ ...pdf }).toEqual({ content: Buffer.from([1]), sha256: "1".repeat(64) });
  await expect(sql`update invoice_lines set tax_category = 'S' where invoice_id = ${finalised!.id}`).rejects.toThrow(
    "cannot be changed",
  );
  await expect(sql`update invoice_lines set tax_category = 'S' where description = 'Book'`).rejects.toThrow(
    "invoice_lines_tax_category_rate_check",
  );
  await expect(sql`update invoices set tax_treatment = 'exempt' where id = ${draft!.id}`).rejects.toThrow(
    "invoices_tax_exemption_reason_check",
  );
});
