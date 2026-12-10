import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("gives every existing workspace the tax name VAT and keeps its Chamber of Commerce number as its company registration number", async () => {
  await database.migrateThrough("0024_client_vat_check");
  await database.sql`insert into workspaces (company_name, chamber_of_commerce_number) values ('Acme', '12345678'), ('Bare', null)`;

  await database.migrateAll();

  const workspaces = await database.sql`select company_name, tax_name, company_registration_number from workspaces order by company_name`;
  expect(workspaces.map((workspace) => ({ ...workspace }))).toEqual([
    { company_name: "Acme", tax_name: "VAT", company_registration_number: "12345678" },
    { company_name: "Bare", tax_name: "VAT", company_registration_number: null },
  ]);
});
