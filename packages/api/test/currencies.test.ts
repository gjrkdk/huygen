import { describe, expect, it } from "vitest";
import { expectInvalidInput, get, send, signUp } from "./api";

const studio = { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };
const boston = { name: "Boston Inc", street: "1 Main Street", postalCode: "02108", city: "Boston", country: "US" };
const currencyProblem = "Choose EUR or a currency the European Central Bank publishes a reference rate for.";

async function json<Body>(response: Response | Promise<Response>) {
  return (await (await response).json()) as Body;
}

describe("the default currency of the workspace", () => {
  it("is EUR for a new workspace, can be changed and is kept when a change leaves it out", async () => {
    const { cookie } = await signUp();

    expect((await json<{ defaultCurrency: string }>(get("/v1/workspace/settings", { cookie }))).defaultCurrency).toBe("EUR");
    const changed = await send("PUT", "/v1/workspace/settings", { ...studio, defaultCurrency: "USD" }, cookie);
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as { defaultCurrency: string }).defaultCurrency).toBe("USD");
    await send("PUT", "/v1/workspace/settings", studio, cookie);
    expect((await json<{ defaultCurrency: string }>(get("/v1/workspace/settings", { cookie }))).defaultCurrency).toBe("USD");
  });

  it("refuses a currency the ECB does not publish a rate for", async () => {
    const { cookie } = await signUp();

    await expectInvalidInput(await send("PUT", "/v1/workspace/settings", { ...studio, defaultCurrency: "BGN" }, cookie), {
      defaultCurrency: currencyProblem,
    });
  });
});

describe("the currency of a client", () => {
  it("is the workspace's default for a new client, can be another and is listed", async () => {
    const { cookie } = await signUp();
    await send("PUT", "/v1/workspace/settings", { ...studio, defaultCurrency: "GBP" }, cookie);

    expect((await json<{ currency: string }>(send("POST", "/v1/clients", boston, cookie))).currency).toBe("GBP");
    expect((await json<{ currency: string }>(send("POST", "/v1/clients", { ...boston, currency: "USD" }, cookie))).currency).toBe("USD");
    const { clients } = await json<{ clients: { currency: string }[] }>(get("/v1/clients", { cookie }));
    expect(clients.map(({ currency }) => currency).sort()).toEqual(["GBP", "USD"]);
  });

  it("refuses a currency the ECB does not publish a rate for, and a change of currency", async () => {
    const { cookie } = await signUp();

    await expectInvalidInput(await send("POST", "/v1/clients", { ...boston, currency: "XYZ" }, cookie), { currency: currencyProblem });
    const client = await json<{ id: string }>(send("POST", "/v1/clients", { ...boston, currency: "USD" }, cookie));
    await expectInvalidInput(await send("PUT", `/v1/clients/${client.id}`, { ...boston, currency: "EUR" }, cookie), {
      currency: "The currency of a client cannot be changed.",
    });
  });
});

describe("the currency of rates and invoices", () => {
  it("refuses a project rate in another currency than the client's", async () => {
    const { cookie } = await signUp();
    const client = await json<{ id: string }>(send("POST", "/v1/clients", { ...boston, currency: "USD" }, cookie));

    await expectInvalidInput(
      await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie),
      { hourlyRate: "An hourly rate is in the client's currency, USD." },
    );
  });

  it("is the client's on a draft, fixed on the finalised invoice, copied to its credit note and listed", async () => {
    const { cookie } = await signUp();
    await send("PUT", "/v1/workspace/settings", studio, cookie);
    const client = await json<{ id: string }>(send("POST", "/v1/clients", { ...boston, currency: "JPY" }, cookie));
    const project = await json<{ id: string }>(
      send("POST", "/v1/projects", { clientId: client.id, name: "App", hourlyRate: { amount: 15000, currency: "JPY" } }, cookie),
    );
    await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-11-02", duration: "1:30" }, cookie);

    const draft = await json<{ id: string; currency: string; totals: { total: unknown } }>(
      send("POST", "/v1/invoices?today=2026-12-10", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, cookie),
    );
    expect(draft.currency).toBe("JPY");
    expect(draft.totals.total).toEqual({ amount: 22500, currency: "JPY" });
    const invoice = await json<{ currency: string }>(send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie));
    expect(invoice.currency).toBe("JPY");
    const creditNote = await json<{ currency: string }>(send("POST", `/v1/invoices/${draft.id}/credit?today=2026-12-11`, {}, cookie));
    expect(creditNote.currency).toBe("JPY");
    const { invoices } = await json<{ invoices: { currency: string; language: string }[] }>(get("/v1/invoices", { cookie }));
    expect(invoices.map(({ currency, language }) => ({ currency, language }))).toEqual([
      { currency: "JPY", language: "en" },
      { currency: "JPY", language: "en" },
    ]);
  });
});
