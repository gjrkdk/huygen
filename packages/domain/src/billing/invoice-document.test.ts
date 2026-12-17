import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { changeClient } from "../tracking/change-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeDraftInvoice } from "./change-draft-invoice";
import { createDraftInvoice } from "./create-draft-invoice";
import { getInvoicePdf } from "./get-invoice-pdf";
import type { Actor } from "../identity/identity";
import type { InvoiceDocument } from "./invoice-document";
import { InvoiceNotFound } from "./invoice-errors";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

async function workspaceWithDraft() {
  const actor = await signUp();
  await updateWorkspaceSettings(database, actor, {
    companyName: "Studio Huygens",
    street: "Prinsengracht 2",
    postalCode: "1016 GA",
    city: "Amsterdam",
    country: "NL",
    vatNumber: "NL123456789B01",
    defaultVatRate: "21",
    taxName: "BTW",
    legalName: "Studio Huygens B.V.",
    companyRegistrationNumber: "12345678",
    iban: "NL91ABNA0417164300",
    bic: "ABNANL2A",
    paymentTermDays: 30,
  });
  const client = await addClient(database, actor, {
    name: "Acme",
    street: "Rue Neuve 1",
    postalCode: "1000",
    city: "Brussels",
    country: "BE",
    vatNumber: "BE0123456789",
    paymentTermDays: 14,
  });
  const project = await addProject(database, actor, {
    clientId: client.id,
    name: "Website",
    hourlyRate: { amount: 9550, currency: "EUR" },
  });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "1:30", note: "Kick-off" });
  const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");
  return { actor, draft, client };
}

async function documentRenderedFor(actor: Actor, invoiceId: string, today: string) {
  let rendered: InvoiceDocument | undefined;
  await getInvoicePdf(
    database,
    actor,
    invoiceId,
    async (document) => {
      rendered = document;
      return new Uint8Array();
    },
    today,
  );
  return rendered!;
}

describe("the document a draft's PDF is rendered from", () => {
  it("gives the invoice with the seller's details from the workspace settings and the client's details", async () => {
    const { actor, draft } = await workspaceWithDraft();

    const document = await documentRenderedFor(actor, draft.id, "2026-12-10");
    const draftInTheDocument = { ...draft, laterInvoice: undefined, eInvoice: undefined, eInvoiceFormat: undefined, sellerContactMissing: undefined, sends: undefined, progress: undefined, paidOn: undefined };

    expect(document).toEqual({
      invoice: { ...draftInTheDocument, datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2026-12-24" } },
      seller: {
        companyName: "Studio Huygens",
        street: "Prinsengracht 2",
        postalCode: "1016 GA",
        city: "Amsterdam",
        country: "NL",
        vatNumber: "NL123456789B01",
        taxName: "BTW",
        legalName: "Studio Huygens B.V.",
        companyRegistrationNumber: "12345678",
        iban: "NL91ABNA0417164300",
        bic: "ABNANL2A",
        paymentTermDays: 30,
        peppolIdentifier: { scheme: "0106", value: "12345678" },
        contactName: null,
        contactPhone: null,
        contactEmail: null,
      },
      client: {
        name: "Acme",
        street: "Rue Neuve 1",
        postalCode: "1000",
        city: "Brussels",
        country: "BE",
        vatNumber: "BE0123456789",
        paymentTermDays: 14,
        peppolIdentifier: { scheme: "0208", value: "0123456789" },
        buyerReference: null,
      },
    });
  });

  it("gives the word for the tax in the invoice language for a workspace in the EU, for its totals", async () => {
    const { actor, draft, client } = await workspaceWithDraft();

    expect((await documentRenderedFor(actor, draft.id, "2026-12-10")).invoice.taxName).toBe("VAT");
    await changeClient(database, actor, client.id, { ...client, language: "nl" });
    expect((await documentRenderedFor(actor, draft.id, "2026-12-10")).invoice.taxName).toBe("btw");
  });

  it("gives the workspace's own tax name for a workspace outside the EU, in every language", async () => {
    const { actor, draft, client } = await workspaceWithDraft();
    await updateWorkspaceSettings(database, actor, {
      companyName: "Studio Huygens",
      street: "Bahnhofstrasse 1",
      postalCode: "8001",
      city: "Zürich",
      country: "CH",
      defaultVatRate: "8.1",
      taxName: "MWST",
      paymentTermDays: 30,
    });
    await changeClient(database, actor, client.id, { ...client, language: "de" });

    expect((await documentRenderedFor(actor, draft.id, "2026-12-10")).invoice.taxName).toBe("MWST");
  });

  it("gives the legal mention in the invoice language", async () => {
    const { actor, draft, client } = await workspaceWithDraft();
    await changeClient(database, actor, client.id, { ...client, language: "de" });

    expect((await documentRenderedFor(actor, draft.id, "2026-12-10")).invoice.taxMention).toBe(
      "Steuerschuldnerschaft des Leistungsempfängers",
    );
  });

  it("gives the dates chosen on the draft", async () => {
    const { actor, draft } = await workspaceWithDraft();
    await changeDraftInvoice(database, actor, draft.id, { invoiceDate: "2026-12-01", dueDate: "2027-01-15" }, "2026-12-10");

    expect((await documentRenderedFor(actor, draft.id, "2026-12-10")).invoice.datesThatApply).toEqual({
      invoiceDate: "2026-12-01",
      dueDate: "2027-01-15",
    });
  });

  it("takes the workspace's payment term when the client has none of its own", async () => {
    const { actor, draft, client } = await workspaceWithDraft();
    await changeClient(database, actor, client.id, { ...client, paymentTermDays: null });

    expect((await documentRenderedFor(actor, draft.id, "2026-12-10")).invoice.paymentTermDays).toBe(30);
  });

  it("does not give the invoice of another workspace", async () => {
    const { draft } = await workspaceWithDraft();
    const stranger = await signUp();

    await expect(documentRenderedFor(stranger, draft.id, "2026-12-10")).rejects.toThrow(InvoiceNotFound);
    await expect(documentRenderedFor(stranger, "not-a-uuid", "2026-12-10")).rejects.toThrow(InvoiceNotFound);
  });
});
