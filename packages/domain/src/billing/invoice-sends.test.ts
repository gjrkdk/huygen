import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity } from "../identity/identity";
import { connectToPeppol, getPeppolConnection } from "../identity/peppol-connection";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { fakePeppolTransport } from "./fake-peppol-transport";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import { getPeppolSending } from "./get-peppol-sending";
import type { RenderInvoicePdf } from "./invoice-document";
import { InvoiceNotFound, InvoiceNotSendable } from "./invoice-errors";
import { listInvoices } from "./list-invoices";
import { markInvoiceAsSent } from "./mark-invoice-as-sent";
import { sendViaPeppol } from "./send-via-peppol";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const renderedAs: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

const ghent = {
  companyName: "Gent Studio BV",
  street: "Veldstraat 1",
  postalCode: "9000",
  city: "Gent",
  country: "BE",
  vatNumber: "BE0123456749",
  defaultVatRate: "21",
  taxName: "BTW",
  paymentTermDays: 30,
};

const antwerp = {
  name: "Antwerpen NV",
  street: "Meir 1",
  postalCode: "2000",
  city: "Antwerpen",
  country: "BE",
  vatNumber: "BE0987654321",
};

async function draftInvoice() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, ghent);
  const { id: clientId } = await addClient(database, actor, antwerp);
  const project = await addProject(database, actor, { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  return { actor, draftId: draft.id };
}

async function finalisedInvoice() {
  const { actor, draftId } = await draftInvoice();
  const invoice = await finaliseInvoice(database, actor, draftId, renderedAs, "2026-12-01");
  return { actor, invoiceId: invoice.id };
}

describe("markInvoiceAsSent", () => {
  it("makes a finalised invoice sent, with a manual send", async () => {
    const { actor, invoiceId } = await finalisedInvoice();
    expect((await getInvoice(database, actor, invoiceId, "2026-12-02")).progress).toBe("finalised");

    const sent = await markInvoiceAsSent(database, actor, invoiceId, "2026-12-02");

    expect(sent.progress).toBe("sent");
    expect(sent.sends).toEqual([{ id: expect.any(String), method: "manual", occurredAt: expect.any(Date), recipients: [] }]);
    expect(await getInvoice(database, actor, invoiceId, "2026-12-02")).toMatchObject({ progress: "sent", sends: sent.sends });
  });

  it("makes a credit note sent", async () => {
    const { actor, invoiceId } = await finalisedInvoice();
    const creditNote = await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-03");

    const sent = await markInvoiceAsSent(database, actor, creditNote.id, "2026-12-03");

    expect(sent).toMatchObject({ status: "credit_note", progress: "sent" });
  });

  it("refuses a draft and records nothing", async () => {
    const { actor, draftId } = await draftInvoice();

    await expect(markInvoiceAsSent(database, actor, draftId, "2026-12-02")).rejects.toThrow(InvoiceNotSendable);
    expect((await getInvoice(database, actor, draftId, "2026-12-02")).sends).toEqual([]);
  });

  it("refuses an invoice of another workspace", async () => {
    const { invoiceId } = await finalisedInvoice();
    const { actor: other } = await finalisedInvoice();

    await expect(markInvoiceAsSent(database, other, invoiceId, "2026-12-02")).rejects.toThrow(InvoiceNotFound);
  });

  it("adds another send each time it is marked, oldest first", async () => {
    const { actor, invoiceId } = await finalisedInvoice();

    await markInvoiceAsSent(database, actor, invoiceId, "2026-12-02");
    const again = await markInvoiceAsSent(database, actor, invoiceId, "2026-12-03");

    expect(again.sends).toHaveLength(2);
    expect(new Set(again.sends.map(({ id }) => id)).size).toBe(2);
    expect(again.sends[0]!.occurredAt.getTime()).toBeLessThanOrEqual(again.sends[1]!.occurredAt.getTime());
  });

  it("writes an audit record in the same transaction", async () => {
    const { actor, invoiceId } = await finalisedInvoice();

    const { sends } = await markInvoiceAsSent(database, actor, invoiceId, "2026-12-02");

    const records = (await listAuditRecords(database, actor, invoiceId)).filter(({ action }) => action === "invoice.marked_as_sent");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ before: { sends: 0 }, after: { sendId: sends[0]!.id, method: "manual" } });
  });
});

describe("the send status", () => {
  async function peppolInvoice() {
    const peppol = fakePeppolTransport({ participants: [{ scheme: "0208", value: "0987654321" }] });
    const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    await updateWorkspaceSettings(database, actor, ghent);
    await connectToPeppol(database, actor, peppol);
    peppol.verify(peppol.registeredSenders().at(-1)!.companyId);
    await getPeppolConnection(database, actor, peppol);
    const { id: clientId } = await addClient(database, actor, antwerp);
    const project = await addProject(database, actor, { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } });
    await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "2:00" });
    const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
    const { id: invoiceId } = await finaliseInvoice(database, actor, draft.id, renderedAs, "2026-12-01");
    return { peppol, actor, invoiceId };
  }

  it("is draft for a draft and finalised for an invoice that was not sent", async () => {
    const { actor, draftId } = await draftInvoice();
    const { actor: other, invoiceId } = await finalisedInvoice();

    expect((await getInvoice(database, actor, draftId, "2026-12-02")).progress).toBe("draft");
    expect((await getInvoice(database, other, invoiceId, "2026-12-02")).progress).toBe("finalised");
  });

  it("counts a delivered Peppol send as a send and shows it", async () => {
    const { peppol, actor, invoiceId } = await peppolInvoice();
    await sendViaPeppol(database, actor, invoiceId, peppol);
    peppol.settleDocument(peppol.sentDocuments()[0]!.documentId, { status: "delivered" });
    const { history } = await getPeppolSending(database, actor, invoiceId, peppol);

    const invoice = await getInvoice(database, actor, invoiceId, "2026-12-02");

    expect(invoice.progress).toBe("sent");
    expect(invoice.sends).toEqual([{ id: expect.any(String), method: "peppol", occurredAt: history.at(-1)!.occurredAt, recipients: [] }]);
  });

  it("does not count a pending or a failed Peppol send", async () => {
    const { peppol, actor, invoiceId } = await peppolInvoice();
    await sendViaPeppol(database, actor, invoiceId, peppol);
    expect((await getInvoice(database, actor, invoiceId, "2026-12-02")).progress).toBe("finalised");

    peppol.settleDocument(peppol.sentDocuments()[0]!.documentId, { status: "failed", reason: "Rejected" });
    await getPeppolSending(database, actor, invoiceId, peppol);

    expect(await getInvoice(database, actor, invoiceId, "2026-12-02")).toMatchObject({ progress: "finalised", sends: [] });
  });

  it("lists the status and the sends of every invoice", async () => {
    const { actor, invoiceId } = await finalisedInvoice();
    await markInvoiceAsSent(database, actor, invoiceId, "2026-12-02");

    const [listed] = await listInvoices(database, actor);

    expect(listed).toMatchObject({ id: invoiceId, progress: "sent", sends: [{ method: "manual" }] });
  });
});
