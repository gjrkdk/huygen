import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { changeClient } from "./change-client";
import { listClients } from "./list-clients";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

let actor: Actor;

beforeAll(async () => {
  actor = (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
});

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

const invalidAddress = "Enter each invoice email address as an email address, such as billing@example.com.";

describe("invoice email addresses of a client", () => {
  it("gives a new client no invoice email addresses and no e-invoice attached to emails", async () => {
    const client = await addClient(database, actor, acme);

    expect(client).toMatchObject({ invoiceEmailAddresses: [], attachEInvoice: false });
  });

  it("keeps the invoice email addresses and the attach setting of a new client", async () => {
    const client = await addClient(database, actor, {
      ...acme,
      invoiceEmailAddresses: [" billing@acme.example ", "ap@acme.example"],
      attachEInvoice: true,
    });

    expect(client).toMatchObject({ invoiceEmailAddresses: ["billing@acme.example", "ap@acme.example"], attachEInvoice: true });
    expect((await listClients(database, actor)).find(({ id }) => id === client.id)).toMatchObject({
      invoiceEmailAddresses: ["billing@acme.example", "ap@acme.example"],
      attachEInvoice: true,
    });
  });

  it("leaves out blank addresses", async () => {
    const client = await addClient(database, actor, { ...acme, invoiceEmailAddresses: ["billing@acme.example", "  "] });

    expect(client.invoiceEmailAddresses).toEqual(["billing@acme.example"]);
  });

  it("keeps an address given twice once", async () => {
    const client = await addClient(database, actor, { ...acme, invoiceEmailAddresses: ["billing@acme.example", " billing@acme.example"] });

    expect(client.invoiceEmailAddresses).toEqual(["billing@acme.example"]);
  });

  it.each(["billing", "billing@acme", "bill ing@acme.example", "billing@@acme.example"])(
    "refuses %s as an invoice email address",
    async (address) => {
      expect(await invalidFieldsOf(addClient(database, actor, { ...acme, invoiceEmailAddresses: [address] }))).toEqual({
        invoiceEmailAddresses: invalidAddress,
      });
    },
  );

  it("changes the addresses and the attach setting and writes both to the audit log", async () => {
    const client = await addClient(database, actor, { ...acme, invoiceEmailAddresses: ["billing@acme.example"] });

    const changed = await changeClient(database, actor, client.id, {
      ...acme,
      invoiceEmailAddresses: ["ap@acme.example"],
      attachEInvoice: true,
    });

    expect(changed).toMatchObject({ invoiceEmailAddresses: ["ap@acme.example"], attachEInvoice: true });
    expect(await listAuditRecords(database, actor, client.id)).toEqual([
      expect.objectContaining({ action: "client.added", after: expect.objectContaining({ invoiceEmailAddresses: ["billing@acme.example"], attachEInvoice: false }) }),
      expect.objectContaining({
        action: "client.changed",
        before: expect.objectContaining({ invoiceEmailAddresses: ["billing@acme.example"], attachEInvoice: false }),
        after: expect.objectContaining({ invoiceEmailAddresses: ["ap@acme.example"], attachEInvoice: true }),
      }),
    ]);
  });

  it("keeps the addresses and the attach setting when a change leaves them out", async () => {
    const client = await addClient(database, actor, { ...acme, invoiceEmailAddresses: ["billing@acme.example"], attachEInvoice: true });

    const changed = await changeClient(database, actor, client.id, { ...acme, name: "Acme B.V." });

    expect(changed).toMatchObject({ invoiceEmailAddresses: ["billing@acme.example"], attachEInvoice: true });
  });

  it("removes every address with an empty list", async () => {
    const client = await addClient(database, actor, { ...acme, invoiceEmailAddresses: ["billing@acme.example"] });

    expect((await changeClient(database, actor, client.id, { ...acme, invoiceEmailAddresses: [] })).invoiceEmailAddresses).toEqual([]);
  });
});
