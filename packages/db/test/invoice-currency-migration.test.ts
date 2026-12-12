import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("puts existing workspaces, clients and invoices in euros and leaves the stored PDF alone", async () => {
  await database.migrateThrough("0035_invoice_languages");
  const [workspace] = await database.sql`insert into workspaces default values returning id`;
  const [client] = await database.sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${workspace!.id}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')
    returning id`;
  const storedPdf = Buffer.from([37, 80, 68, 70]);
  const storedHash = "b".repeat(64);
  await database.sql.begin(async (transaction) => {
    const [finalised] = await transaction`
      insert into invoices (workspace_id, client_id, client_name, status, number, period_start, period_end, invoice_date, due_date, tax_treatment, tax_name)
      values (${workspace!.id}, ${client!.id}, 'Acme', 'finalised', '2026-0001', '2026-11-01', '2026-11-30', '2026-12-01', '2026-12-31', 'standard', 'VAT')
      returning id`;
    await transaction`
      insert into invoice_pdfs (workspace_id, invoice_id, content, sha256)
      values (${workspace!.id}, ${finalised!.id}, ${storedPdf}, ${storedHash})`;
    await transaction`
      insert into invoices (workspace_id, client_id, client_name, status, period_start, period_end, tax_treatment)
      values (${workspace!.id}, ${client!.id}, 'Acme', 'draft', '2026-12-01', '2026-12-31', 'standard')`;
  });

  await database.migrateAll();

  const [{ default_currency }] = (await database.sql`select default_currency from workspaces`) as [{ default_currency: string }];
  expect(default_currency).toBe("EUR");
  const [{ currency }] = (await database.sql`select currency from clients`) as [{ currency: string }];
  expect(currency).toBe("EUR");
  const invoices = await database.sql`select status, currency from invoices order by status`;
  expect(invoices.map((invoice) => ({ ...invoice }))).toEqual([
    { status: "draft", currency: "EUR" },
    { status: "finalised", currency: "EUR" },
  ]);
  const [pdf] = await database.sql`select content, sha256 from invoice_pdfs`;
  expect(Buffer.from(pdf!.content)).toEqual(storedPdf);
  expect(pdf!.sha256).toBe(storedHash);
});
