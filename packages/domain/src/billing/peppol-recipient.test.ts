import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { changeClient } from "../tracking/change-client";
import type { ClientDetails } from "../tracking/client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { createDraftInvoice } from "./create-draft-invoice";
import { fakePeppolTransport } from "./fake-peppol-transport";
import { finaliseInvoice } from "./finalise-invoice";
import type { RenderInvoicePdf } from "./invoice-document";
import { InvoiceNotFound } from "./invoice-errors";
import { lookUpPeppolRecipient } from "./peppol-recipient";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const renderedAs: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

const antwerp: ClientDetails = {
  name: "Antwerpen NV",
  street: "Meir 1",
  postalCode: "2000",
  city: "Antwerpen",
  country: "BE",
  vatNumber: "BE0987654321",
};

const antwerpOnPeppol = { scheme: "0208", value: "0987654321" };

async function finalisedInvoiceFor(client: ClientDetails) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { companyName: "Gent Studio BV", country: "BE", defaultVatRate: "21", taxName: "BTW", paymentTermDays: 30 });
  const { id: clientId } = await addClient(database, actor, client);
  const project = await addProject(database, actor, { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  const invoice = await finaliseInvoice(database, actor, draft.id, renderedAs, "2026-12-01");
  return { actor, clientId, invoiceId: invoice.id };
}

describe("lookUpPeppolRecipient", () => {
  it("says the client can receive when its Peppol identifier is on Peppol", async () => {
    const { actor, invoiceId } = await finalisedInvoiceFor(antwerp);
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });

    expect(await lookUpPeppolRecipient(database, actor, invoiceId, peppol)).toEqual({
      status: "can_receive",
      identifier: antwerpOnPeppol,
    });
  });

  it("says the client is not on Peppol when the lookup does not find it", async () => {
    const { actor, invoiceId } = await finalisedInvoiceFor(antwerp);

    expect(await lookUpPeppolRecipient(database, actor, invoiceId, fakePeppolTransport())).toEqual({
      status: "not_on_peppol",
      identifier: antwerpOnPeppol,
    });
  });

  it("asks for the client's identifier when it has none, without a lookup", async () => {
    const { actor, invoiceId } = await finalisedInvoiceFor({ ...antwerp, vatNumber: null });
    const peppol = fakePeppolTransport();
    peppol.failWith(new Error("no lookup expected"));

    expect(await lookUpPeppolRecipient(database, actor, invoiceId, peppol)).toEqual({ status: "no_identifier", identifier: null });
  });

  it("looks up the client's identifier as it is now", async () => {
    const { actor, clientId, invoiceId } = await finalisedInvoiceFor({ ...antwerp, vatNumber: null });
    const fixed = { scheme: "9925", value: "BE0987654321" };
    await changeClient(database, actor, clientId, { ...antwerp, vatNumber: null, fixedPeppolIdentifier: fixed });

    const result = await lookUpPeppolRecipient(database, actor, invoiceId, fakePeppolTransport({ participants: [fixed] }));

    expect(result).toEqual({ status: "can_receive", identifier: fixed });
  });

  it("says the lookup is unavailable when the provider cannot be reached", async () => {
    const { actor, invoiceId } = await finalisedInvoiceFor(antwerp);
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    peppol.failWith(new Error("timeout"));

    expect(await lookUpPeppolRecipient(database, actor, invoiceId, peppol)).toEqual({
      status: "unavailable",
      identifier: antwerpOnPeppol,
    });
  });

  it("does not look up the client of another workspace's invoice", async () => {
    const { invoiceId } = await finalisedInvoiceFor(antwerp);
    const { actor: stranger } = await finalisedInvoiceFor(antwerp);

    await expect(
      lookUpPeppolRecipient(database, stranger satisfies Actor, invoiceId, fakePeppolTransport({ participants: [antwerpOnPeppol] })),
    ).rejects.toThrow(InvoiceNotFound);
  });
});
