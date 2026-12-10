import { describe, expect, it } from "vitest";
import { expectInvalidInput, get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function finaliseADraft(cookie: string) {
  const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
  const project = (await (
    await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 6000, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-11-02", duration: "1:00" }, cookie);
  const draft = (await (
    await send("POST", "/v1/invoices?today=2026-12-10", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as { id: string };
  return (await (await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie)).json()) as {
    number: string;
  };
}

describe("/v1/workspace/invoice-numbering", () => {
  it("numbers a new workspace in a series per year and shows the number the next invoice gets", async () => {
    const { cookie } = await signUp();

    const response = await get("/v1/workspace/invoice-numbering?today=2026-12-10", { cookie });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ prefix: null, nextNumber: 1, nextInvoiceNumber: "2026-0001" });
  });

  it("saves a prefix and a next number, which the next finalised invoice gets", async () => {
    const { cookie } = await signUp();

    const saved = await send("PUT", "/v1/workspace/invoice-numbering?today=2026-12-10", { prefix: "INV-", nextNumber: 120 }, cookie);
    const invoice = await finaliseADraft(cookie);

    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ prefix: "INV-", nextNumber: 120, nextInvoiceNumber: "INV-0120" });
    expect(invoice.number).toBe("INV-0120");
    expect(await (await get("/v1/workspace/invoice-numbering", { cookie })).json()).toEqual({
      prefix: "INV-",
      nextNumber: 121,
      nextInvoiceNumber: "INV-0121",
    });
  });

  it("refuses a next number at or below one already used", async () => {
    const { cookie } = await signUp();
    await finaliseADraft(cookie);

    const response = await send("PUT", "/v1/workspace/invoice-numbering?today=2026-12-10", { prefix: null, nextNumber: 1 }, cookie);

    await expectInvalidInput(response, { nextNumber: "Invoice 2026-0001 is already used. Choose a next number above 1." });
  });

  it("refuses a prefix and a next number of the wrong type", async () => {
    const { cookie } = await signUp();

    const response = await send("PUT", "/v1/workspace/invoice-numbering", { prefix: 12, nextNumber: "twelve" }, cookie);

    await expectInvalidInput(response, {
      prefix: "Enter a prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit.",
      nextNumber: "Enter a whole number from 1 to 999999999.",
    });
  });
});
