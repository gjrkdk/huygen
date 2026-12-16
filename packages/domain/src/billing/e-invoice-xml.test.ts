import { describe, expect, it } from "vitest";
import { creditNoteOf, totalsOf, type FinalisedInvoice, type Identified, type IdentifiedLine } from "./invoice";
import { eInvoiceFormatOf, eInvoiceXml, type EInvoiceDocument } from "./e-invoice-xml";
import { taxCategoryOf, type TaxTreatment } from "./tax";

const seller: EInvoiceDocument["seller"] = {
  companyName: "Studio",
  legalName: "Studio B.V.",
  street: "Herengracht 2",
  postalCode: "1015 BA",
  city: "Amsterdam",
  country: "NL",
  vatNumber: "NL123456789B01",
  companyRegistrationNumber: "12345678",
  iban: "NL91ABNA0417164300",
  bic: "ABNANL2A",
  peppolIdentifier: { scheme: "0106", value: "12345678" },
  contactName: "Sam de Vries",
  contactPhone: "+31 20 123 4567",
  contactEmail: "billing@studio.example",
};

const dutchClient: EInvoiceDocument["client"] = {
  name: "Acme B.V.",
  street: "Keizersgracht 1",
  postalCode: "1015 CJ",
  city: "Amsterdam",
  country: "NL",
  vatNumber: "NL987654321B01",
  peppolIdentifier: { scheme: "9944", value: "NL987654321B01" },
  buyerReference: null,
};

const belgianClient: EInvoiceDocument["client"] = {
  name: "Brasserie & Co",
  street: "Grote Markt 1",
  postalCode: "1000",
  city: "Brussel",
  country: "BE",
  vatNumber: "BE0123456749",
  peppolIdentifier: { scheme: "0208", value: "0123456749" },
  buyerReference: "PO-2026-118",
};

const americanClient: EInvoiceDocument["client"] = {
  name: "Initech Inc.",
  street: "1 Main Street",
  postalCode: "94016",
  city: "San Francisco",
  country: "US",
  vatNumber: null,
  peppolIdentifier: { scheme: "0060", value: "123456789" },
  buyerReference: null,
};

type UncategorisedLine = IdentifiedLine extends infer Line ? (Line extends unknown ? Omit<Line, "taxCategory"> : never) : never;

const euros = (amount: number) => ({ amount, currency: "EUR" as const });

function timeLine(id: string, description: string, minutes: number, rate: number, amount: number, vatRate: number): UncategorisedLine {
  return {
    id,
    kind: "time",
    description,
    project: { id: `project-${id}`, name: description },
    task: null,
    minutes,
    rate: euros(rate),
    original: null,
    entries: [],
    amount: euros(amount),
    vatRate,
  };
}

function manualLine(id: string, description: string, quantity: number, unitPrice: number, amount: number, vatRate: number): UncategorisedLine {
  return { id, kind: "manual", description, quantity, unitPrice: euros(unitPrice), amount: euros(amount), vatRate };
}

function finalisedInvoice(taxTreatment: TaxTreatment, lines: UncategorisedLine[]): Identified<FinalisedInvoice> {
  const categorised = lines.map((line) => ({ ...line, taxCategory: taxCategoryOf(taxTreatment, line.vatRate) }) as IdentifiedLine);
  return {
    id: "6f1c1c1e-0000-4000-8000-000000000001",
    status: "finalised",
    number: "2026-0007",
    taxName: "VAT",
    nationalVat: null,
    client: { id: "client", name: "Acme B.V." },
    period: { from: "2026-11-01", to: "2026-11-30" },
    invoiceDate: "2026-12-10",
    dueDate: "2026-12-24",
    includesTimeSpecification: true,
    includesPeople: false,
    taxTreatment,
    language: "en",
    lines: categorised,
    currency: "EUR",
    totals: totalsOf(categorised, "EUR"),
    creditNote: null,
    creditedInvoice: null,
  };
}

const withoutTax = (description: string) => [
  timeLine("a", description, 150, 12000, 30000, 0),
  manualLine("b", "Travel costs", 1000, 4550, 4550, 0),
];

