import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { CheckVat, VatCheckResult } from "@huygen/domain";
import { createApi, type Api } from "../src/index";
import { expectInvalidInput } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

let api: Api;
let viesResult: VatCheckResult = { outcome: "unavailable" };
let viesRequests: Parameters<CheckVat>[0][] = [];

beforeAll(() => {
  api = createApi({
    databaseUrl: inject("databaseUrl"),
    authSecret: "a-test-secret-that-is-long-enough-for-better-auth",
    signUp: "open",
    checkVat: async (request) => {
      viesRequests.push(request);
      return viesResult;
    },
  });
});

beforeEach(() => {
  viesResult = { outcome: "unavailable" };
  viesRequests = [];
});

async function signUp() {
  const response = await api.request("/v1/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" }),
  });
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

function addClient(cookie: string, body: unknown) {
  return api.request("/v1/clients", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

function changeClient(cookie: string, id: string, body: unknown) {
  return api.request(`/v1/clients/${id}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

describe("the suggested tax treatment of a client", () => {
  it("is shown on each client and follows the client's country and VAT number", async () => {
    const cookie = await signUp();
    await api.request("/v1/workspace/settings", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 }),
    });

    const berlin = (await (await addClient(cookie, { ...acme, country: "DE", vatNumber: "DE123456789" })).json()) as { id: string };
    await addClient(cookie, { ...acme, name: "Amsterdam B.V." });
    await addClient(cookie, { ...acme, name: "New York Inc.", country: "US" });

    const { clients } = (await (await api.request("/v1/clients", { headers: { cookie } })).json()) as {
      clients: { name: string; suggestedTaxTreatment: unknown }[];
    };
    expect(clients.map(({ name, suggestedTaxTreatment }) => [name, suggestedTaxTreatment])).toEqual([
      ["Acme", { kind: "reverse_charge" }],
      ["Amsterdam B.V.", { kind: "standard" }],
      ["New York Inc.", { kind: "outside_scope" }],
    ]);
    const changed = await changeClient(cookie, berlin.id, { ...acme, country: "DE" });
    expect(await changed.json()).toMatchObject({ suggestedTaxTreatment: { kind: "standard" } });
  });
});

describe("whether VAT numbers are checked in VIES", () => {
  async function viesChecksFor(cookie: string, country: string | null) {
    await api.request("/v1/workspace/settings", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ companyName: "Studio", country, defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 }),
    });
    const body = (await (await api.request("/v1/clients", { headers: { cookie } })).json()) as { viesChecksApply: boolean };
    return body.viesChecksApply;
  }

  it("applies to a workspace in the EU and not to one outside it or without a country", async () => {
    const cookie = await signUp();

    expect(await viesChecksFor(cookie, "NL")).toBe(true);
    expect(await viesChecksFor(cookie, "US")).toBe(false);
    expect(await viesChecksFor(cookie, null)).toBe(false);
  });
});

describe("the fixed tax treatment of a client", () => {
  it("is stored, shown and cleared with the client's details", async () => {
    const cookie = await signUp();
    const exempt = { kind: "exempt", reason: "Medical care" };

    const added = (await (await addClient(cookie, { ...acme, fixedTaxTreatment: exempt })).json()) as { id: string };

    expect(added).toMatchObject({ fixedTaxTreatment: exempt, suggestedTaxTreatment: { kind: "standard" } });
    expect(await (await api.request("/v1/clients", { headers: { cookie } })).json()).toMatchObject({
      clients: [{ fixedTaxTreatment: exempt }],
    });
    const cleared = await changeClient(cookie, added.id, acme);
    expect(await cleared.json()).toMatchObject({ fixedTaxTreatment: null });
  });

  it("refuses an exempt treatment without a reason, with a message for that field", async () => {
    const response = await addClient(await signUp(), { ...acme, fixedTaxTreatment: { kind: "exempt", reason: "" } });

    await expectInvalidInput(response, { fixedTaxTreatment: "An exempt treatment needs the reason that goes on the invoice." });
  });

  it("refuses a treatment Huygen does not know", async () => {
    const response = await addClient(await signUp(), { ...acme, fixedTaxTreatment: { kind: "zero_rated" } });

    await expectInvalidInput(response, { fixedTaxTreatment: expect.any(String) });
  });
});

describe("the e-invoice details of a client", () => {
  it("shows the derived Peppol identifier and stores the one the user set and the buyer reference", async () => {
    const cookie = await signUp();
    const fixed = { scheme: "0106", value: "87654321" };

    const added = (await (await addClient(cookie, { ...acme, country: "BE", vatNumber: "BE0123456789" })).json()) as { id: string };
    expect(added).toMatchObject({ derivedPeppolIdentifier: { scheme: "0208", value: "0123456789" }, peppolIdentifier: { scheme: "0208", value: "0123456789" } });

    const changed = await changeClient(cookie, added.id, { ...acme, fixedPeppolIdentifier: fixed, buyerReference: "PO-42" });
    expect(await changed.json()).toMatchObject({ fixedPeppolIdentifier: fixed, derivedPeppolIdentifier: null, peppolIdentifier: fixed, buyerReference: "PO-42" });
  });

  it("refuses a Peppol identifier whose scheme is not four digits, with a message for that field", async () => {
    const response = await addClient(await signUp(), { ...acme, fixedPeppolIdentifier: { scheme: "KVK", value: "87654321" } });

    await expectInvalidInput(response, { fixedPeppolIdentifier: expect.any(String) });
  });
});

describe("/v1/clients", () => {
  it("adds a client and lists it", async () => {
    const cookie = await signUp();

    const added = await addClient(cookie, acme);
    const listed = await api.request("/v1/clients", { headers: { cookie } });

    expect(added.status).toBe(201);
    const client = (await added.json()) as object;
    expect(client).toEqual({
      id: expect.any(String),
      ...acme,
      vatNumber: null,
      paymentTermDays: null,
      vatCheck: null,
      fixedTaxTreatment: null,
      suggestedTaxTreatment: { kind: "standard" },
      fixedPeppolIdentifier: null,
      derivedPeppolIdentifier: null,
      peppolIdentifier: null,
      buyerReference: null,
      language: "en",
      currency: "EUR",
      invoiceEmailAddresses: [],
      attachEInvoice: false,
      vatWarning: null,
    });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ clients: [{ ...client, vatWarning: undefined }], viesChecksApply: false });
  });

  it("adds a client with a VAT number and a payment term", async () => {
    const response = await addClient(await signUp(), { ...acme, vatNumber: "NL987654321B01", paymentTermDays: 14 });

    expect(await response.json()).toMatchObject({ vatNumber: "NL987654321B01", paymentTermDays: 14 });
  });

  it("changes a client and lists the change", async () => {
    const cookie = await signUp();
    const { id } = (await (await addClient(cookie, acme)).json()) as { id: string };
    const change = { ...acme, name: "Acme B.V.", vatNumber: "NL987654321B01", paymentTermDays: 60 };

    const response = await changeClient(cookie, id, change);

    expect(response.status).toBe(200);
    const shown = {
      id,
      ...change,
      vatCheck: null,
      fixedTaxTreatment: null,
      suggestedTaxTreatment: { kind: "standard" },
      fixedPeppolIdentifier: null,
      derivedPeppolIdentifier: { scheme: "9944", value: "NL987654321B01" },
      peppolIdentifier: { scheme: "9944", value: "NL987654321B01" },
      buyerReference: null,
      language: "en",
      currency: "EUR",
      invoiceEmailAddresses: [],
      attachEInvoice: false,
    };
    expect(await response.json()).toEqual({ ...shown, vatWarning: null });
    expect(await (await api.request("/v1/clients", { headers: { cookie } })).json()).toEqual({
      clients: [shown],
      viesChecksApply: false,
    });
  });

  it("refuses a change with a payment term that is not a whole number of days", async () => {
    const cookie = await signUp();
    const { id } = (await (await addClient(cookie, acme)).json()) as { id: string };

    await expectInvalidInput(await changeClient(cookie, id, { ...acme, paymentTermDays: 1.5 }), {
      paymentTermDays: "Enter a payment term in whole days, from 0 to 365.",
    });
  });

  it("does not change a client of another workspace", async () => {
    const theirs = await signUp();
    const { id } = (await (await addClient(theirs, acme)).json()) as { id: string };

    const response = await changeClient(await signUp(), id, { ...acme, name: "Taken" });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "There is no such client." });
    expect(await (await api.request("/v1/clients", { headers: { cookie: theirs } })).json()).toMatchObject({
      clients: [{ name: "Acme" }],
    });
  });

  it("refuses a client without a name, with a message for that field", async () => {
    const response = await addClient(await signUp(), { ...acme, name: "" });

    await expectInvalidInput(response, { name: "A client needs a name." });
  });

  it("refuses a request without a country, with a message for that field", async () => {
    const response = await addClient(await signUp(), { ...acme, country: undefined });

    await expectInvalidInput(response, { country: expect.any(String) });
  });

  it("does not show the clients of another workspace", async () => {
    await addClient(await signUp(), acme);

    const response = await api.request("/v1/clients", { headers: { cookie: await signUp() } });

    expect(await response.json()).toEqual({ clients: [], viesChecksApply: false });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/clients")).status).toBe(401);
    expect((await addClient("", acme)).status).toBe(401);
    expect((await changeClient("", randomUUID(), acme)).status).toBe(401);
  });

  describe("the VIES check", () => {
    const berlin = { ...acme, country: "DE", vatNumber: "DE123456789" };

    async function dutchWorkspace() {
      const cookie = await signUp();
      await api.request("/v1/workspace/settings", {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          companyName: "Huygen Consulting",
          country: "NL",
          vatNumber: "NL123456789B01",
          defaultVatRate: "21",
          taxName: "VAT",
          paymentTermDays: 14,
        }),
      });
      return cookie;
    }

    function checkAgain(cookie: string, id: string) {
      return api.request(`/v1/clients/${id}/vat-check`, { method: "POST", headers: { cookie } });
    }

    it("shows the proof of a valid number on the client", async () => {
      viesResult = { outcome: "valid", consultationNumber: "WAPIAAAAZ1", name: "ACME GMBH", address: "BERLIN" };
      const cookie = await dutchWorkspace();

      const response = await addClient(cookie, berlin);

      const expectedCheck = {
        valid: true,
        checkedAt: expect.any(String),
        consultationNumber: "WAPIAAAAZ1",
        name: "ACME GMBH",
        address: "BERLIN",
      };
      expect(await response.json()).toMatchObject({ vatCheck: expectedCheck, vatWarning: null });
      expect(viesRequests[0]).toEqual({
        countryCode: "DE",
        vatNumber: "123456789",
        requester: { countryCode: "NL", vatNumber: "123456789B01" },
      });
      expect(await (await api.request("/v1/clients", { headers: { cookie } })).json()).toMatchObject({
        clients: [{ vatCheck: expectedCheck }],
      });
    });

    it("warns about an invalid number and still saves the client", async () => {
      viesResult = { outcome: "invalid", consultationNumber: "WAPIAAAAZ2", name: null, address: null };

      const response = await addClient(await dutchWorkspace(), berlin);

      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ vatCheck: { valid: false }, vatWarning: "vat_invalid" });
    });

    it("warns when VIES is unavailable, stores nothing and still saves the client", async () => {
      const response = await addClient(await dutchWorkspace(), berlin);

      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ vatCheck: null, vatWarning: "vat_unavailable" });
    });

    it("checks a client again on request", async () => {
      const cookie = await dutchWorkspace();
      const { id } = (await (await addClient(cookie, berlin)).json()) as { id: string };
      viesResult = { outcome: "valid", consultationNumber: "WAPIAAAAZ3", name: "ACME GMBH", address: "BERLIN" };

      const response = await checkAgain(cookie, id);

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ id, vatCheck: { valid: true, consultationNumber: "WAPIAAAAZ3" }, vatWarning: null });
    });

    it("checks again when the VAT number changes", async () => {
      const cookie = await dutchWorkspace();
      const { id } = (await (await addClient(cookie, acme)).json()) as { id: string };
      expect(viesRequests).toEqual([]);

      await changeClient(cookie, id, berlin);

      expect(viesRequests).toHaveLength(1);
    });

    it("does not check a client of another workspace and refuses a visitor", async () => {
      const theirs = await dutchWorkspace();
      const { id } = (await (await addClient(theirs, berlin)).json()) as { id: string };
      viesRequests = [];

      expect((await checkAgain(await dutchWorkspace(), id)).status).toBe(404);
      expect((await checkAgain("", id)).status).toBe(401);
      expect(viesRequests).toEqual([]);
    });
  });
});
