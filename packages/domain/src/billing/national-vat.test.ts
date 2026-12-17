import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { fakeEcb, unreachableEcb } from "../../test/fake-ecb";
import { testIdentityOptions } from "../../test/identity";
import type { Currency } from "../currency";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings, type WorkspaceSettingsInput } from "../identity/workspace-settings";
import { addClient, type NewClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeDraftInvoice } from "./change-draft-invoice";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import type { RenderInvoicePdf } from "./invoice-document";
import { NoExchangeRate } from "./invoice-errors";
import type { TaxTreatment } from "./tax";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const studio: WorkspaceSettingsInput = { companyName: "Studio", country: "NL", taxName: "VAT", defaultVatRate: "21", paymentTermDays: 30 };

async function signUp(settings: Partial<WorkspaceSettingsInput> = {}) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { ...studio, ...settings });
  return actor;
}

const amsterdam: NewClient = { name: "Grachten BV", street: "Herengracht 1", postalCode: "1015 BA", city: "Amsterdam", country: "NL" };

const render: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

async function draftIn(actor: Actor, currency: Currency, client: Partial<NewClient> = {}) {
  const { id: clientId } = await addClient(database, actor, { ...amsterdam, ...client, currency });
  const project = await addProject(database, actor, { clientId, name: "Website", hourlyRate: { amount: 12000, currency } });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2022-01-03", duration: "2:00" });
  return createDraftInvoice(database, actor, { clientId, from: "2022-01-01", to: "2022-01-31" });
}

