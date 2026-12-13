import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { renderInvoicePdf } from "../src/pdf/invoice-pdf";

type Document = Parameters<typeof renderInvoicePdf>[0];

interface Conversion {
  country: string;
  taxName: string;
  currency: string;
  vat: number;
  nationalVat: { amount: number; currency: string; perEuro: { from: string; to: string }; source?: string } | null;
}

function documentIn(language: string, { country, taxName, currency, vat, nationalVat }: Conversion, status = "finalised") {
  const money = (amount: number) => ({ amount, currency });
  return {
    invoice: {
      status,
      language,
      currency,
      number: "2026-0007",
      creditedInvoice: null,
      period: { from: "2026-11-01", to: "2026-11-30" },
      includesTimeSpecification: false,
      taxTreatment: { kind: "standard" },
      paymentTermDays: 30,
      datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2027-01-09" },
      taxName,
      taxMention: null,
      nationalVat: nationalVat && {
        amount: { amount: nationalVat.amount, currency: nationalVat.currency },
        rate: { from: currency, to: nationalVat.currency, date: "2026-12-09", source: nationalVat.source ?? "ecb", perEuro: nationalVat.perEuro },
      },
      lines: [
        {
          id: "l1",
          kind: "time",
          description: "Website",
          project: { id: "p", name: "Website" },
          task: null,
          original: null,
          rate: money(24000),
          minutes: 60,
          vatRate: 2100,
          taxCategory: "S",
          amount: money(24000),
          entries: [],
        },
      ],
      totals: {
        subtotal: money(24000),
        vat: [{ category: "S", rate: 2100, base: money(24000), amount: money(vat) }],
        total: money(24000 + vat),
      },
    },
    seller: { companyName: "Studio Huygens", country, iban: "NL91ABNA0417164300", bic: "ABNANL2A", companyRegistrationNumber: "12345678", legalName: "Studio Huygens" },
    client: { name: "Grachten BV", country: "NL" },
  } as unknown as Document;
}

async function textOf(document: Document) {
  const pdf = await getDocumentProxy(await renderInvoicePdf(document));
  return (await extractText(pdf, { mergePages: true })).text.replace(/[\s  ]+/g, " ");
}

const dollarsFromTheNetherlands = (taxName: string): Conversion => ({
  country: "NL",
  taxName,
  currency: "USD",
  vat: 5040,
  nationalVat: { amount: 4618, currency: "EUR", perEuro: { from: "1.0914", to: "1" } },
});

const expectations = {
  en: ["VAT in EUR at 1 EUR = 1.0914 USD, ECB reference rate of 9 Dec 2026", "€46.18"],
  nl: ["btw in EUR tegen 1 EUR = 1,0914 USD, referentiekoers van de ECB van 9 dec 2026", "€ 46,18"],
  de: ["USt. in EUR zum Kurs von 1 EUR = 1,0914 USD, Referenzkurs der EZB vom 9. Dez. 2026", "46,18 €"],
  fr: ["TVA en EUR au taux de 1 EUR = 1,0914 USD, taux de référence de la BCE du 9 déc. 2026", "46,18 €"],
};

const taxWords = { en: "VAT", nl: "btw", de: "USt.", fr: "TVA" };

