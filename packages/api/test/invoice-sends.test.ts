import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { get, peppol, post, send, signUp } from "./api";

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

async function draftFor(cookie: string, vatNumber: string | null) {
  expect((await send("PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
  const client = { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE", vatNumber };
  const { id: clientId } = (await (await post("/v1/clients", client, cookie)).json()) as { id: string };
  const project = (await (
    await post("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  await post("/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "2:00" }, cookie);
  const { id } = (await (
    await post("/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as { id: string };
  return id;
}

async function finalisedInvoice(cookie: string, vatNumber: string | null = null) {
  const id = await draftFor(cookie, vatNumber);
  expect((await post(`/v1/invoices/${id}/finalise?today=2026-12-01`, {}, cookie)).status).toBe(200);
  return id;
}

const shown = async (cookie: string, id: string) =>
  (await (await get(`/v1/invoices/${id}?today=2026-12-02`, { cookie })).json()) as { sendStatus: string; sends: unknown[] };

describe("/v1/invoices/{id}/sends", () => {
  it("marks a finalised invoice as sent and shows the send on the invoice and in the list", async () => {
    const { cookie } = await signUp();
    const id = await finalisedInvoice(cookie);
    expect(await shown(cookie, id)).toMatchObject({ sendStatus: "finalised", sends: [] });

    const marked = await post(`/v1/invoices/${id}/sends?today=2026-12-02`, {}, cookie);

    expect(marked.status).toBe(201);
    const send = { id: expect.any(String), method: "manual", occurredAt: expect.any(String), recipients: [] };
    expect(await marked.json()).toMatchObject({ id, sendStatus: "sent", sends: [send] });
    expect(await shown(cookie, id)).toMatchObject({ sendStatus: "sent", sends: [send] });
    const { invoices } = (await (await get("/v1/invoices", { cookie })).json()) as { invoices: unknown[] };
    expect(invoices).toEqual([expect.objectContaining({ id, sendStatus: "sent", sends: [send] })]);
  });

  it("adds another send when marked again", async () => {
    const { cookie } = await signUp();
    const id = await finalisedInvoice(cookie);

    await post(`/v1/invoices/${id}/sends`, {}, cookie);
    await post(`/v1/invoices/${id}/sends`, {}, cookie);

    expect((await shown(cookie, id)).sends).toHaveLength(2);
  });

  it("marks a credit note as sent", async () => {
    const { cookie } = await signUp();
    const id = await finalisedInvoice(cookie);
    const creditNote = (await (await post(`/v1/invoices/${id}/credit?today=2026-12-03`, {}, cookie)).json()) as { id: string };

    const marked = await post(`/v1/invoices/${creditNote.id}/sends`, {}, cookie);

    expect(await marked.json()).toMatchObject({ status: "credit_note", sendStatus: "sent" });
  });

  it("refuses a draft", async () => {
    const { cookie } = await signUp();
    const id = await draftFor(cookie, null);

    const marked = await post(`/v1/invoices/${id}/sends`, {}, cookie);

    expect(marked.status).toBe(409);
    expect(await marked.json()).toMatchObject({ error: "A draft cannot be marked as sent. Finalise it first." });
    expect(await shown(cookie, id)).toMatchObject({ sendStatus: "draft", sends: [] });
  });

  it("does not know the invoice of another workspace, and needs a session", async () => {
    const { cookie } = await signUp();
    const id = await finalisedInvoice(cookie);
    const { cookie: other } = await signUp();

    expect((await post(`/v1/invoices/${id}/sends`, {}, other)).status).toBe(404);
    expect((await post(`/v1/invoices/${randomUUID()}/sends`, {}, other)).status).toBe(404);
    expect((await post(`/v1/invoices/${id}/sends`, {})).status).toBe(401);
  });
});

describe("the send status of an invoice sent over Peppol", () => {
  async function peppolInvoice() {
    const { cookie } = await signUp();
    expect((await send("PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
    const connected = (await (await post("/v1/workspace/peppol-connection", {}, cookie)).json()) as { verificationUrl: string };
    peppol.verify(connected.verificationUrl.split("/").at(-1)!);
    await get("/v1/workspace/peppol-connection", { cookie });
    const number = `0${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
    peppol.addParticipant({ scheme: "0208", value: number });
    const id = await finalisedInvoice(cookie, `BE${number}`);
    expect((await post(`/v1/invoices/${id}/peppol-sending`, {}, cookie)).status).toBe(200);
    return { cookie, id, documentId: peppol.sentDocuments().at(-1)!.documentId };
  }

  it("counts once delivered and shows the send", async () => {
    const { cookie, id, documentId } = await peppolInvoice();
    expect(await shown(cookie, id)).toMatchObject({ sendStatus: "finalised", sends: [] });

    peppol.settleDocument(documentId, { status: "delivered" });
    await get(`/v1/invoices/${id}/peppol-sending`, { cookie });

    expect(await shown(cookie, id)).toMatchObject({ sendStatus: "sent", sends: [{ method: "peppol", recipients: [] }] });
  });

  it("does not count a failed send", async () => {
    const { cookie, id, documentId } = await peppolInvoice();

    peppol.settleDocument(documentId, { status: "failed", reason: "Rejected" });
    await get(`/v1/invoices/${id}/peppol-sending`, { cookie });

    expect(await shown(cookie, id)).toMatchObject({ sendStatus: "finalised", sends: [] });
  });
});
