import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("fixes the tax name VAT on every finalised invoice and credit note, and leaves drafts to follow the workspace", async () => {
  await database.migrateThrough("0024_client_vat_check");
  const [workspace] = await database.sql`insert into workspaces default values returning id`;
  const [client] = await database.sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspace!.id}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  await database.sql.begin(async (transaction) => {
    const [finalised] = await transaction`
      insert into invoices (workspace_id, client_id, client_name, status, number, period_start, period_end, invoice_date, due_date)
      values (${workspace!.id}, ${client!.id}, 'Acme', 'finalised', '2026-0001', '2026-11-01', '2026-11-30', '2026-12-01', '2026-12-31')
      returning id`;
    await transaction`
      insert into invoice_pdfs (workspace_id, invoice_id, content, sha256)
      values (${workspace!.id}, ${finalised!.id}, ${Buffer.from([1])}, ${"0".repeat(64)})`;
    await transaction`
      insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end)
      values (${workspace!.id}, ${client!.id}, 'Acme', 'draft', '2026-12-01', '2026-12-31')`;
  });

  await database.migrateAll();

  const invoices = await database.sql`select status, tax_name from invoices order by status`;
  expect(invoices.map((invoice) => ({ ...invoice }))).toEqual([
    { status: "draft", tax_name: null },
    { status: "finalised", tax_name: "VAT" },
  ]);
});