describe("the VAT of an invoice in the national currency", () => {
  it("is fixed by finalising an NL invoice in dollars at the ECB rate of the invoice date", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");
    const ecb = fakeEcb([
      { date: "2022-02-09", perEuro: { USD: "1.08" } },
      { date: "2022-02-08", perEuro: { USD: "1.07" } },
    ]);

    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2022-02-09", ecb.fetchReferenceRates);

    const expected = {
      amount: { amount: 4667, currency: "EUR" },
      rate: { from: "USD", to: "EUR", date: "2022-02-09", source: "ecb", perEuro: { from: "1.08", to: "1" } },
    };
    expect(invoice.totals.vat[0]!.amount).toEqual({ amount: 5040, currency: "USD" });
    expect(invoice.nationalVat).toEqual(expected);
    expect((await getInvoice(database, actor, draft.id, "2022-03-01", unreachableEcb().fetchReferenceRates)).nationalVat).toEqual(expected);
  });

  it("is an estimate on a draft at the latest rate Huygen knows, also when the ECB cannot be reached", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");
    const ecb = fakeEcb([{ date: "2022-03-09", perEuro: { USD: "1.10" } }]);

    const opened = await getInvoice(database, actor, draft.id, "2022-03-10", ecb.fetchReferenceRates);
    const later = await changeDraftInvoice(database, actor, draft.id, { includesTimeSpecification: false }, "2022-03-14");
    const offline = await getInvoice(database, actor, draft.id, "2022-03-14", unreachableEcb().fetchReferenceRates);

    const estimate = {
      amount: { amount: 4582, currency: "EUR" },
      rate: { from: "USD", to: "EUR", date: "2022-03-09", source: "ecb", perEuro: { from: "1.10", to: "1" } },
    };
    expect(opened.nationalVat).toEqual(estimate);
    expect(later.nationalVat).toEqual(estimate);
    expect(offline.nationalVat).toEqual(estimate);
  });

  it("converts the euro VAT of a Swedish workspace to kronor", async () => {
    const actor = await signUp({ country: "SE", defaultVatRate: "25" });
    const draft = await draftIn(actor, "EUR", { city: "Stockholm", country: "SE", postalCode: "111 22" });
    const ecb = fakeEcb([{ date: "2022-04-13", perEuro: { SEK: "10.2551" } }]);

    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2022-04-13", ecb.fetchReferenceRates);

    expect(invoice.totals.vat[0]!.amount).toEqual({ amount: 6000, currency: "EUR" });
    expect(invoice.nationalVat).toEqual({
      amount: { amount: 61531, currency: "SEK" },
      rate: { from: "EUR", to: "SEK", date: "2022-04-13", source: "ecb", perEuro: { from: "1", to: "10.2551" } },
    });
  });

  const noConversion: [string, Partial<WorkspaceSettingsInput>, Currency, Partial<NewClient>][] = [
    ["under reverse charge", {}, "USD", { country: "BE", city: "Brussel", postalCode: "1000", vatNumber: "BE0123456749" }],
    ["outside the scope of VAT", {}, "USD", { country: "US", city: "Boston", postalCode: "02108" }],
    ["when exempt", {}, "USD", { fixedTaxTreatment: { kind: "exempt", reason: "Article 11" } as TaxTreatment }],
    ["in the national currency", {}, "EUR", {}],
    ["for a workspace outside the EU", { country: "GB", taxName: "VAT", defaultVatRate: "20" }, "USD", {}],
    ["for a workspace without a country", { country: null }, "USD", {}],
  ];

  it.each(noConversion)("is not stated %s", async (_, settings, currency, client) => {
    const actor = await signUp(settings);
    const draft = await draftIn(actor, currency, client);
    const ecb = fakeEcb([{ date: "2022-05-11", perEuro: { USD: "1.05" } }]);

    expect((await getInvoice(database, actor, draft.id, "2022-05-11", ecb.fetchReferenceRates)).nationalVat).toBeNull();
    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2022-05-11", unreachableEcb().fetchReferenceRates);
    expect(invoice.nationalVat).toBeNull();
  });

  it("is copied by a credit note from the invoice it credits, negated", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");
    const ecb = fakeEcb([{ date: "2022-06-08", perEuro: { USD: "1.0712" } }]);
    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2022-06-08", ecb.fetchReferenceRates);

    const creditNote = await creditInvoice(database, actor, invoice.id, render, "2022-07-20");

    expect(invoice.nationalVat!.amount).toEqual({ amount: 4705, currency: "EUR" });
    expect(creditNote.nationalVat).toEqual({ ...invoice.nationalVat, amount: { amount: -4705, currency: "EUR" } });
    expect((await getInvoice(database, actor, creditNote.id, "2022-07-20")).nationalVat).toEqual(creditNote.nationalVat);
  });

  it("refuses to finalise when no rate is known and the ECB cannot be reached", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");

    await expect(finaliseInvoice(database, actor, draft.id, render, "2021-08-11", unreachableEcb().fetchReferenceRates)).rejects.toThrow(
      NoExchangeRate,
    );
    expect((await getInvoice(database, actor, draft.id, "2021-08-11")).status).toBe("draft");
  });
});

