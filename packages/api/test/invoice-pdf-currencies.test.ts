import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { renderInvoicePdf } from "../src/pdf/invoice-pdf";

type Document = Parameters<typeof renderInvoicePdf>[0];

function documentIn(language: string, currency: string, amounts: { rate: number; amount: number; vat: number; total: number }) {
  const money = (amount: number) => ({ amount, currency });
  return {
    invoice: {
      status: "finalised",
      language,
      currency,
      number: "2026-0007",
      creditedInvoice: null,
      period: { from: "2026-11-01", to: "2026-11-30" },
      includesTimeSpecification: false,
      taxTreatment: { kind: "standard" },
      paymentTermDays: 30,
      datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2027-01-09" },
      taxName: "VAT",
      taxMention: null,
      lines: [
        {
          id: "l1",
          kind: "time",
          description: "Website",
          project: { id: "p", name: "Website" },
          task: null,
          original: null,
          rate: money(amounts.rate),
          minutes: 60,
          vatRate: 2100,
          taxCategory: "S",
          amount: money(amounts.amount),
          entries: [],
        },
      ],
      totals: {
        subtotal: money(amounts.amount),
        vat: [{ category: "S", rate: 2100, base: money(amounts.amount), amount: money(amounts.vat) }],
        total: money(amounts.total),
      },
    },
    seller: { companyName: "Studio Huygens", country: "NL", iban: "NL91ABNA0417164300", bic: "ABNANL2A", companyRegistrationNumber: "12345678", legalName: "Studio Huygens" },
    client: { name: "Boston Inc", country: "US" },
  } as unknown as Document;
}

async function textOf(document: Document) {
  const pdf = await getDocumentProxy(await renderInvoicePdf(document));
  return (await extractText(pdf, { mergePages: true })).text.replace(/[\s  ]+/g, " ");
}

const dollars = { rate: 1234550, amount: 1234550, vat: 259256, total: 1493806 };
const yen = { rate: 1500000, amount: 1500000, vat: 315000, total: 1815000 };

const expectations = {
  en: { USD: ["US$12,345.50", "Total US$14,938.06"], JPY: ["JP¥1,500,000", "Total JP¥1,815,000"] },
  nl: { USD: ["US$ 12.345,50", "Totaal US$ 14.938,06"], JPY: ["JP¥ 1.500.000", "Totaal JP¥ 1.815.000"] },
  de: { USD: ["12.345,50 USD", "Gesamt 14.938,06 USD"], JPY: ["1.500.000 JPY", "Gesamt 1.815.000 JPY"] },
  fr: { USD: ["12 345,50 $US", "Total 14 938,06 $US"], JPY: ["1 500 000 JPY", "Total 1 815 000 JPY"] },
};

describe("the amounts of an invoice PDF in another currency than the euro", () => {
  it.each(Object.entries(expectations))("are written in the currency and the notation of %s", async (language, expected) => {
    const inDollars = await textOf(documentIn(language, "USD", dollars));
    for (const part of expected.USD) expect(inDollars, part).toContain(part);
    expect(inDollars).not.toContain("€");

    const inYen = await textOf(documentIn(language, "JPY", yen));
    for (const part of expected.JPY) expect(inYen, part).toContain(part);
    expect(inYen).not.toMatch(/1[.,\s]500[.,\s]000[.,]00/);
  }, 30_000);
});
