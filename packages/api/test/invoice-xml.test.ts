import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { get, send, signUp } from "./api";

async function workspaceWithDraft() {
  const { cookie } = await signUp();
  await send(
    "PUT",
    "/v1/workspace/settings",
    {
      companyName: "Studio Huygens",
      street: "Prinsengracht 2",
      postalCode: "1016 GA",
      city: "Amsterdam",
      country: "NL",
      vatNumber: "NL123456789B01",
      defaultVatRate: "21",
      taxName: "VAT",
      companyRegistrationNumber: "12345678",
      iban: "NL91ABNA0417164300",
      paymentTermDays: 30,
    },
    cookie,
  );
  const client = (await (
    await send(
      "POST",
      "/v1/clients",
      { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL", buyerReference: "PO-7" },
      cookie,
    )
  ).json()) as { id: string };
  const project = (await (
    await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "1:30" }, cookie);
  const draft = (await (
    await send("POST", "/v1/invoices", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as { id: string; eInvoice: unknown };
  return { cookie, draft };
}

async function finalised() {
  const { cookie, draft } = await workspaceWithDraft();
  const response = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);
  expect(response.status).toBe(200);
  return { cookie, invoice: (await response.json()) as { id: string; eInvoice: { format: string; rulesVersion: string; sha256: string } } };
}

describe("GET /v1/invoices/{id}/xml", () => {
  it("serves the stored e-invoice of a finalised invoice as an XML attachment, with the hash the invoice shows", async () => {
    const { cookie, invoice } = await finalised();

    const response = await get(`/v1/invoices/${invoice.id}/xml`, { cookie });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/xml");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="invoice-2026-0001.xml"');
    const content = new Uint8Array(await response.arrayBuffer());
    expect(new TextDecoder().decode(content)).toContain("<cbc:BuyerReference>PO-7</cbc:BuyerReference>");
    expect(invoice.eInvoice).toEqual({
      format: "peppol-bis-3",
      rulesVersion: "3.0.22",
      sha256: createHash("sha256").update(content).digest("hex"),
    });
    const shown = (await (await get(`/v1/invoices/${invoice.id}`, { cookie })).json()) as { eInvoice: unknown };
    expect(shown.eInvoice).toEqual(invoice.eInvoice);
  });

  it("serves the e-invoice of a credit note under its own name", async () => {
    const { cookie, invoice } = await finalised();
    const creditNote = (await (await send("POST", `/v1/invoices/${invoice.id}/credit?today=2026-12-15`, {}, cookie)).json()) as {
      id: string;
      eInvoice: unknown;
    };

    const response = await get(`/v1/invoices/${creditNote.id}/xml`, { cookie });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="credit-note-2026-0002.xml"');
    expect(await response.text()).toContain("<CreditNote ");
    expect(creditNote.eInvoice).toMatchObject({ format: "peppol-bis-3" });
  });

  it("refuses a draft, which has no e-invoice", async () => {
    const { cookie, draft } = await workspaceWithDraft();

    const response = await get(`/v1/invoices/${draft.id}/xml`, { cookie });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/no e-invoice XML/) });
    expect(draft.eInvoice).toBeNull();
  });

  it("does not serve the e-invoice of another workspace", async () => {
    const { invoice } = await finalised();
    const { cookie } = await signUp();

    const response = await get(`/v1/invoices/${invoice.id}/xml`, { cookie });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "There is no such invoice." });
  });
});