describe("a rate entered by hand", () => {
  it("is asked for in the currencies of the conversion when no rate is known and the ECB cannot be reached", async () => {
    const actor = await signUp({ country: "SE", defaultVatRate: "25" });
    const draft = await draftIn(actor, "USD", { city: "Stockholm", country: "SE", postalCode: "111 22" });

    const refusal = finaliseInvoice(database, actor, draft.id, render, "2021-09-15", unreachableEcb().fetchReferenceRates);

    await expect(refusal).rejects.toThrow(NoExchangeRate);
    await expect(refusal).rejects.toMatchObject({ currencies: ["USD", "SEK"] });
  });

  it("is stored with source manual and the invoice date when no rate is known and the ECB cannot be reached", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");

    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2021-10-13", unreachableEcb().fetchReferenceRates, {
      USD: "1.16",
    });

    const expected = {
      amount: { amount: 4345, currency: "EUR" },
      rate: { from: "USD", to: "EUR", date: "2021-10-13", source: "manual", perEuro: { from: "1.16", to: "1" } },
    };
    expect(invoice.nationalVat).toEqual(expected);
    expect((await getInvoice(database, actor, draft.id, "2021-11-01")).nationalVat).toEqual(expected);
  });

  it("makes a cross rate from the euro rates of both currencies", async () => {
    const actor = await signUp({ country: "SE", defaultVatRate: "25" });
    const draft = await draftIn(actor, "USD", { city: "Stockholm", country: "SE", postalCode: "111 22" });

    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2021-09-15", unreachableEcb().fetchReferenceRates, {
      USD: "1.18",
      SEK: "10,20",
    });

    expect(invoice.totals.vat[0]!.amount).toEqual({ amount: 6000, currency: "USD" });
    expect(invoice.nationalVat).toEqual({
      amount: { amount: 51864, currency: "SEK" },
      rate: { from: "USD", to: "SEK", date: "2021-09-15", source: "manual", perEuro: { from: "1.18", to: "10.20" } },
    });
  });

  it("is used when the ECB answers but its history starts after the invoice date", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");
    const ecb = fakeEcb([{ date: "2021-12-01", perEuro: { USD: "1.13" } }]);

    await expect(finaliseInvoice(database, actor, draft.id, render, "2021-07-14", ecb.fetchReferenceRates)).rejects.toThrow(NoExchangeRate);
    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2021-07-14", ecb.fetchReferenceRates, { USD: "1.18" });

    expect(invoice.nationalVat!.rate).toEqual({ from: "USD", to: "EUR", date: "2021-07-14", source: "manual", perEuro: { from: "1.18", to: "1" } });
  });

  it("is not used when the ECB has a rate", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");
    const ecb = fakeEcb([{ date: "2022-08-10", perEuro: { USD: "1.03" } }]);

    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2022-08-10", ecb.fetchReferenceRates, { USD: "2" });

    expect(invoice.nationalVat!.rate).toMatchObject({ source: "ecb", perEuro: { from: "1.03", to: "1" } });
  });

  it("still asks when it lacks a currency of the conversion", async () => {
    const actor = await signUp({ country: "SE", defaultVatRate: "25" });
    const draft = await draftIn(actor, "USD", { city: "Stockholm", country: "SE", postalCode: "111 22" });

    await expect(
      finaliseInvoice(database, actor, draft.id, render, "2021-09-15", unreachableEcb().fetchReferenceRates, { USD: "1.18" }),
    ).rejects.toThrow(NoExchangeRate);
  });

  it.each(["0", "0,000", "-1.1", "abc", "1.1.6", ""])("is refused when it is %j, not a positive number", async (rate) => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");

    await expect(
      finaliseInvoice(database, actor, draft.id, render, "2021-10-13", unreachableEcb().fetchReferenceRates, { USD: rate }),
    ).rejects.toMatchObject({ fields: { manualRate: "Enter 1 EUR in USD as a positive number, such as 1.0914." } });
    expect((await getInvoice(database, actor, draft.id, "2021-10-13")).status).toBe("draft");
  });

  it("is refused when it makes the VAT in the national currency too large to store", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");

    await expect(
      finaliseInvoice(database, actor, draft.id, render, "2021-10-13", unreachableEcb().fetchReferenceRates, { USD: "0.0000001" }),
    ).rejects.toMatchObject({ fields: { manualRate: "At this rate the VAT in EUR is too large. Check the rate of 1 EUR." } });
    expect((await getInvoice(database, actor, draft.id, "2021-10-13")).status).toBe("draft");
  });

  it("is copied by a credit note of the invoice", async () => {
    const actor = await signUp();
    const draft = await draftIn(actor, "USD");
    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2021-10-13", unreachableEcb().fetchReferenceRates, {
      USD: "1.16",
    });

    const creditNote = await creditInvoice(database, actor, invoice.id, render, "2021-11-20");

    expect(creditNote.nationalVat).toEqual({ ...invoice.nationalVat, amount: { amount: -4345, currency: "EUR" } });
  });
});
