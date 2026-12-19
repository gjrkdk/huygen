import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, inWorkspace, peppolSends, sql } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity } from "../identity/identity";
import { connectToPeppol, getPeppolConnection } from "../identity/peppol-connection";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import type { ClientDetails } from "../tracking/client";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { fakePeppolTransport, type FakePeppolTransport } from "./fake-peppol-transport";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoiceXml } from "./get-invoice-xml";
import type { RenderInvoicePdf } from "./invoice-document";
import { ClientPeppolIdentifierMissing, CreditedInvoiceNotForPeppol, EInvoiceNotForPeppol, InvoiceAlreadySentOverPeppol, InvoiceNotFound, InvoiceXmlNotFound, PeppolNotVerified } from "./invoice-errors";
import { getPeppolSending, refreshPeppolDelivery } from "./get-peppol-sending";
import { listInvoices } from "./list-invoices";
import { previewPeppolSend, sendConfirmedViaPeppol, sendViaPeppol } from "./send-via-peppol";
import { FreePlanLimitReached } from "../identity/free-plan-limits";
import { dayInMilliseconds } from "../calendar-date";
import { listAuditRecords } from "../audit/list-audit-records";
import { PeppolUnavailable, peppolProviderActorId } from "../identity/peppol-connection";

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

const berlin = { ...ghent, companyName: "Berlin Studio GmbH", street: "Unter den Linden 1", postalCode: "10117", city: "Berlin", country: "DE", vatNumber: "DE123456789", defaultVatRate: "19", taxName: "USt" };

async function workspace(peppol: FakePeppolTransport, { verified = true, settings = ghent } = {}) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, settings);
  await connectToPeppol(database, actor, peppol);
  const companyId = peppol.registeredSenders().at(-1)!.companyId;
  if (verified) peppol.verify(companyId);
  await getPeppolConnection(database, actor, peppol);
  return { actor, companyId };
}

