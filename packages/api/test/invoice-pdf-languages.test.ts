import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { renderInvoicePdf } from "../src/pdf/invoice-pdf";

type Document = Parameters<typeof renderInvoicePdf>[0];

const euros = (amount: number) => ({ amount, currency: "EUR" });

function documentIn(language: string, status: "finalised" | "credit_note" | "draft" = "finalised") {
  return {
    invoice: {
      status,
      language,
      number: "2026-0007",
      creditedInvoice: { number: "2026-0003", invoiceDate: "2026-11-02" },
      period: { from: "2026-11-01", to: "2026-11-30" },
      includesTimeSpecification: true,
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
          rate: euros(9550),
          minutes: 150,
          vatRate: 2100,
          taxCategory: "S",
          amount: euros(2387500),
          entries: [{ id: "e1", date: "2026-11-03", note: "Kick-off", invoicedMinutes: 150 }],
        },
        {
          id: "l2",
          kind: "manual",
          description: "Manual",
          quantity: 1500,
          unitPrice: euros(123456),
          vatRate: 600,
          taxCategory: "S",
          amount: euros(185184),
        },
      ],
      totals: {
        subtotal: euros(2572684),
        vat: [{ category: "S", rate: 2100, base: euros(2387500), amount: euros(501375) }],
        total: euros(3074059),
      },
    },
    seller: { companyName: "Studio Huygens", country: "NL", iban: "NL91ABNA0417164300", bic: "ABNANL2A", companyRegistrationNumber: "12345678", legalName: "Studio Huygens" },
    client: { name: "Acme", country: "DE" },
  } as unknown as Document;
}

async function textOf(document: Document) {
  const pdf = await getDocumentProxy(await renderInvoicePdf(document));
  return (await extractText(pdf, { mergePages: true })).text.replace(/[\s\u00a0\u202f]+/g, " ").replace(/(\d)- (\d)/g, "$1-$2");
}

const expectations = {
  en: ["INVOICE", "Bill to", "Invoice number 2026-0007", "Invoice date 10 Dec 2026", "Due date 9 Jan 2027", "1 Nov 2026 to 30 Nov 2026", "Description Quantity Price VAT Amount", "€95.50", "€23,875.00", "Subtotal €25,726.84", "VAT 21% over €23,875.00", "Please pay within 30 days, by 9 Jan 2027, quoting invoice number 2026-0007.", "Payment details", "Time specification", "2:30 h", "Germany", "Total €30,740.59"],
  nl: ["FACTUUR", "Factuur aan", "Factuurnummer 2026-0007", "Factuurdatum 10 dec 2026", "Vervaldatum 9 jan 2027", "1 nov 2026 tot 30 nov 2026", "Omschrijving Aantal Prijs VAT Bedrag", "€ 95,50", "€ 23.875,00", "Subtotaal € 25.726,84", "VAT 21% over € 23.875,00", "Gelieve binnen 30 dagen, uiterlijk 9 jan 2027, te betalen, onder vermelding van factuurnummer 2026-0007.", "Betaalgegevens", "Tijdspecificatie", "2:30 u", "Duitsland", "Totaal € 30.740,59"],
  de: ["RECHNUNG", "Rechnungsempfänger", "Rechnungsnummer 2026-0007", "Rechnungsdatum 10. Dez. 2026", "Fälligkeitsdatum 9. Jan. 2027", "1. Nov. 2026 bis 30. Nov. 2026", "Beschreibung Menge Preis VAT Betrag", "95,50 €", "23.875,00 €", "Zwischensumme 25.726,84 €", "VAT 21% auf 23.875,00 €", "Bitte zahlen Sie innerhalb von 30 Tagen, bis zum 9. Jan. 2027, unter Angabe der Rechnungsnummer 2026-0007.", "Zahlungsdetails", "Zeitaufstellung", "2:30 Std.", "Deutschland", "Gesamt 30.740,59 €"],
  fr: ["FACTURE", "Facturé à", "Numéro de facture 2026-0007", "Date de facture 10 déc. 2026", "Date d'échéance 9 janv. 2027", "1 nov. 2026 au 30 nov. 2026", "Description Quantité Prix VAT Montant", "95,50 €", "23 875,00 €", "Sous-total 25 726,84 €", "VAT 21% sur 23 875,00 €", "Merci de payer dans un délai de 30 jours, avant le 9 janv. 2027, en indiquant le numéro de facture 2026-0007.", "Coordonnées de paiement", "Détail des heures", "2:30 h", "Allemagne", "Total 30 740,59 €"],
};

describe("the invoice PDF in each language", () => {
  it.each(Object.entries(expectations))("writes labels, dates and amounts in %s", async (language, expected) => {
    const text = await textOf(documentIn(language));
    for (const part of expected) expect(text, part).toContain(part);
    expect(text).not.toMatch(/[–—]/);
  }, 30_000);

  it.each([["en", "1500.5"], ["nl", "1500,5"], ["de", "1500,5"], ["fr", "1500,5"]])(
    "writes a manual quantity of 1500.5 in %s without grouping and with the decimal separator of the language",
    async (language, expected) => {
      const document = documentIn(language);
      const lines = document.invoice.lines.map((line) => (line.kind === "manual" ? { ...line, quantity: 1_500_500 } : line));
      const text = await textOf({ ...document, invoice: { ...document.invoice, lines } } as Document);
      expect(text).toContain(` ${expected} `);
    },
    30_000,
  );

  it("writes a credit note in its language", async () => {
    const text = await textOf(documentIn("de", "credit_note"));
    for (const part of ["RECHNUNGSKORREKTUR", "Nummer der Rechnungskorrektur 2026-0007", "Datum der Rechnungskorrektur 10. Dez. 2026", "Rechnungskorrektur zu Rechnung 2026-0003", "Diese Rechnungskorrektur storniert Rechnung 2026-0003 vom 2. Nov. 2026 vollständig."]) {
      expect(text, part).toContain(part);
    }
    expect(text).not.toMatch(/gutschrift/i);
  }, 30_000);

  it.each([
    ["en", "VAT NL123456789B01", "VAT DE123456789"],
    ["nl", "Btw-nummer NL123456789B01", "Btw-nummer DE123456789"],
    ["de", "USt-IdNr. NL123456789B01", "USt-IdNr. DE123456789"],
    ["fr", "N° TVA NL123456789B01", "N° TVA DE123456789"],
  ])("labels the seller's and the client's VAT number in %s", async (language, seller, client) => {
    const document = documentIn(language);
    const text = await textOf({
      ...document,
      seller: { ...document.seller, vatNumber: "NL123456789B01" },
      client: { ...document.client, vatNumber: "DE123456789" },
    } as Document);
    expect(text).toContain(seller);
    expect(text).toContain(client);
  }, 30_000);

  it.each([["en", "DRAFT"], ["nl", "CONCEPT"], ["de", "ENTWURF"], ["fr", "BROUILLON"]])("marks a draft in %s", async (language, mark) => {
    expect(await textOf(documentIn(language, "draft"))).toContain(mark);
  }, 30_000);
});
