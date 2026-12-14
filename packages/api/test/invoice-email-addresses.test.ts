import { describe, expect, it } from "vitest";
import { expectInvalidInput, get, post, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

const settings = { companyName: "Acme Consulting B.V.", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };

describe("invoice email addresses of a client", () => {
  it("adds a client without addresses and without the e-invoice attached to emails", async () => {
    const { cookie } = await signUp();

    const response = await post("/v1/clients", acme, cookie);

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ invoiceEmailAddresses: [], attachEInvoice: false });
  });

  it("changes the addresses and the attach setting and lists them", async () => {
    const { cookie } = await signUp();
    const added = (await (await post("/v1/clients", { ...acme, invoiceEmailAddresses: ["billing@acme.example"] }, cookie)).json()) as {
      id: string;
    };

    const changed = await send(
      "PUT",
      `/v1/clients/${added.id}`,
      { ...acme, invoiceEmailAddresses: ["billing@acme.example", "ap@acme.example"], attachEInvoice: true },
      cookie,
    );

    expect(changed.status).toBe(200);
    const expected = { invoiceEmailAddresses: ["billing@acme.example", "ap@acme.example"], attachEInvoice: true };
    expect(await changed.json()).toMatchObject(expected);
    const { clients } = (await (await get("/v1/clients", { cookie })).json()) as { clients: unknown[] };
    expect(clients).toEqual([expect.objectContaining(expected)]);
  });

  it("refuses an address that is not an email address", async () => {
    const { cookie } = await signUp();

    const response = await post("/v1/clients", { ...acme, invoiceEmailAddresses: ["billing@acme.example", "billing"] }, cookie);

    await expectInvalidInput(response, {
      invoiceEmailAddresses: "Enter each invoice email address as an email address, such as billing@example.com.",
    });
  });
});

describe("invoice email address of the workspace", () => {
  it("starts as the owner's login address", async () => {
    const { cookie, email } = await signUp();

    const response = await get("/v1/workspace/settings", { cookie });

    expect(await response.json()).toMatchObject({ invoiceEmailAddress: email });
  });

  it("changes, and stays when the settings leave it out", async () => {
    const { cookie } = await signUp();

    const changed = await send("PUT", "/v1/workspace/settings", { ...settings, invoiceEmailAddress: "invoices@acme.example" }, cookie);
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ invoiceEmailAddress: "invoices@acme.example" });

    const kept = await send("PUT", "/v1/workspace/settings", settings, cookie);
    expect(await kept.json()).toMatchObject({ invoiceEmailAddress: "invoices@acme.example" });
  });

  it("refuses an address that is not an email address", async () => {
    const { cookie } = await signUp();

    const response = await send("PUT", "/v1/workspace/settings", { ...settings, invoiceEmailAddress: "invoices" }, cookie);

    await expectInvalidInput(response, { invoiceEmailAddress: "Enter an email address, such as billing@example.com." });
  });
});