async function draftFor(actor: Awaited<ReturnType<typeof workspace>>["actor"], client: ClientDetails) {
  const { id: clientId } = await addClient(database, actor, client);
  const project = await addProject(database, actor, { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  return { clientId, draftId: draft.id };
}

async function finalisedInvoice(peppol: FakePeppolTransport, { client = antwerp, verified = true, settings = ghent } = {}) {
  const { actor, companyId } = await workspace(peppol, { verified, settings });
  const { clientId, draftId } = await draftFor(actor, client);
  const invoice = await finaliseInvoice(database, actor, draftId, renderedAs, "2026-12-01");
  return { actor, companyId, clientId, invoiceId: invoice.id };
}

describe("sendViaPeppol", () => {
  it("hands the stored XML to the transport unchanged, addressed to the client, and records the attempt as sending", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, companyId, invoiceId } = await finalisedInvoice(peppol);

    const sending = await sendViaPeppol(database, actor, invoiceId, peppol);

    const { content } = await getInvoiceXml(database, actor, invoiceId);
    const [sent] = peppol.sentDocuments();
    expect(peppol.sentDocuments()).toHaveLength(1);
    expect(sent!.companyId).toBe(companyId);
    expect(sent!.recipient).toEqual(antwerpOnPeppol);
    expect(Buffer.from(sent!.xml).equals(Buffer.from(content))).toBe(true);
    expect(sending).toEqual({
      status: "sending",
      canSend: false,
      history: [
        {
          attemptId: expect.any(String),
          occurredAt: expect.any(Date),
          status: "sending",
          recipient: antwerpOnPeppol,
          documentId: sent!.documentId,
          reason: null,
        },
      ],
    });
  });

  it("sends a credit note's stored XML to the client of the invoice it credits", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, invoiceId } = await finalisedInvoice(peppol);
    const creditNote = await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-10");

    const sending = await sendViaPeppol(database, actor, creditNote.id, peppol);

    const { content } = await getInvoiceXml(database, actor, creditNote.id);
    const [sent] = peppol.sentDocuments();
    expect(sent!.recipient).toEqual(antwerpOnPeppol);
    expect(Buffer.from(sent!.xml).equals(Buffer.from(content))).toBe(true);
    expect(new TextDecoder().decode(sent!.xml)).toContain("<CreditNote");
    expect(sending).toMatchObject({ status: "sending", history: [{ documentId: sent!.documentId }] });
    expect((await getPeppolSending(database, actor, creditNote.id, null)).history).toHaveLength(1);
    expect((await getPeppolSending(database, actor, invoiceId, null)).history).toEqual([]);
  });

  it("refuses to send an invoice that has been credited, sends nothing, and keeps its earlier send attempts", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, invoiceId } = await finalisedInvoice(peppol);
    await sendViaPeppol(database, actor, invoiceId, peppol);
    const sentBefore = peppol.sentDocuments().length;
    await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-10");

    await expect(sendViaPeppol(database, actor, invoiceId, peppol)).rejects.toBeInstanceOf(CreditedInvoiceNotForPeppol);

    expect(peppol.sentDocuments()).toHaveLength(sentBefore);
    expect((await getPeppolSending(database, actor, invoiceId, null)).history).toHaveLength(1);
  });

  it("refuses to send when the workspace is not verified, and sends nothing", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, invoiceId } = await finalisedInvoice(peppol, { verified: false });

    await expect(sendViaPeppol(database, actor, invoiceId, peppol)).rejects.toThrow(PeppolNotVerified);
    expect(peppol.sentDocuments()).toEqual([]);
  });

  it("refuses to send when the client has no Peppol identifier", async () => {
    const peppol = fakePeppolTransport();
    const { actor, invoiceId } = await finalisedInvoice(peppol, { client: { ...antwerp, vatNumber: null } });

    await expect(sendViaPeppol(database, actor, invoiceId, peppol)).rejects.toThrow(ClientPeppolIdentifierMissing);
    expect(peppol.sentDocuments()).toEqual([]);
  });

  it("refuses to send an invoice without stored XML, such as a draft", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor } = await workspace(peppol);
    const { draftId } = await draftFor(actor, antwerp);

    await expect(sendViaPeppol(database, actor, draftId, peppol)).rejects.toThrow(InvoiceXmlNotFound);
    expect(peppol.sentDocuments()).toEqual([]);
  });

  it("refuses to send an XRechnung, which a German workspace e-mails itself", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, invoiceId } = await finalisedInvoice(peppol, { settings: berlin });

    await expect(sendViaPeppol(database, actor, invoiceId, peppol)).rejects.toThrow(EInvoiceNotForPeppol);
    expect(peppol.sentDocuments()).toEqual([]);
  });

  it("sends nothing to a client that is not on Peppol, and records that with the time and a message to send the PDF", async () => {
    const peppol = fakePeppolTransport();
    const { actor, invoiceId } = await finalisedInvoice(peppol);

    const sending = await sendViaPeppol(database, actor, invoiceId, peppol);

    expect(peppol.sentDocuments()).toEqual([]);
    expect(sending).toEqual({
      status: "not_on_peppol",
      canSend: true,
      history: [
        {
          attemptId: expect.any(String),
          occurredAt: expect.any(Date),
          status: "not_on_peppol",
          recipient: antwerpOnPeppol,
          documentId: null,
          reason: "The client cannot receive invoices over Peppol. Send the PDF to the client yourself.",
        },
      ],
    });
  });

  it("records nothing when the lookup cannot be done", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, invoiceId } = await finalisedInvoice(peppol);
    peppol.failWith(new Error("timeout"));

    await expect(sendViaPeppol(database, actor, invoiceId, peppol)).rejects.toThrow(PeppolUnavailable);
    peppol.failWith(null);
    expect(await listAuditRecords(database, actor, invoiceId)).not.toContainEqual(
      expect.objectContaining({ action: "invoice.peppol_send_attempted" }),
    );
  });

  it("records a failed attempt with the reason when the provider does not take the invoice, and allows a retry", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, invoiceId } = await finalisedInvoice(peppol);
    peppol.refuseSendsWith(new Error("document is not valid"));

    const failed = await sendViaPeppol(database, actor, invoiceId, peppol);

    expect(failed).toMatchObject({
      status: "failed",
      canSend: true,
      history: [{ status: "failed", documentId: null, reason: "The Peppol provider did not take the invoice: document is not valid" }],
    });
    peppol.refuseSendsWith(null);
    const retried = await sendViaPeppol(database, actor, invoiceId, peppol);
    expect(retried.status).toBe("sending");
    expect(retried.history.map((event) => event.status)).toEqual(["failed", "sending"]);
    expect(new Set(retried.history.map((event) => event.attemptId)).size).toBe(2);
  });

  it("writes an audit record for each attempt", async () => {
    const peppol = fakePeppolTransport();
    const { actor, invoiceId } = await finalisedInvoice(peppol);
    await sendViaPeppol(database, actor, invoiceId, peppol);
    peppol.addParticipant(antwerpOnPeppol);

    const sending = await sendViaPeppol(database, actor, invoiceId, peppol);

    const attempts = (await listAuditRecords(database, actor, invoiceId)).filter(
      (record) => record.action === "invoice.peppol_send_attempted",
    );
    expect(attempts).toEqual([
      expect.objectContaining({
        actorUserId: actor.userId,
        before: { status: null },
        after: expect.objectContaining({ status: "not_on_peppol", recipient: antwerpOnPeppol }),
      }),
      expect.objectContaining({
        actorUserId: actor.userId,
        before: { status: "not_on_peppol" },
        after: expect.objectContaining({ status: "sending", documentId: sending.history[1]!.documentId }),
      }),
    ]);
  });

  it("does not send another workspace's invoice", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { invoiceId } = await finalisedInvoice(peppol);
    const { actor: stranger } = await workspace(peppol);

    await expect(sendViaPeppol(database, stranger, invoiceId, peppol)).rejects.toThrow(InvoiceNotFound);
    expect(peppol.sentDocuments()).toEqual([]);
  });
});