describe("eInvoiceXml as Peppol BIS", () => {
  it("writes the amounts of an invoice in yen without decimals", () => {
    const inEuros = finalisedInvoice({ kind: "outside_scope" }, [timeLine("a", "App", 90, 15000, 22500, 0)]);
    const inYen = (money: { amount: number }) => ({ amount: money.amount, currency: "JPY" as const });
    const lines = inEuros.lines.map((line) => (line.kind === "time" ? { ...line, rate: inYen(line.rate), amount: inYen(line.amount) } : line));
    const invoice = { ...inEuros, currency: "JPY" as const, lines, totals: totalsOf(lines, "JPY") };

    const xml = eInvoiceXml({ invoice, seller, client: americanClient }, "peppol-bis-3");

    expect(xml).toContain('<cbc:DocumentCurrencyCode>JPY</cbc:DocumentCurrencyCode>');
    expect(xml).toContain('<cbc:PriceAmount currencyID="JPY">15000</cbc:PriceAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="JPY">22500</cbc:PayableAmount>');
  });

  it("makes a standard invoice with lines at several rates, a zero rated line and a discount", async () => {
    const invoice = finalisedInvoice({ kind: "standard" }, [
      timeLine("a", "Website", 90, 9550, 14325, 2100),
      manualLine("b", "Printed manuals", 2000, 1250, 2500, 900),
      manualLine("c", "Loyalty discount", 1000, -1000, -1000, 2100),
      manualLine("d", "Books", 1500, 3333, 5000, 0),
    ]);

    await expect(eInvoiceXml({ invoice, seller, client: dutchClient }, "peppol-bis-3")).toMatchFileSnapshot("./e-invoice-xml/standard-mixed-rates.xml");
  });

  it("makes a reverse charge invoice with the client's buyer reference", async () => {
    const invoice = finalisedInvoice({ kind: "reverse_charge" }, withoutTax("Consultancy"));

    await expect(eInvoiceXml({ invoice, seller, client: belgianClient }, "peppol-bis-3")).toMatchFileSnapshot("./e-invoice-xml/reverse-charge.xml");
  });

  it("makes an invoice outside the scope of EU VAT without VAT numbers or rates", async () => {
    const invoice = finalisedInvoice({ kind: "outside_scope" }, withoutTax("Consultancy"));

    await expect(eInvoiceXml({ invoice, seller, client: americanClient }, "peppol-bis-3")).toMatchFileSnapshot("./e-invoice-xml/outside-scope.xml");
  });

  it("makes an exempt invoice with the exemption reason, for a seller without BIC or contact", async () => {
    const invoice = finalisedInvoice({ kind: "exempt", reason: "Medical care <article 11>" }, withoutTax("Training"));
    const withoutContact = { ...seller, bic: null, contactName: null, contactPhone: null, contactEmail: null };

    await expect(eInvoiceXml({ invoice, seller: withoutContact, client: dutchClient }, "peppol-bis-3")).toMatchFileSnapshot("./e-invoice-xml/exempt.xml");
  });

  it("makes a credit note with positive amounts that references the invoice it credits", async () => {
    const invoice = finalisedInvoice({ kind: "standard" }, [
      timeLine("a", "Website", 90, 9550, 14325, 2100),
      manualLine("c", "Loyalty discount", 1000, -1000, -1000, 2100),
    ]);
    const creditNote = { ...creditNoteOf(invoice, "2026-0008", "2026-12-15"), id: "6f1c1c1e-0000-4000-8000-000000000002" };

    await expect(eInvoiceXml({ invoice: creditNote, seller, client: belgianClient }, "peppol-bis-3")).toMatchFileSnapshot("./e-invoice-xml/credit-note.xml");
  });
});

describe("eInvoiceXml with VAT in the national currency", () => {
  const converted = (invoice: Identified<FinalisedInvoice>) => ({
    ...invoice,
    currency: "USD" as const,
    nationalVat: { amount: { amount: 18400, currency: "EUR" as const }, rate: { source: "ecb", date: "2026-12-10", fromPerEuro: 1, toPerEuro: 1.08 } },
  });

  it("states the VAT accounting currency and the converted VAT total next to the document currency", () => {
    const invoice = converted(finalisedInvoice({ kind: "standard" }, [timeLine("a", "Website", 90, 9550, 14325, 2100)]));

    const xml = eInvoiceXml({ invoice: invoice as never, seller, client: dutchClient }, "peppol-bis-3");

    expect(xml).toContain("<cbc:DocumentCurrencyCode>USD</cbc:DocumentCurrencyCode>\n  <cbc:TaxCurrencyCode>EUR</cbc:TaxCurrencyCode>");
    expect(xml).toContain('<cac:TaxTotal>\n    <cbc:TaxAmount currencyID="EUR">184.00</cbc:TaxAmount>\n  </cac:TaxTotal>');
  });

  it("states the converted VAT of a credit note as a positive amount", () => {
    const invoice = converted(finalisedInvoice({ kind: "standard" }, [timeLine("a", "Website", 90, 9550, 14325, 2100)]));
    const creditNote = { ...creditNoteOf(invoice as never, "2026-0008", "2026-12-15"), id: "6f1c1c1e-0000-4000-8000-000000000002" };

    const xml = eInvoiceXml({ invoice: creditNote, seller, client: dutchClient }, "peppol-bis-3");

    expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">184.00</cbc:TaxAmount>');
  });

  it("has no VAT accounting currency without a conversion", () => {
    const invoice = finalisedInvoice({ kind: "standard" }, [timeLine("a", "Website", 90, 9550, 14325, 2100)]);

    const xml = eInvoiceXml({ invoice, seller, client: dutchClient }, "peppol-bis-3");

    expect(xml).not.toContain("TaxCurrencyCode");
    expect(xml.match(/<cac:TaxTotal>/g)).toHaveLength(1);
  });
});

