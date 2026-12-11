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
  peppolIdentifier: null,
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
    client: { id: "client", name: "Acme B.V." },
    period: { from: "2026-11-01", to: "2026-11-30" },
    invoiceDate: "2026-12-10",
    dueDate: "2026-12-24",
    includesTimeSpecification: true,
    taxTreatment,
    lines: categorised,
    totals: totalsOf(categorised),
    creditNote: null,
    creditedInvoice: null,
  };
}

const withoutTax = (description: string) => [
  timeLine("a", description, 150, 12000, 30000, 0),
  manualLine("b", "Travel costs", 1000, 4550, 4550, 0),
];

describe("eInvoiceXml as Peppol BIS", () => {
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

  it("makes an invoice outside the scope of EU VAT without VAT numbers or rates, for a client without a Peppol identifier", async () => {
    const invoice = finalisedInvoice({ kind: "outside_scope" }, withoutTax("Consultancy"));

    await expect(eInvoiceXml({ invoice, seller, client: americanClient }, "peppol-bis-3")).toMatchFileSnapshot("./e-invoice-xml/outside-scope.xml");
  });

  it("makes an exempt invoice with the exemption reason, for a seller without a Peppol identifier or IBAN", async () => {
    const invoice = finalisedInvoice({ kind: "exempt", reason: "Medical care <article 11>" }, withoutTax("Training"));
    const withoutEndpoint = { ...seller, peppolIdentifier: null, iban: null, bic: null, contactName: null, contactPhone: null, contactEmail: null };

    await expect(eInvoiceXml({ invoice, seller: withoutEndpoint, client: dutchClient }, "peppol-bis-3")).toMatchFileSnapshot("./e-invoice-xml/exempt.xml");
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

const germanSeller: EInvoiceDocument["seller"] = { ...seller, country: "DE", vatNumber: "DE123456789", peppolIdentifier: null };

const germanClient: EInvoiceDocument["client"] = {
  ...dutchClient,
  name: "Muster GmbH",
  country: "DE",
  vatNumber: "DE987654321",
  peppolIdentifier: null,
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
