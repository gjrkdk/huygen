import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { InvalidClient } from "./invalid-client";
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

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

describe("addClient", () => {
  it("adds a client to the actor's workspace", async () => {
    const client = await addClient(database, ours, acme);

    expect(client).toMatchObject({ ...acme, workspaceId: ours.workspaceId });
    expect(await listClients(database, ours)).toContainEqual(client);
  });

  it("refuses a client without a name", async () => {
    await expect(addClient(database, ours, { ...acme, name: "   " })).rejects.toThrow(new InvalidClient("A client needs a name."));
  });

  it.each([
    ["street", "A client needs a street."],
    ["postalCode", "A client needs a postal code."],
    ["city", "A client needs a city."],
  ] as const)("refuses a client without a %s", async (field, message) => {
    await expect(addClient(database, ours, { ...acme, [field]: "" })).rejects.toThrow(new InvalidClient(message));
  });

  it.each(["", "NLD", "nl", "N1"])("refuses the country %j", async (country) => {
    await expect(addClient(database, ours, { ...acme, country })).rejects.toThrow(
      new InvalidClient("A client needs a country as a two-letter ISO code, such as NL."),
    );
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
    expect(await listClients(database, theirs)).toContainEqual(secret);
  });
});