describe("getPeppolSending", () => {
  async function sentInvoice() {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const sent = await finalisedInvoice(peppol);
    const { history } = await sendViaPeppol(database, sent.actor, sent.invoiceId, peppol);
    return { ...sent, peppol, documentId: history[0]!.documentId! };
  }

  it("shows an invoice that was never sent", async () => {
    const peppol = fakePeppolTransport();
    const { actor, invoiceId } = await finalisedInvoice(peppol);

    expect(await getPeppolSending(database, actor, invoiceId, peppol)).toEqual({ status: null, canSend: true, history: [] });
  });

  it("refuses a second send while the first is on its way", async () => {
    const { actor, invoiceId, peppol } = await sentInvoice();

    await expect(sendViaPeppol(database, actor, invoiceId, peppol)).rejects.toThrow(InvoiceAlreadySentOverPeppol);
    expect(peppol.sentDocuments()).toHaveLength(1);
  });

  it("moves to delivered when the provider reports it, after which the invoice cannot be sent again", async () => {
    const { actor, invoiceId, peppol, documentId } = await sentInvoice();
    peppol.settleDocument(documentId, { status: "delivered" });

    const delivered = await getPeppolSending(database, actor, invoiceId, peppol);

    expect(delivered).toMatchObject({ status: "delivered", canSend: false });
    expect(delivered.history.map(({ status, documentId }) => ({ status, documentId }))).toEqual([
      { status: "sending", documentId },
      { status: "delivered", documentId },
    ]);
    expect(delivered.history[0]!.attemptId).toBe(delivered.history[1]!.attemptId);
    await expect(sendViaPeppol(database, actor, invoiceId, peppol)).rejects.toThrow(InvoiceAlreadySentOverPeppol);
  });

  it("moves to failed with the provider's reason, after which the invoice can be sent again", async () => {
    const { actor, invoiceId, peppol, documentId } = await sentInvoice();
    peppol.settleDocument(documentId, { status: "failed", reason: "The receiver's access point refused the document." });

    const failed = await getPeppolSending(database, actor, invoiceId, peppol);

    expect(failed).toMatchObject({ status: "failed", canSend: true });
    expect(failed.history.at(-1)).toMatchObject({ documentId, reason: "The receiver's access point refused the document." });
    expect((await sendViaPeppol(database, actor, invoiceId, peppol)).status).toBe("sending");
  });

  it("adds nothing while the document is still on its way, and writes an audit record for an outcome", async () => {
    const { actor, invoiceId, peppol, documentId } = await sentInvoice();

    expect((await getPeppolSending(database, actor, invoiceId, peppol)).history).toHaveLength(1);
    peppol.settleDocument(documentId, { status: "delivered" });
    await getPeppolSending(database, actor, invoiceId, peppol);
    await getPeppolSending(database, actor, invoiceId, peppol);

    const outcomes = (await listAuditRecords(database, actor, invoiceId)).filter(
      (record) => record.action === "invoice.peppol_delivery_changed",
    );
    expect(outcomes).toEqual([
      expect.objectContaining({
        actorUserId: actor.userId,
        before: { status: "sending" },
        after: expect.objectContaining({ status: "delivered", documentId }),
      }),
    ]);
  });

  it("shows the stored status when the provider cannot be reached or Peppol is not set up", async () => {
    const { actor, invoiceId, peppol, documentId } = await sentInvoice();
    peppol.settleDocument(documentId, { status: "delivered" });
    peppol.failWith(new Error("timeout"));

    expect((await getPeppolSending(database, actor, invoiceId, peppol)).status).toBe("sending");
    expect((await getPeppolSending(database, actor, invoiceId, null)).status).toBe("sending");
  });

  it("does not show another workspace's invoice", async () => {
    const { invoiceId, peppol } = await sentInvoice();
    const { actor: stranger } = await workspace(peppol);

    await expect(getPeppolSending(database, stranger, invoiceId, peppol)).rejects.toThrow(InvoiceNotFound);
  });
});

