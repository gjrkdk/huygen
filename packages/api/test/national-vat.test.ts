import { describe, expect, it } from "vitest";
import { api, ecb, get, send, signUp } from "./api";

const studio = { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };
const amsterdam = { name: "Grachten BV", street: "Herengracht 1", postalCode: "1015 BA", city: "Amsterdam", country: "NL" };

interface NationalVat {
  amount: { amount: number; currency: string };
  rate: string;
  ratesPerEuro: { currency: string; perEuro: string }[];
  rateSource: string;
  rateDate: string;
  estimate: boolean;
}

async function json<Body>(response: Response | Promise<Response>) {
  return (await (await response).json()) as Body;
}

async function draftInDollars(settings: Partial<typeof studio> = {}) {
  const { cookie } = await signUp();
  await send("PUT", "/v1/workspace/settings", { ...studio, ...settings }, cookie);
  const client = await json<{ id: string }>(send("POST", "/v1/clients", { ...amsterdam, currency: "USD" }, cookie));
  const project = await json<{ id: string }>(
    send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 12000, currency: "USD" } }, cookie),
  );
  await send("POST", "/v1/time-entries", { projectId: project.id, date: "2020-01-06", duration: "2:00" }, cookie);
  const draft = await json<{ id: string }>(
    send("POST", "/v1/invoices?today=2020-02-12", { clientId: client.id, from: "2020-01-01", to: "2020-01-31" }, cookie),
  );
  return { cookie, draft };
}

describe("the VAT of an invoice in the national currency", () => {
  it("is an estimate on a draft and fixed with its ECB rate, source and date by finalising", async () => {
    ecb.history = [{ date: "2020-02-12", perEuro: { USD: "1.0914" } }];
    const { cookie, draft } = await draftInDollars();

    const opened = await json<{ nationalVat: NationalVat }>(get(`/v1/invoices/${draft.id}?today=2020-02-12`, { cookie }));
    const response = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2020-02-12`, {}, cookie);
    const finalised = await json<{ nationalVat: NationalVat }>(response);

    const fixed = {
      amount: { amount: 4618, currency: "EUR" },
      rate: "0.916254",
      ratesPerEuro: [{ currency: "USD", perEuro: "1.0914" }],
      rateSource: "ecb",
      rateDate: "2020-02-12",
    };
    expect(opened.nationalVat).toEqual({ ...fixed, estimate: true });
    expect(response.status).toBe(200);
    expect(finalised.nationalVat).toEqual({ ...fixed, estimate: false });
    const credit = await json<{ nationalVat: NationalVat }>(send("POST", `/v1/invoices/${draft.id}/credit?today=2020-02-20`, {}, cookie));
    expect(credit.nationalVat).toEqual({ ...fixed, amount: { amount: -4618, currency: "EUR" }, estimate: false });
  });

  it("states both euro rates of a cross rate", async () => {
    ecb.history = [{ date: "2020-06-10", perEuro: { USD: "1.0833", SEK: "10.9875" } }];
    const { cookie, draft } = await draftInDollars({ country: "SE" });

    const response = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2020-06-10`, {}, cookie);

    expect((await json<{ nationalVat: NationalVat }>(response)).nationalVat.ratesPerEuro).toEqual([
      { currency: "USD", perEuro: "1.0833" },
      { currency: "SEK", perEuro: "10.9875" },
    ]);
  });

  it("is null when nothing is converted", async () => {
    const { cookie, draft } = await draftInDollars({ country: "GB" });

    expect((await json<{ nationalVat: null }>(get(`/v1/invoices/${draft.id}?today=2020-02-12`, { cookie }))).nationalVat).toBeNull();
  });

  it("refuses to finalise when no rate is known and the ECB cannot be reached", async () => {
    ecb.reachable = false;
    try {
      const { cookie, draft } = await draftInDollars();

      const response = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2019-03-13`, {}, cookie);

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error:
          "Huygen has no ECB reference rate for the invoice date to state the VAT in the national currency and could not get one from the ECB. Enter the rate by hand, or try again later.",
        currencies: ["USD"],
      });
    } finally {
      ecb.reachable = true;
    }
  });

  it("is fixed at a rate entered by hand when no rate is known and the ECB cannot be reached", async () => {
    ecb.reachable = false;
    try {
      const { cookie, draft } = await draftInDollars();

      const response = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2019-03-13`, { manualRate: { USD: "1.1305" } }, cookie);

      expect(response.status).toBe(200);
      expect((await json<{ nationalVat: NationalVat }>(response)).nationalVat).toEqual({
        amount: { amount: 4458, currency: "EUR" },
        rate: "0.884564",
        ratesPerEuro: [{ currency: "USD", perEuro: "1.1305" }],
        rateSource: "manual",
        rateDate: "2019-03-13",
        estimate: false,
      });
    } finally {
      ecb.reachable = true;
    }
  });

  it("finalises a request without a body at the ECB rate", async () => {
    ecb.history = [{ date: "2020-03-11", perEuro: { USD: "1.1336" } }];
    const { cookie, draft } = await draftInDollars();

    const response = await api.request(`/v1/invoices/${draft.id}/finalise?today=2020-03-11`, { method: "POST", headers: { cookie } });

    expect(response.status).toBe(200);
    expect((await json<{ nationalVat: NationalVat }>(response)).nationalVat).toMatchObject({ rateSource: "ecb", rateDate: "2020-03-11" });
  });

  it("refuses a rate entered by hand that is not a positive number", async () => {
    ecb.reachable = false;
    try {
      const { cookie, draft } = await draftInDollars();

      const response = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2019-03-13`, { manualRate: { USD: "-1" } }, cookie);

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        error: "Some fields are not filled in correctly.",
        fields: { manualRate: "Enter 1 EUR in USD as a positive number, such as 1.0914." },
      });
    } finally {
      ecb.reachable = true;
    }
  });
});