describe("eInvoiceXml in the invoice language", () => {
  it.each(["nl", "de", "fr"] as const)("writes the reverse charge reason in %s, with the same code", async (language) => {
    const invoice = { ...finalisedInvoice({ kind: "reverse_charge" }, withoutTax("Consultancy")), language };

    await expect(eInvoiceXml({ invoice, seller, client: belgianClient }, "peppol-bis-3")).toMatchFileSnapshot(`./e-invoice-xml/reverse-charge-${language}.xml`);
  });

  it.each(["nl", "de", "fr"] as const)("writes the outside the scope reason in %s, with the same code", async (language) => {
    const invoice = { ...finalisedInvoice({ kind: "outside_scope" }, withoutTax("Consultancy")), language };

    await expect(eInvoiceXml({ invoice, seller, client: americanClient }, "peppol-bis-3")).toMatchFileSnapshot(`./e-invoice-xml/outside-scope-${language}.xml`);
  });

  it("writes the French outside the scope reason without French law for a workspace outside France", () => {
    const invoice = { ...finalisedInvoice({ kind: "outside_scope" }, withoutTax("Consultancy")), language: "fr" as const };

    expect(eInvoiceXml({ invoice, seller, client: americanClient }, "peppol-bis-3")).toContain(
      "<cbc:TaxExemptionReason>Hors du champ d'application de la TVA</cbc:TaxExemptionReason>",
    );
  });

  it("writes the French outside the scope reason citing French law for a workspace in France", () => {
    const invoice = { ...finalisedInvoice({ kind: "outside_scope" }, withoutTax("Consultancy")), language: "fr" as const };
    const frenchSeller = { ...seller, country: "FR", vatNumber: "FR40303265045", peppolIdentifier: null };

    expect(eInvoiceXml({ invoice, seller: frenchSeller, client: americanClient }, "peppol-bis-3")).toContain(
      "<cbc:TaxExemptionReason>TVA non applicable, art. 259-1 du CGI</cbc:TaxExemptionReason>",
    );
  });

  it("keeps the user's exempt reason untranslated", async () => {
    const invoice = { ...finalisedInvoice({ kind: "exempt", reason: "Medical care" }, withoutTax("Training")), language: "de" as const };
    const xml = eInvoiceXml({ invoice, seller, client: dutchClient }, "peppol-bis-3");

    expect(xml).toContain("<cbc:TaxExemptionReason>Medical care</cbc:TaxExemptionReason>");
    await expect(xml).toMatchFileSnapshot("./e-invoice-xml/exempt-de.xml");
  });

  it("writes the note of a credit note in French", async () => {
    const invoice = { ...finalisedInvoice({ kind: "standard" }, [timeLine("a", "Website", 90, 9550, 14325, 2100)]), language: "fr" as const };
    const creditNote = { ...creditNoteOf(invoice, "2026-0008", "2026-12-15"), id: "6f1c1c1e-0000-4000-8000-000000000002" };
    const xml = eInvoiceXml({ invoice: creditNote, seller, client: belgianClient }, "peppol-bis-3");

    expect(xml).toContain("<cbc:Note>Avoir sur la facture 2026-0007 du 2026-12-10</cbc:Note>");
    await expect(xml).toMatchFileSnapshot("./e-invoice-xml/credit-note-fr.xml");
  });
});

const germanSeller: EInvoiceDocument["seller"] = { ...seller, country: "DE", vatNumber: "DE123456789", peppolIdentifier: null };

const germanClient: EInvoiceDocument["client"] = {
  ...dutchClient,
  name: "Muster GmbH",
  country: "DE",
  vatNumber: "DE987654321",
  peppolIdentifier: { scheme: "9930", value: "DE987654321" },
  buyerReference: "04011000-12345-34",
};

