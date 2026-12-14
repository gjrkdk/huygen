import { expect, it } from "vitest";
import { databaseForMigrationTests } from "./migrations";

const database = databaseForMigrationTests();

it("gives every existing workspace its owner's login address and every client no invoice email addresses", async () => {
  await database.migrateThrough("0040_manual_exchange_rate");
  const [owned] = await database.sql`insert into workspaces default values returning id`;
  const [other] = await database.sql`insert into workspaces default values returning id`;
  await database.sql`
    insert into users (id, name, email) values
      ('owner', '', 'owner@acme.example'),
      ('admin', '', 'admin@acme.example'),
      ('other', '', 'other@globex.example')`;
  await database.sql`
    insert into members (workspace_id, user_id, role) values
      (${owned!.id}, 'admin', 'admin'),
      (${owned!.id}, 'owner', 'owner'),
      (${other!.id}, 'other', 'owner')`;
  await database.sql`
    insert into clients (workspace_id, name, street, postal_code, city, country)
    values (${owned!.id}, 'Acme', 'Keizersgracht 1', '1015 CJ', 'Amsterdam', 'NL')`;

  await database.migrateAll();

  const workspaces = await database.sql`select id, invoice_email_address from workspaces`;
  expect(Object.fromEntries(workspaces.map((workspace) => [workspace.id, workspace.invoice_email_address]))).toEqual({
    [owned!.id]: "owner@acme.example",
    [other!.id]: "other@globex.example",
  });
  const [client] = await database.sql`select invoice_email_addresses, attach_e_invoice from clients`;
  expect({ ...client }).toEqual({ invoice_email_addresses: [], attach_e_invoice: false });
});
