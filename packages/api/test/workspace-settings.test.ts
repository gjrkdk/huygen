import { describe, expect, it } from "vitest";
import { expectInvalidInput, get, send, signUp } from "./api";

const acme = {
  companyName: "Acme Consulting B.V.",
  street: "Keizersgracht 1",
  postalCode: "1015 CJ",
  city: "Amsterdam",
  country: "NL",
  vatNumber: "NL123456789B01",
  defaultVatRate: "21",
  taxName: "BTW",
  legalName: "Acme Consulting B.V.",
  companyRegistrationNumber: "12345678",
  iban: "NL91ABNA0417164300",
  bic: "ABNANL2A",
  paymentTermDays: 14,
  fixedPeppolIdentifier: null,
  contactName: "Ada Jansen",
  contactPhone: "+31 20 123 4567",
  contactEmail: "billing@acme.example",
};

const acmeKvk = { scheme: "0106", value: "12345678" };
const savedAcme = { ...acme, derivedPeppolIdentifier: acmeKvk, peppolIdentifier: acmeKvk, defaultLanguage: "en", defaultCurrency: "EUR" };

const noInvoiceDetails = { legalName: null, companyRegistrationNumber: null, iban: null, bic: null };
const noEInvoiceDetails = {
  fixedPeppolIdentifier: null,
  derivedPeppolIdentifier: null,
  peppolIdentifier: null,
  contactName: null,
  contactPhone: null,
  contactEmail: null,
};

function put(body: unknown, cookie: string) {
  return send("PUT", "/v1/workspace/settings", body, cookie);
}

describe("workspace settings", () => {
  it("shows a new workspace without company details, with a default tax rate of 21% and the tax name VAT", async () => {
    const { cookie, email } = await signUp();

    const response = await get("/v1/workspace/settings", { cookie });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      companyName: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      vatNumber: null,
      defaultVatRate: "21",
      taxName: "VAT",
      ...noInvoiceDetails,
      paymentTermDays: 30,
      ...noEInvoiceDetails,
      defaultLanguage: "en",
      defaultCurrency: "EUR",
      invoiceEmailAddress: email,
    });
  });

  it("saves the company details and the default VAT rate", async () => {
    const { cookie, email } = await signUp();

    const response = await put({ ...acme, defaultVatRate: "9.5" }, cookie);

    expect(response.status).toBe(200);
    const saved = { ...savedAcme, defaultVatRate: "9.5", invoiceEmailAddress: email };
    expect(await response.json()).toEqual(saved);
    expect(await (await get("/v1/workspace/settings", { cookie })).json()).toEqual(saved);
  });

  it("stores a Peppol identifier the user set instead of the derived one", async () => {
    const { cookie } = await signUp();
    const fixed = { scheme: "9944", value: "NL123456789B01" };

    const response = await put({ ...acme, fixedPeppolIdentifier: fixed }, cookie);

    expect(await response.json()).toMatchObject({ fixedPeppolIdentifier: fixed, derivedPeppolIdentifier: acmeKvk, peppolIdentifier: fixed });
  });

  it("accepts a workspace without street, postal code, city, VAT number or invoice details", async () => {
    const { cookie, email } = await signUp();

    const response = await put({ companyName: "Ada", country: "BE", defaultVatRate: "0", taxName: "VAT", paymentTermDays: 30 }, cookie);

    expect(await response.json()).toEqual({
      companyName: "Ada",
      street: null,
      postalCode: null,
      city: null,
      country: "BE",
      vatNumber: null,
      defaultVatRate: "0",
      taxName: "VAT",
      ...noInvoiceDetails,
      paymentTermDays: 30,
      ...noEInvoiceDetails,
      defaultLanguage: "en",
      defaultCurrency: "EUR",
      invoiceEmailAddress: email,
    });
  });

  it("takes an IBAN with spaces and in lowercase", async () => {
    const { cookie } = await signUp();

    expect(await (await put({ ...acme, iban: "nl91 abna 0417 1643 00" }, cookie)).json()).toMatchObject({ iban: "NL91ABNA0417164300" });
  });

  it("takes a country code in lowercase", async () => {
    const { cookie } = await signUp();

    expect(await (await put({ ...acme, country: "nl" }, cookie)).json()).toMatchObject({ country: "NL" });
  });

  it("clears the country when it is sent empty or null", async () => {
    const { cookie } = await signUp();
    await put(acme, cookie);

    expect(await (await put({ ...acme, country: "" }, cookie)).json()).toMatchObject({ country: null });
    await put(acme, cookie);
    expect(await (await put({ ...acme, country: null }, cookie)).json()).toMatchObject({ country: null });
  });

  it.each([
    ["an empty company name", { companyName: "  " }, "companyName"],
    ["an unknown country code", { country: "XX" }, "country"],
    ["a VAT rate below 0", { defaultVatRate: "-1" }, "defaultVatRate"],
    ["a VAT rate above 100", { defaultVatRate: "100.01" }, "defaultVatRate"],
    ["a VAT rate with three decimals", { defaultVatRate: "21.125" }, "defaultVatRate"],
    ["a VAT rate as a number", { defaultVatRate: 21 }, "defaultVatRate"],
    ["a missing company name", { companyName: undefined }, "companyName"],
    ["a missing tax name", { taxName: undefined }, "taxName"],
    ["an empty tax name", { taxName: " " }, "taxName"],
    ["a tax name over 30 characters", { taxName: "T".repeat(31) }, "taxName"],
    ["an IBAN with a wrong checksum", { iban: "NL92ABNA0417164300" }, "iban"],
    ["a missing payment term", { paymentTermDays: undefined }, "paymentTermDays"],
    ["a payment term as text", { paymentTermDays: "30" }, "paymentTermDays"],
    ["a payment term over a year", { paymentTermDays: 366 }, "paymentTermDays"],
    ["a Peppol scheme that is not four digits", { fixedPeppolIdentifier: { scheme: "NL", value: "1" } }, "fixedPeppolIdentifier"],
    ["a Peppol identifier without a value", { fixedPeppolIdentifier: { scheme: "0106" } }, "fixedPeppolIdentifier"],
    ["a contact email without an @", { contactEmail: "billing.acme.example" }, "contactEmail"],
  ])("refuses %s with a message for that field", async (_, change, field) => {
    const { cookie } = await signUp();

    const response = await put({ ...acme, ...change }, cookie);

    await expectInvalidInput(response, { [field]: expect.any(String) });
    expect((await (await get("/v1/workspace/settings", { cookie })).json()) as object).toMatchObject({ companyName: null });
  });

  it("does not reach another workspace's settings", async () => {
    const ours = await signUp();
    const theirs = await signUp();
    await put({ ...acme, companyName: "Theirs Ltd" }, theirs.cookie);

    await put({ ...acme, workspaceId: theirs.session.workspaceId }, ours.cookie);

    expect(await (await get("/v1/workspace/settings", { cookie: theirs.cookie })).json()).toMatchObject({ companyName: "Theirs Ltd" });
    expect(await (await get("/v1/workspace/settings", { cookie: ours.cookie })).json()).toMatchObject({ companyName: acme.companyName });
  });

  it("refuses a visitor without a session", async () => {
    expect((await get("/v1/workspace/settings")).status).toBe(401);
    expect((await send("PUT", "/v1/workspace/settings", acme)).status).toBe(401);
  });
});