describe("eInvoiceFormatOf", () => {
  it("is XRechnung for a seller in Germany and Peppol BIS elsewhere", () => {
    expect(eInvoiceFormatOf("DE")).toEqual({ format: "xrechnung-3", rulesVersion: "3.0.2" });
    expect(eInvoiceFormatOf("NL")).toEqual({ format: "peppol-bis-3", rulesVersion: "3.0.22" });
    expect(eInvoiceFormatOf(null)).toEqual({ format: "peppol-bis-3", rulesVersion: "3.0.22" });
  });
});

describe("eInvoiceXml as XRechnung", () => {
  it("makes an invoice with the XRechnung customization id and the seller contact", async () => {
    const invoice = finalisedInvoice({ kind: "standard" }, [timeLine("a", "Website", 90, 9550, 14325, 1900)]);

    await expect(eInvoiceXml({ invoice, seller: germanSeller, client: germanClient }, "xrechnung-3")).toMatchFileSnapshot(
      "./e-invoice-xml/xrechnung-invoice.xml",
    );
  });

  it("makes a credit note", async () => {
    const invoice = finalisedInvoice({ kind: "standard" }, [timeLine("a", "Website", 90, 9550, 14325, 1900)]);
    const creditNote = { ...creditNoteOf(invoice, "2026-0008", "2026-12-15"), id: "6f1c1c1e-0000-4000-8000-000000000002" };

    await expect(eInvoiceXml({ invoice: creditNote, seller: germanSeller, client: germanClient }, "xrechnung-3")).toMatchFileSnapshot(
      "./e-invoice-xml/xrechnung-credit-note.xml",
    );
  });
});

describe("eInvoiceXml parties", () => {
  const invoice = finalisedInvoice({ kind: "standard" }, [timeLine("a", "Website", 90, 9550, 14325, 2100)]);

  it("names the scheme of a Dutch chamber of commerce number and a Belgian enterprise number", () => {
    const belgianSeller = { ...seller, country: "BE", vatNumber: "BE0123456749", companyRegistrationNumber: "0123.456.749" };

    expect(eInvoiceXml({ invoice, seller, client: dutchClient }, "peppol-bis-3")).toContain('<cbc:CompanyID schemeID="0106">12345678</cbc:CompanyID>');
    expect(eInvoiceXml({ invoice, seller: belgianSeller, client: dutchClient }, "peppol-bis-3")).toContain(
      '<cbc:CompanyID schemeID="0208">0123456749</cbc:CompanyID>',
    );
  });

  it("addresses an XRechnung seller without a Peppol identifier by its contact e-mail, which Peppol BIS does not allow", () => {
    const withoutIdentifier = { ...seller, peppolIdentifier: null };
    const byEmail = '<cbc:EndpointID schemeID="EM">billing@studio.example</cbc:EndpointID>';

    expect(eInvoiceXml({ invoice, seller: withoutIdentifier, client: dutchClient }, "xrechnung-3")).toContain(byEmail);
    expect(eInvoiceXml({ invoice, seller: withoutIdentifier, client: dutchClient }, "peppol-bis-3")).not.toContain(byEmail);
  });

  it("leaves out the electronic address of a party without one", () => {
    const withoutAddress = { ...seller, peppolIdentifier: null, contactEmail: null };
    const clientWithoutAddress = { ...dutchClient, peppolIdentifier: null };

    expect(eInvoiceXml({ invoice, seller: withoutAddress, client: clientWithoutAddress }, "xrechnung-3")).not.toContain("<cbc:EndpointID");
  });

  it("leaves the payment means out of an invoice of a seller without an IBAN", () => {
    expect(eInvoiceXml({ invoice, seller: { ...seller, iban: null }, client: dutchClient }, "peppol-bis-3")).not.toContain("<cac:PaymentMeans>");
  });

  it("gives a credit note payment means without the seller's account, which the refund does not go to", () => {
    const creditNote = { ...creditNoteOf(invoice, "2026-0008", "2026-12-15"), id: "6f1c1c1e-0000-4000-8000-000000000002" };
    const xml = eInvoiceXml({ invoice: creditNote, seller, client: dutchClient }, "xrechnung-3");

    expect(xml).toContain("<cac:PaymentMeans>\n    <cbc:PaymentMeansCode>1</cbc:PaymentMeansCode>\n  </cac:PaymentMeans>");
    expect(xml).not.toContain("NL91ABNA0417164300");
  });

  it("leaves the scheme out of a registration number it does not know", () => {
    const germanRegistration = { ...seller, country: "DE", companyRegistrationNumber: "HRB 12345" };

    expect(eInvoiceXml({ invoice, seller: germanRegistration, client: dutchClient }, "xrechnung-3")).toContain("<cbc:CompanyID>HRB 12345</cbc:CompanyID>");
  });
});