describe("refreshPeppolDelivery", () => {
  it("records the outcome the provider reports for a document of the company, as the provider", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, companyId, invoiceId } = await finalisedInvoice(peppol);
    const documentId = (await sendViaPeppol(database, actor, invoiceId, peppol)).history[0]!.documentId!;
    peppol.settleDocument(documentId, { status: "delivered" });

    expect(await refreshPeppolDelivery(database, companyId, documentId, peppol)).toEqual({ known: true });

    expect((await getPeppolSending(database, actor, invoiceId, null)).status).toBe("delivered");
    expect(await listAuditRecords(database, actor, invoiceId)).toContainEqual(
      expect.objectContaining({ action: "invoice.peppol_delivery_changed", actorUserId: peppolProviderActorId }),
    );
  });

  it("ignores a document of another company", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const ours = await finalisedInvoice(peppol);
    const theirs = await workspace(peppol);
    const documentId = (await sendViaPeppol(database, ours.actor, ours.invoiceId, peppol)).history[0]!.documentId!;
    peppol.settleDocument(documentId, { status: "delivered" });

    expect(await refreshPeppolDelivery(database, theirs.companyId, documentId, peppol)).toEqual({ known: false });
    expect(await refreshPeppolDelivery(database, "unknown-company", documentId, peppol)).toEqual({ known: false });
    expect((await getPeppolSending(database, ours.actor, ours.invoiceId, null)).status).toBe("sending");
  });
});

describe("the Peppol send log is append-only", () => {
  async function loggedSend() {
    const peppol = fakePeppolTransport();
    const { actor, invoiceId } = await finalisedInvoice(peppol);
    await sendViaPeppol(database, actor, invoiceId, peppol);
    return actor;
  }

  it("refuses to change a row", async () => {
    const actor = await loggedSend();

    const changing = inWorkspace(database, actor.workspaceId, (transaction) => transaction.update(peppolSends).set({ status: "delivered" }));

    await expect(changing).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
  });

  it("refuses to empty the log", async () => {
    const actor = await loggedSend();

    const truncating = inWorkspace(database, actor.workspaceId, (transaction) => transaction.execute(sql`truncate peppol_sends`));

    await expect(truncating).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
  });

  it("refuses to delete a row", async () => {
    const actor = await loggedSend();

    const deleting = inWorkspace(database, actor.workspaceId, (transaction) => transaction.delete(peppolSends));

    await expect(deleting).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
  });
});

describe("the invoice list", () => {
  it("shows the last Peppol status of each invoice", async () => {
    const peppol = fakePeppolTransport();
    const { actor, invoiceId } = await finalisedInvoice(peppol);
    const { draftId } = await draftFor(actor, antwerp);
    await sendViaPeppol(database, actor, invoiceId, peppol);

    const statuses = Object.fromEntries((await listInvoices(database, actor)).map(({ id, peppolStatus }) => [id, peppolStatus]));

    expect(statuses).toEqual({ [invoiceId]: "not_on_peppol", [draftId]: null });
  });
});

describe("Peppol sending on the free plan", () => {
  const onTheFreePlan = { billing: true, now: new Date(Date.now() + 31 * dayInMilliseconds) };
  const refusal = "The free plan does not send invoices over Peppol. Sending over Peppol needs the paid plan: upgrade on the plan page in the settings.";

  it("is refused, and nothing is sent", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, invoiceId } = await finalisedInvoice(peppol);

    await expect(sendViaPeppol(database, actor, invoiceId, peppol, onTheFreePlan)).rejects.toThrow(FreePlanLimitReached);
    await expect(sendViaPeppol(database, actor, invoiceId, peppol, onTheFreePlan)).rejects.toThrow(refusal);
    await expect(previewPeppolSend(database, actor, invoiceId, peppol, onTheFreePlan)).rejects.toMatchObject({ limit: "peppol", message: refusal });

    expect(peppol.sentDocuments()).toEqual([]);
    expect((await getPeppolSending(database, actor, invoiceId, null)).history).toEqual([]);
  });

  it("refuses a confirmed send once the workspace is on the free plan", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const { actor, invoiceId } = await finalisedInvoice(peppol);
    const { confirmation } = await previewPeppolSend(database, actor, invoiceId, peppol, { billing: true });

    await expect(sendConfirmedViaPeppol(database, actor, invoiceId, confirmation.code, peppol, onTheFreePlan)).rejects.toMatchObject({ limit: "peppol" });

    expect(peppol.sentDocuments()).toEqual([]);
  });

  it("works on the paid plan and without billing", async () => {
    const peppol = fakePeppolTransport({ participants: [antwerpOnPeppol] });
    const paid = await finalisedInvoice(peppol);
    const unbilled = await finalisedInvoice(peppol);

    await expect(sendViaPeppol(database, paid.actor, paid.invoiceId, peppol, { billing: true })).resolves.toMatchObject({ status: "sending" });
    await expect(sendViaPeppol(database, unbilled.actor, unbilled.invoiceId, peppol, { billing: false, now: onTheFreePlan.now })).resolves.toMatchObject({ status: "sending" });
  });
});
