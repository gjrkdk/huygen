import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { clientsWithDetails, projectsWithRates } from "../../test/admin-view";
import { testIdentityOptions } from "../../test/identity";
import { colleagueOf } from "../../test/members";
import { listAuditRecords } from "../audit/list-audit-records";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { creditInvoice } from "../billing/credit-invoice";
import { finaliseInvoice } from "../billing/finalise-invoice";
import { createIdentity, Forbidden, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addTimeEntry } from "./add-time-entry";
import { ClientInUse } from "./client-in-use";
import { ClientNotFound } from "./client-not-found";
import { deleteClient } from "./delete-client";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const studio = { companyName: "Studio", street: "Main Street 1", postalCode: "1011 AB", city: "Amsterdam", country: "NL", vatNumber: "NL123456789B01", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };
const hourlyRate = { amount: 9500, currency: "EUR" as const };
const render = async () => new TextEncoder().encode(randomUUID());

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return actor;
}

let owner: Actor;
let clientId: string;

beforeEach(async () => {
  owner = await signUp();
  clientId = (await addClient(database, owner, acme)).id;
});

describe("deleteClient", () => {
  it("deletes a client without projects and invoices and records what it was", async () => {
    const globex = await addClient(database, owner, { ...acme, name: "Globex" });
    const admin = await colleagueOf(database, identity, owner, "admin");

    await deleteClient(database, admin, clientId);

    expect((await clientsWithDetails(database, owner)).map(({ id }) => id)).toEqual([globex.id]);
    const deletions = (await listAuditRecords(database, owner, clientId)).filter(({ action }) => action === "client.deleted");
    expect(deletions).toEqual([
      {
        action: "client.deleted",
        actorUserId: admin.userId,
        occurredAt: expect.any(Date),
        subjectId: clientId,
        before: expect.objectContaining({ ...acme, currency: "EUR", invoiceEmailAddresses: [], vatCheck: null }),
        after: null,
      },
    ]);
  });

  it("refuses while the client has a project, which stays", async () => {
    await addProject(database, owner, { clientId, name: "Website", hourlyRate });

    await expect(deleteClient(database, owner, clientId)).rejects.toThrow(new ClientInUse({ projects: true, invoices: false }));
    await expect(deleteClient(database, owner, clientId)).rejects.toThrow("This client has projects, so it cannot be deleted.");

    expect((await projectsWithRates(database, owner)).map(({ name }) => name)).toEqual(["Website"]);
  });

  it("refuses while the client has a draft or an invoice, naming what is in the way", async () => {
    await updateWorkspaceSettings(database, owner, studio);
    const project = await addProject(database, owner, { clientId, name: "Website", hourlyRate });
    await addTimeEntry(database, owner, { projectId: project.id, date: "2026-11-04", duration: "1" });
    const draft = await createDraftInvoice(database, owner, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
    await expect(deleteClient(database, owner, clientId)).rejects.toThrow("This client has projects and invoices or drafts, so it cannot be deleted.");
    const invoice = await finaliseInvoice(database, owner, draft.id, render, "2026-12-01");
    await creditInvoice(database, owner, invoice.id, render, "2026-12-01");

    await expect(deleteClient(database, owner, clientId)).rejects.toThrow(new ClientInUse({ projects: true, invoices: true }));
    expect(new ClientInUse({ projects: false, invoices: true }).message).toBe("This client has invoices or drafts, so it cannot be deleted.");
  });

  it("does not find a client of another workspace, one that is gone or one that never was", async () => {
    const stranger = await signUp();
    await expect(deleteClient(database, stranger, clientId)).rejects.toThrow(new ClientNotFound());
    await deleteClient(database, owner, clientId);

    for (const id of [clientId, "not-a-uuid", randomUUID()]) await expect(deleteClient(database, owner, id)).rejects.toThrow(new ClientNotFound());
  });

  it("refuses a member", async () => {
    const member = await colleagueOf(database, identity, owner);

    await expect(deleteClient(database, member, clientId)).rejects.toThrow(Forbidden);
  });
});