describe("the VAT in the national currency on an invoice PDF", () => {
  it.each(Object.entries(expectations))("is a line under the totals with the rate, its source and its date in %s", async (language, expected) => {
    const text = await textOf(documentIn(language, dollarsFromTheNetherlands(taxWords[language as keyof typeof taxWords])));

    for (const part of expected) expect(text, part).toContain(part);
    expect(text).not.toMatch(/[–—]/);
  }, 30_000);

  it("states the euro VAT of a Swedish workspace in kronor", async () => {
    const text = await textOf(
      documentIn("en", {
        country: "SE",
        taxName: "VAT",
        currency: "EUR",
        vat: 6000,
        nationalVat: { amount: 61531, currency: "SEK", perEuro: { from: "1", to: "10.2551" } },
      }),
    );

    expect(text).toContain("VAT in SEK at 1 EUR = 10.2551 SEK, ECB reference rate of 9 Dec 2026 SEK 615.31");
  }, 30_000);

  it.each([
    ["en", "VAT in EUR at 1 EUR = 1.0914 USD, estimate at the ECB reference rate of 9 Dec 2026"],
    ["nl", "btw in EUR tegen 1 EUR = 1,0914 USD, schatting tegen de referentiekoers van de ECB van 9 dec 2026"],
    ["de", "USt. in EUR zum Kurs von 1 EUR = 1,0914 USD, Schätzung zum Referenzkurs der EZB vom 9. Dez. 2026"],
    ["fr", "TVA en EUR au taux de 1 EUR = 1,0914 USD, estimation au taux de référence de la BCE du 9 déc. 2026"],
  ])("is an estimate on a draft in %s", async (language, expected) => {
    const document = documentIn(language, dollarsFromTheNetherlands(taxWords[language as keyof typeof taxWords]), "draft");

    expect(await textOf(document)).toContain(expected);
  }, 30_000);

  it.each([
    ["en", "VAT in EUR at 1 EUR = 1.0914 USD, rate entered by hand for 9 Dec 2026"],
    ["nl", "btw in EUR tegen 1 EUR = 1,0914 USD, koers met de hand ingevoerd voor 9 dec 2026"],
    ["de", "USt. in EUR zum Kurs von 1 EUR = 1,0914 USD, von Hand eingegebener Kurs für den 9. Dez. 2026"],
    ["fr", "TVA en EUR au taux de 1 EUR = 1,0914 USD, taux saisi manuellement pour le 9 déc. 2026"],
  ])("says the rate was entered by hand in %s", async (language, expected) => {
    const conversion = dollarsFromTheNetherlands(taxWords[language as keyof typeof taxWords]);
    const document = documentIn(language, { ...conversion, nationalVat: { ...conversion.nationalVat!, source: "manual" } });

    expect(await textOf(document)).toContain(expected);
  }, 30_000);

  it.each([
    ["en", "VAT in SEK at 1 EUR = 1.0833 USD = 10.9875 SEK, ECB reference rate of 9 Dec 2026"],
    ["nl", "btw in SEK tegen 1 EUR = 1,0833 USD = 10,9875 SEK, referentiekoers van de ECB van 9 dec 2026"],
    ["de", "USt. in SEK zum Kurs von 1 EUR = 1,0833 USD = 10,9875 SEK, Referenzkurs der EZB vom 9. Dez. 2026"],
    ["fr", "TVA en SEK au taux de 1 EUR = 1,0833 USD = 10,9875 SEK, taux de référence de la BCE du 9 déc. 2026"],
  ])("states both euro rates of a cross rate in %s", async (language, expected) => {
    const document = documentIn(language, {
      country: "SE",
      taxName: taxWords[language as keyof typeof taxWords],
      currency: "USD",
      vat: 5040,
      nationalVat: { amount: 51120, currency: "SEK", perEuro: { from: "1.0833", to: "10.9875" } },
    });

    expect(await textOf(document)).toContain(expected);
  }, 30_000);

  it("states the rate with the digits the ECB published", async () => {
    const conversion = dollarsFromTheNetherlands("VAT");
    const text = await textOf(documentIn("nl", { ...conversion, nationalVat: { ...conversion.nationalVat!, perEuro: { from: "1.1650", to: "1" } } }));

    expect(text).toContain("1 EUR = 1,1650 USD");
  }, 30_000);

  it("has no such line when nothing is converted", async () => {
    const text = await textOf(documentIn("en", { ...dollarsFromTheNetherlands("VAT"), nationalVat: null }));

    expect(text).not.toContain("reference rate");
  }, 30_000);
});
