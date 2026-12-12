import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, apiWithoutPeppol, get, peppol, post, send, signUp, webhookSecret } from "./api";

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

function enterpriseNumber() {
  return `0${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
}

async function workspace({ verified = true } = {}) {
  const { cookie } = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
  const connected = (await (await post("/v1/workspace/peppol-connection", {}, cookie)).json()) as { verificationUrl: string };
  const companyId = connected.verificationUrl.split("/").at(-1)!;
  if (verified) {
    peppol.verify(companyId);
    expect(await (await get("/v1/workspace/peppol-connection", { cookie })).json()).toMatchObject({ status: "verified" });
  }
  return { cookie, companyId };
}

async function finalisedInvoiceFor(cookie: string, vatNumber: string | null) {
  const client = { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE", vatNumber };
  const { id: clientId } = (await (await post("/v1/clients", client, cookie)).json()) as { id: string };
  const project = (await (
    await post("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  await post("/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "2:00" }, cookie);
  const { id } = (await (
    await post("/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as { id: string };
  expect((await post(`/v1/invoices/${id}/finalise?today=2026-12-01`, {}, cookie)).status).toBe(200);
  return id;
}

async function invoiceOnPeppol(cookie: string) {
  const number = enterpriseNumber();
  peppol.addParticipant({ scheme: "0208", value: number });
  return finalisedInvoiceFor(cookie, `BE${number}`);
}

function sendOverPeppol(invoiceId: string, cookie: string) {
  return post(`/v1/invoices/${invoiceId}/peppol-sending`, {}, cookie);
}

function documentEvent(eventType: string, companyId: string, documentId: string) {
  const body = JSON.stringify({ eventType, companyId, documentId, teamId: "team_1" });
  const signature = `sha256=${createHmac("sha256", webhookSecret).update(body).digest("hex")}`;
  return api.request("/webhooks/recommand", {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": signature },
    body,
  });
}

interface Sending {
  status: string | null;
  canSend: boolean;
  history: { attemptId: string; occurredAt: string; status: string; documentId: string | null; reason: string | null }[];
}

describe("/v1/invoices/{id}/peppol-sending", () => {
  it("sends the stored XML, then shows it delivered once the provider says so", async () => {
    const { cookie } = await workspace();
    const invoiceId = await invoiceOnPeppol(cookie);

    const response = await sendOverPeppol(invoiceId, cookie);

    expect(response.status).toBe(200);
    const sending = (await response.json()) as Sending;
    expect(sending).toEqual({
      status: "sending",
      canSend: false,
      history: [
        {
          attemptId: expect.any(String),
          occurredAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
          status: "sending",
          recipient: { scheme: "0208", value: expect.any(String) },
          documentId: expect.any(String),
          reason: null,
        },
      ],
    });
    const documentId = sending.history[0]!.documentId!;
    const xml = new Uint8Array(await (await get(`/v1/invoices/${invoiceId}/xml`, { cookie })).arrayBuffer());
    const sent = peppol.sentDocuments().find((document) => document.documentId === documentId)!;
    expect(Buffer.from(sent.xml).equals(Buffer.from(xml))).toBe(true);
    peppol.settleDocument(documentId, { status: "delivered" });
    const shown = (await (await get(`/v1/invoices/${invoiceId}/peppol-sending`, { cookie })).json()) as Sending;
    expect(shown).toMatchObject({ status: "delivered", canSend: false });
    const again = await sendOverPeppol(invoiceId, cookie);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({
      error:
        "This invoice is on its way or delivered over Peppol. It can be sent again only after a failed attempt or when the client was not on Peppol.",
    });
  });

  it("records a client that is not on Peppol and says to send the PDF", async () => {
    const { cookie } = await workspace();
    const invoiceId = await finalisedInvoiceFor(cookie, `BE${enterpriseNumber()}`);

    const sending = (await (await sendOverPeppol(invoiceId, cookie)).json()) as Sending;

    expect(sending).toMatchObject({
      status: "not_on_peppol",
      canSend: true,
      history: [{ reason: "The client cannot receive invoices over Peppol. Send the PDF to the client yourself." }],
    });
  });

  it("refuses with a reason when the workspace is not verified or the client has no identifier", async () => {
    const unverified = await workspace({ verified: false });
    const verified = await workspace();

    const notVerified = await sendOverPeppol(await invoiceOnPeppol(unverified.cookie), unverified.cookie);
    const noIdentifier = await sendOverPeppol(await finalisedInvoiceFor(verified.cookie, null), verified.cookie);

    expect(notVerified.status).toBe(409);
    expect(await notVerified.json()).toEqual({
      error: "Connect the workspace to Peppol and complete the provider's identity check before sending over Peppol.",
    });
    expect(noIdentifier.status).toBe(409);
    expect(await noIdentifier.json()).toEqual({
      error: "The client has no Peppol identifier. Add its VAT or enterprise number, or fix its Peppol identifier, then send.",
    });
  });

  it("sends a credit note's stored XML", async () => {
    const { cookie } = await workspace();
    const invoiceId = await invoiceOnPeppol(cookie);
    const credited = await post(`/v1/invoices/${invoiceId}/credit?today=2026-12-10`, {}, cookie);
    const { id: creditNoteId } = (await credited.json()) as { id: string };

    const sending = (await (await sendOverPeppol(creditNoteId, cookie)).json()) as Sending;

    expect(sending.status).toBe("sending");
    const xml = new Uint8Array(await (await get(`/v1/invoices/${creditNoteId}/xml`, { cookie })).arrayBuffer());
    const sent = peppol.sentDocuments().find((document) => document.documentId === sending.history[0]!.documentId)!;
    expect(Buffer.from(sent.xml).equals(Buffer.from(xml))).toBe(true);
  });

  it("refuses a credited invoice with a reason, keeps its send log, and still sends the credit note", async () => {
    const { cookie } = await workspace();
    const invoiceId = await invoiceOnPeppol(cookie);
    await sendOverPeppol(invoiceId, cookie);
    const { id: creditNoteId } = (await (await post(`/v1/invoices/${invoiceId}/credit?today=2026-12-10`, {}, cookie)).json()) as { id: string };
    const sentBefore = peppol.sentDocuments().length;

    const refused = await sendOverPeppol(invoiceId, cookie);
    const log = (await (await get(`/v1/invoices/${invoiceId}/peppol-sending`, { cookie })).json()) as Sending;
    const creditNoteSent = await sendOverPeppol(creditNoteId, cookie);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "This invoice is credited, so it is not sent over Peppol. Send its credit note instead." });
    expect(log.history).toHaveLength(1);
    expect(creditNoteSent.status).toBe(200);
    expect(peppol.sentDocuments()).toHaveLength(sentBefore + 1);
  });

  it("refuses a draft, which has no stored XML", async () => {
    const { cookie } = await workspace();
    const client = { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE", vatNumber: null };
    const { id: clientId } = (await (await post("/v1/clients", client, cookie)).json()) as { id: string };
    const project = (await (
      await post("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
    ).json()) as { id: string };
    await post("/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "2:00" }, cookie);
    const { id: draftId } = (await (
      await post("/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
    ).json()) as { id: string };

    const response = await sendOverPeppol(draftId, cookie);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "This invoice has no e-invoice XML. Only invoices and credit notes finalised since e-invoices were introduced have one.",
    });
  });

  it("picks up the outcome the provider reports by webhook", async () => {
    const { cookie, companyId } = await workspace();
    const invoiceId = await invoiceOnPeppol(cookie);
    const documentId = ((await (await sendOverPeppol(invoiceId, cookie)).json()) as Sending).history[0]!.documentId!;
    peppol.settleDocument(documentId, { status: "failed", reason: "The receiver refused the document." });

    const response = await documentEvent("document.delivery_status_changed", companyId, documentId);

    expect(response.status).toBe(200);
    const shown = (await (await apiWithoutPeppol.request(`/v1/invoices/${invoiceId}/peppol-sending`, { headers: { cookie } })).json()) as Sending;
    expect(shown).toMatchObject({ status: "failed", canSend: true });
    expect(shown.history.at(-1)!.reason).toBe("The receiver refused the document.");
  });

  it("shows the Peppol status in the invoice list", async () => {
    const { cookie } = await workspace();
    const invoiceId = await invoiceOnPeppol(cookie);
    await sendOverPeppol(invoiceId, cookie);

    const { invoices } = (await (await get("/v1/invoices", { cookie })).json()) as { invoices: { id: string; peppolStatus: string | null }[] };

    expect(invoices.find((invoice) => invoice.id === invoiceId)!.peppolStatus).toBe("sending");
  });

  it("does not send or show another workspace's invoice, and does not send without a provider", async () => {
    const { cookie } = await workspace();
    const invoiceId = await invoiceOnPeppol(cookie);
    const stranger = await workspace();

    expect((await sendOverPeppol(invoiceId, stranger.cookie)).status).toBe(404);
    expect((await get(`/v1/invoices/${invoiceId}/peppol-sending`, { cookie: stranger.cookie })).status).toBe(404);
    const withoutProvider = await apiWithoutPeppol.request(`/v1/invoices/${invoiceId}/peppol-sending`, { method: "POST", headers: { cookie } });
    expect(withoutProvider.status).toBe(404);
  });
});
