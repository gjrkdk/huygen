import { describe, expect, it } from "vitest";
import { apiWithoutPeppol, email, get, post, send, signUp } from "./api";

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
  invoiceEmailAddress: "billing@gentstudio.example",
};

const antwerp = {
  name: "Antwerpen NV",
  street: "Meir 1",
  postalCode: "2000",
  city: "Antwerpen",
  country: "BE",
  vatNumber: null,
  language: "fr",
  invoiceEmailAddresses: ["finance@antwerpen.example"],
};

async function invoiceFor(cookie: string, { finalised = true, attachEInvoice = false } = {}) {
  expect((await send("PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
  const { id: clientId } = (await (await post("/v1/clients", { ...antwerp, attachEInvoice }, cookie)).json()) as { id: string };
  const project = (await (
    await post("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  await post("/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "2:00" }, cookie);
  const { id } = (await (
    await post("/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as { id: string };
  if (!finalised) return { id, number: null };
  const invoice = (await (await post(`/v1/invoices/${id}/finalise?today=2026-12-01`, {}, cookie)).json()) as { number: string };
  return { id, number: invoice.number };
}

const sentTo = (address: string) => email.sentEmails().filter(({ to }) => to.includes(address));

describe("GET /v1/invoices/{id}/email", () => {
  it("shows the recipients, the sender, the subject, the text and the attachments before sending", async () => {
    const { cookie } = await signUp();
    const { id, number } = await invoiceFor(cookie, { attachEInvoice: true });

    const response = await get(`/v1/invoices/${id}/email`, { cookie });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      recipients: ["finance@antwerpen.example"],
      from: { name: "Gent Studio BV", address: "invoices@huygen.example" },
      replyTo: "billing@gentstudio.example",
      subject: `Facture ${number} de Gent Studio BV`,
      text: expect.stringContaining(`la facture ${number} d'un montant de 242,00 €, à régler au plus tard le 31 décembre 2026.`),
      attachments: [`invoice-${number}.pdf`, `invoice-${number}.xml`],
    });
  });

  it("refuses a draft", async () => {
    const { cookie } = await signUp();
    const { id } = await invoiceFor(cookie, { finalised: false });

    expect((await get(`/v1/invoices/${id}/email`, { cookie })).status).toBe(409);
  });

  it("answers 404 when email is not set up on the server", async () => {
    const { cookie } = await signUp();
    const { id } = await invoiceFor(cookie);

    const response = await apiWithoutPeppol.request(`/v1/invoices/${id}/email`, { headers: { cookie } });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Email is not set up on this server." });
  });
});

describe("POST /v1/invoices/{id}/email", () => {
  it("emails the invoice to the recipients with the extra line and adds an email send", async () => {
    const { cookie } = await signUp();
    const { id } = await invoiceFor(cookie);
    const recipient = `${crypto.randomUUID()}@antwerpen.example`;

    const response = await post(`/v1/invoices/${id}/email?today=2026-12-02`, { recipients: [recipient], extraLine: "Merci !" }, cookie);

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      id,
      sendStatus: "sent",
      sends: [{ id: expect.any(String), method: "email", occurredAt: expect.any(String), recipients: [recipient] }],
    });
    const [sent] = sentTo(recipient);
    expect(sent).toMatchObject({ replyTo: "billing@gentstudio.example", from: { name: "Gent Studio BV", address: "invoices@huygen.example" } });
    expect(sent!.text).toContain("\n\nMerci !\n\nCordialement,");
  });

  it("refuses without any recipient", async () => {
    const { cookie } = await signUp();
    const { id } = await invoiceFor(cookie);

    const response = await post(`/v1/invoices/${id}/email`, { recipients: [] }, cookie);

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ fields: { recipients: "Add at least one recipient." } });
  });

  it("adds no send and says why when the email cannot be sent", async () => {
    const { cookie } = await signUp();
    const { id } = await invoiceFor(cookie);

    const response = await post(`/v1/invoices/${id}/email`, { recipients: ["refused@example.com"] }, cookie);

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "The email could not be sent: 550 Mailbox unavailable: refused@example.com" });
    const shown = (await (await get(`/v1/invoices/${id}`, { cookie })).json()) as { sendStatus: string; sends: unknown[] };
    expect(shown).toMatchObject({ sendStatus: "finalised", sends: [] });
  });

  it("refuses a draft", async () => {
    const { cookie } = await signUp();
    const { id } = await invoiceFor(cookie, { finalised: false });

    expect((await post(`/v1/invoices/${id}/email`, { recipients: ["finance@antwerpen.example"] }, cookie)).status).toBe(409);
  });
});
