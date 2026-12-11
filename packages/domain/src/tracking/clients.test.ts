import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { createIdentity, type Actor } from "../identity/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { addClient } from "./add-client";
import { changeClient } from "./change-client";
import { ClientNotFound } from "./client-not-found";
import { listClients } from "./list-clients";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

let ours: Actor;
let theirs: Actor;

beforeAll(async () => {
  ours = (await identity.signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
  theirs = (await identity.signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
});

function stored(client: object) {
  return Object.fromEntries(Object.entries(client).filter(([field]) => field !== "vatWarning"));
}

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

describe("addClient", () => {
  it("adds a client to the actor's workspace", async () => {
    const client = await addClient(database, ours, acme);

    expect(client).toMatchObject({ ...acme, vatNumber: null, paymentTermDays: null, workspaceId: ours.workspaceId });
    expect(await listClients(database, ours)).toContainEqual(stored(client));
  });

  it("adds a client with a VAT number and a payment term of its own", async () => {
    const client = await addClient(database, ours, { ...acme, vatNumber: " NL987654321B01 ", paymentTermDays: 14 });

    expect(client).toMatchObject({ vatNumber: "NL987654321B01", paymentTermDays: 14 });
  });

  it("stores a blank VAT number as absent", async () => {
    expect((await addClient(database, ours, { ...acme, vatNumber: "  " })).vatNumber).toBeNull();
  });

  it.each([-1, 366, 2.5])("refuses a payment term of %d days", async (paymentTermDays) => {
    expect(await invalidFieldsOf(addClient(database, ours, { ...acme, paymentTermDays }))).toEqual({
      paymentTermDays: "Enter a payment term in whole days, from 0 to 365.",
    });
  });

  it("refuses a client without a name", async () => {
    expect(await invalidFieldsOf(addClient(database, ours, { ...acme, name: "   " }))).toEqual({
      name: "A client needs a name.",
    });
  });

  it.each([
    ["street", "A client needs a street."],
    ["postalCode", "A client needs a postal code."],
    ["city", "A client needs a city."],
  ] as const)("refuses a client without a %s", async (field, message) => {
    expect(await invalidFieldsOf(addClient(database, ours, { ...acme, [field]: "" }))).toEqual({ [field]: message });
  });

  it("refuses every missing field at once, each with its own message", async () => {
    expect(await invalidFieldsOf(addClient(database, ours, { name: "", street: "", postalCode: "", city: "", country: "" }))).toEqual({
      name: "A client needs a name.",
      street: "A client needs a street.",
      postalCode: "A client needs a postal code.",
      city: "A client needs a city.",
      country: "A client needs a country as a two-letter ISO code, such as NL.",
    });
  });

  it.each(["", "NLD", "nl", "N1"])("refuses the country %j", async (country) => {
    expect(await invalidFieldsOf(addClient(database, ours, { ...acme, country }))).toEqual({
      country: "A client needs a country as a two-letter ISO code, such as NL.",
    });
  });
});

describe("changeClient", () => {
  it("changes the details of a client, its VAT number and its payment term", async () => {
    const client = await addClient(database, ours, acme);
    const change = { ...acme, name: "Acme B.V.", vatNumber: "NL987654321B01", paymentTermDays: 60 };

    const changed = await changeClient(database, ours, client.id, change);

    expect(changed).toMatchObject({ id: client.id, ...change });
    expect(await listClients(database, ours)).toContainEqual(stored(changed));
  });

  it("removes a VAT number and a payment term that are left out", async () => {
    const client = await addClient(database, ours, { ...acme, vatNumber: "NL987654321B01", paymentTermDays: 14 });

    const changed = await changeClient(database, ours, client.id, acme);

    expect(changed).toMatchObject({ vatNumber: null, paymentTermDays: null });
  });

  it("writes the client before and after the change to the audit log", async () => {
    const client = await addClient(database, ours, acme);

    await changeClient(database, ours, client.id, { ...acme, vatNumber: "NL987654321B01", paymentTermDays: 14 });

    expect(await listAuditRecords(database, ours, client.id)).toEqual([
      expect.objectContaining({
        action: "client.changed",
        actorUserId: ours.userId,
        before: { ...acme, vatNumber: null, paymentTermDays: null, fixedTaxTreatment: null },
        after: { ...acme, vatNumber: "NL987654321B01", paymentTermDays: 14, fixedTaxTreatment: null },
      }),
    ]);
  });

  it("refuses invalid details and changes nothing", async () => {
    const client = await addClient(database, ours, acme);

    expect(await invalidFieldsOf(changeClient(database, ours, client.id, { ...acme, name: "", paymentTermDays: 400 }))).toEqual({
      name: "A client needs a name.",
      paymentTermDays: "Enter a payment term in whole days, from 0 to 365.",
    });
    expect(await listClients(database, ours)).toContainEqual(stored(client));
  });

  it("does not change a client of another workspace", async () => {
    const secret = await addClient(database, theirs, acme);

    await expect(changeClient(database, ours, secret.id, { ...acme, name: "Taken" })).rejects.toThrow(ClientNotFound);
    await expect(changeClient(database, ours, "not-a-uuid", acme)).rejects.toThrow(ClientNotFound);
    expect(await listClients(database, theirs)).toContainEqual(stored(secret));
  });
});

describe("listClients", () => {
  it("lists the clients of the workspace by name", async () => {
    const workspace = (await identity.signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
    await addClient(database, workspace, { ...acme, name: "Zeta" });
    await addClient(database, workspace, { ...acme, name: "Alpha" });

    const clients = await listClients(database, workspace);

    expect(clients.map((client) => client.name)).toEqual(["Alpha", "Zeta"]);
  });

  it("does not show the clients of another workspace", async () => {
    const secret = await addClient(database, theirs, { ...acme, name: "Theirs Only" });

    const visible = await listClients(database, ours);

    expect(visible.map((client) => client.id)).not.toContain(secret.id);
    expect(await listClients(database, theirs)).toContainEqual(stored(secret));
  });
});
