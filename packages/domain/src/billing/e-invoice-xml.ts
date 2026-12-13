import { eInvoiceFormats } from "@huygen/db";
import type { CreditNote, FinalisedInvoice, InvoiceLine, VatAmount } from "./invoice";
import { decimalOfMinorUnits } from "../currency";
import { quantityFromThousandths } from "./manual-line-values";
import { registrationIdentifierOf, type PeppolIdentifier } from "./peppol-identifier";
import type { TaxCategory, TaxTreatment } from "./tax";
import { taxMentionOf } from "./tax";
import { dictionaries, fill } from "./dictionary";
import type { Language } from "./language";
import { vatRateFromBasisPoints } from "./vat-rate";

export { eInvoiceFormats };

export type EInvoiceFormat = (typeof eInvoiceFormats)[number];

const formats = {
  "peppol-bis-3": {
    rulesVersion: "3.0.22",
    addressesByEmail: false,
    customizationId: "urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0",
  },
  "xrechnung-3": {
    rulesVersion: "3.0.2",
    addressesByEmail: true,
    customizationId: "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0",
  },
} as const satisfies Record<EInvoiceFormat, { rulesVersion: string; addressesByEmail: boolean; customizationId: string }>;

export function eInvoiceFormatOf(sellerCountry: string | null) {
  const format: EInvoiceFormat = sellerCountry === "DE" ? "xrechnung-3" : "peppol-bis-3";
  return { format, rulesVersion: formats[format].rulesVersion };
}

export interface EInvoiceSeller {
  companyName: string | null;
  legalName: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  vatNumber: string | null;
  companyRegistrationNumber: string | null;
  iban: string | null;
  bic: string | null;
  peppolIdentifier: PeppolIdentifier | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
}

export interface EInvoiceClient {
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  vatNumber: string | null;
  peppolIdentifier: PeppolIdentifier | null;
  buyerReference: string | null;
}

export interface EInvoiceDocument {
  invoice: FinalisedInvoice | CreditNote;
  seller: EInvoiceSeller;
  client: EInvoiceClient;
}

interface Element {
  name: string;
  attributes: Record<string, string>;
  content: string | Element[];
}

type Child = Element | null;

const namespaces = {
  "xmlns:cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  "xmlns:cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
};

const billingProfileId = "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0";
const creditTransfer = "30";
const instrumentNotDefined = "1";
const electronicMailScheme = "EM";
const minutesInAnHour = "60";

const exemptionCodeOf: Partial<Record<TaxCategory, string>> = { AE: "VATEX-EU-AE", O: "VATEX-EU-O" };

function isElement(child: Child): child is Element {
  return child !== null;
}

function element(name: string, content: string | Child[], attributes: Record<string, string> = {}): Element {
  return { name, attributes, content: typeof content === "string" ? content : content.filter(isElement) };
}

function optional(name: string, value: string | null) {
  return value === null || value === "" ? null : element(name, value);
}

function escaped(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function rendered({ name, attributes, content }: Element, depth: number): string {
  const indent = "  ".repeat(depth);
  const attributeText = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${escaped(value)}"`)
    .join("");
  if (typeof content === "string") return `${indent}<${name}${attributeText}>${escaped(content)}</${name}>`;
  const children = content.map((child) => rendered(child, depth + 1)).join("\n");
  return `${indent}<${name}${attributeText}>\n${children}\n${indent}</${name}>`;
}

function compact(value: string) {
  return value.replace(/[\s.]/g, "").toUpperCase();
}

const vatScheme = () => element("cac:TaxScheme", [element("cbc:ID", "VAT")]);

function percentOf(category: TaxCategory, rate: number) {
  return category === "O" ? null : element("cbc:Percent", vatRateFromBasisPoints(rate));
}

function endpointOf(identifier: PeppolIdentifier | null) {
  return identifier ? element("cbc:EndpointID", identifier.value, { schemeID: identifier.scheme }) : null;
}

function emailAddressOf(email: string | null): PeppolIdentifier | null {
  return email === null || email === "" ? null : { scheme: electronicMailScheme, value: email };
}

function postalAddressOf(address: { street: string | null; postalCode: string | null; city: string | null; country: string | null }) {
  return element("cac:PostalAddress", [
    optional("cbc:StreetName", address.street),
    optional("cbc:CityName", address.city),
    optional("cbc:PostalZone", address.postalCode),
    address.country === null ? null : element("cac:Country", [element("cbc:IdentificationCode", address.country)]),
  ]);
}

function partyTaxSchemeOf(vatNumber: string | null, treatment: TaxTreatment) {
  if (vatNumber === null || treatment.kind === "outside_scope") return null;
  return element("cac:PartyTaxScheme", [element("cbc:CompanyID", compact(vatNumber)), vatScheme()]);
}

function companyIdOf(seller: EInvoiceSeller) {
  const identifier = registrationIdentifierOf(seller);
  if (identifier === null) return optional("cbc:CompanyID", seller.companyRegistrationNumber);
  return element("cbc:CompanyID", identifier.value, { schemeID: identifier.scheme });
}

function sellerEndpointOf(seller: EInvoiceSeller, format: EInvoiceFormat) {
  if (seller.peppolIdentifier !== null || !formats[format].addressesByEmail) return seller.peppolIdentifier;
  return emailAddressOf(seller.contactEmail);
}

function sellerPartyOf(seller: EInvoiceSeller, treatment: TaxTreatment, format: EInvoiceFormat) {
  const registrationName = seller.legalName ?? seller.companyName;
  const contact = [
    optional("cbc:Name", seller.contactName),
    optional("cbc:Telephone", seller.contactPhone),
    optional("cbc:ElectronicMail", seller.contactEmail),
  ].filter(isElement);
  return element("cac:AccountingSupplierParty", [
    element("cac:Party", [
      endpointOf(sellerEndpointOf(seller, format)),
      seller.companyName === null ? null : element("cac:PartyName", [element("cbc:Name", seller.companyName)]),
      postalAddressOf(seller),
      partyTaxSchemeOf(seller.vatNumber, treatment),
      registrationName === null
        ? null
        : element("cac:PartyLegalEntity", [
            element("cbc:RegistrationName", registrationName),
            companyIdOf(seller),
          ]),
      contact.length === 0 ? null : element("cac:Contact", contact),
    ]),
  ]);
}

function clientPartyOf(client: EInvoiceClient, treatment: TaxTreatment) {
  return element("cac:AccountingCustomerParty", [
    element("cac:Party", [
      endpointOf(client.peppolIdentifier),
      element("cac:PartyName", [element("cbc:Name", client.name)]),
      postalAddressOf(client),
      partyTaxSchemeOf(client.vatNumber, treatment),
      element("cac:PartyLegalEntity", [element("cbc:RegistrationName", client.name)]),
    ]),
  ]);
}

const documentKinds = {
  invoice: { root: "Invoice", typeCode: "380", line: "cac:InvoiceLine", quantity: "cbc:InvoicedQuantity", sign: 1 },
  creditNote: { root: "CreditNote", typeCode: "381", line: "cac:CreditNoteLine", quantity: "cbc:CreditedQuantity", sign: -1 },
} as const;

type DocumentKind = (typeof documentKinds)[keyof typeof documentKinds];

function paymentMeansOf(seller: EInvoiceSeller, invoice: EInvoiceDocument["invoice"]) {
  if (invoice.status === "credit_note") return element("cac:PaymentMeans", [element("cbc:PaymentMeansCode", instrumentNotDefined)]);
  if (seller.iban === null) return null;
  return element("cac:PaymentMeans", [
    element("cbc:PaymentMeansCode", creditTransfer),
    element("cbc:PaymentID", invoice.number),
    element("cac:PayeeFinancialAccount", [
      element("cbc:ID", compact(seller.iban)),
      seller.bic === null ? null : element("cac:FinancialInstitutionBranch", [element("cbc:ID", seller.bic)]),
    ]),
  ]);
}

function creditNoteTermsOf(invoice: EInvoiceDocument["invoice"]) {
  if (invoice.creditedInvoice === null) return null;
  const { number, invoiceDate } = invoice.creditedInvoice;
  return element("cac:PaymentTerms", [element("cbc:Note", fill(dictionaries[invoice.language].creditsInvoiceOf, { number, date: invoiceDate }))]);
}

function exemptionReasonOf(treatment: TaxTreatment, language: Language, sellerCountry: string | null) {
  if (treatment.kind === "exempt") return treatment.reason;
  return taxMentionOf(treatment, language, sellerCountry);
}

function taxSubtotalOf(vat: VatAmount, sign: number, invoiceExemptionReason: string | null, currencyID: string) {
  const exemptionReason = vat.category === "S" || vat.category === "Z" ? null : invoiceExemptionReason;
  return element("cac:TaxSubtotal", [
    element("cbc:TaxableAmount", decimalOfMinorUnits(sign * vat.base.amount, currencyID), { currencyID }),
    element("cbc:TaxAmount", decimalOfMinorUnits(sign * vat.amount.amount, currencyID), { currencyID }),
    element("cac:TaxCategory", [
      element("cbc:ID", vat.category),
      percentOf(vat.category, vat.rate),
      optional("cbc:TaxExemptionReasonCode", exemptionCodeOf[vat.category] ?? null),
      optional("cbc:TaxExemptionReason", exemptionReason),
      vatScheme(),
    ]),
  ]);
}

function withThePriceNeverNegative(quantity: number, unitPrice: number) {
  return unitPrice < 0 ? { quantity: -quantity, price: -unitPrice } : { quantity, price: unitPrice };
}

function quantityAndPriceOf(line: InvoiceLine, sign: number) {
  if (line.kind === "time") {
    return { unitCode: "MIN", quantity: String(sign * line.minutes), price: line.rate.amount, baseQuantity: minutesInAnHour };
  }
  const { quantity, price } = withThePriceNeverNegative(sign * line.quantity, line.unitPrice.amount);
  return { unitCode: "C62", quantity: quantityFromThousandths(quantity), price, baseQuantity: null };
}

function lineOf(line: InvoiceLine, position: number, kind: DocumentKind, currencyID: string) {
  const { unitCode, quantity, price, baseQuantity } = quantityAndPriceOf(line, kind.sign);
  const { sign } = kind;
  return element(kind.line, [
    element("cbc:ID", String(position + 1)),
    element(kind.quantity, quantity, { unitCode }),
    element("cbc:LineExtensionAmount", decimalOfMinorUnits(sign * line.amount.amount, currencyID), { currencyID }),
    element("cac:Item", [
      element("cbc:Name", line.description),
      element("cac:ClassifiedTaxCategory", [element("cbc:ID", line.taxCategory), percentOf(line.taxCategory, line.vatRate), vatScheme()]),
    ]),
    element("cac:Price", [
      element("cbc:PriceAmount", decimalOfMinorUnits(price, currencyID), { currencyID }),
      baseQuantity === null ? null : element("cbc:BaseQuantity", baseQuantity, { unitCode }),
    ]),
  ]);
}

export function eInvoiceXml({ invoice, seller, client }: EInvoiceDocument, format: EInvoiceFormat) {
  const kind = invoice.status === "credit_note" ? documentKinds.creditNote : documentKinds.invoice;
  const { sign } = kind;
  const currencyID = invoice.currency;
  const { subtotal, vat, total } = invoice.totals;
  const { nationalVat } = invoice;
  const taxTotal = vat.reduce((sum, group) => sum + group.amount.amount, 0);
  const exemptionReason = exemptionReasonOf(invoice.taxTreatment, invoice.language, seller.country);
  const amount = (name: string, minorUnits: number) => element(name, decimalOfMinorUnits(sign * minorUnits, currencyID), { currencyID });
  const root = element(
    kind.root,
    [
      element("cbc:CustomizationID", formats[format].customizationId),
      element("cbc:ProfileID", billingProfileId),
      element("cbc:ID", invoice.number),
      element("cbc:IssueDate", invoice.invoiceDate),
      invoice.status === "credit_note" ? null : element("cbc:DueDate", invoice.dueDate),
      element(`cbc:${kind.root}TypeCode`, kind.typeCode),
      element("cbc:DocumentCurrencyCode", currencyID),
      nationalVat === null ? null : element("cbc:TaxCurrencyCode", nationalVat.amount.currency),
      element("cbc:BuyerReference", client.buyerReference ?? invoice.number),
      element("cac:InvoicePeriod", [element("cbc:StartDate", invoice.period.from), element("cbc:EndDate", invoice.period.to)]),
      invoice.creditedInvoice === null
        ? null
        : element("cac:BillingReference", [
            element("cac:InvoiceDocumentReference", [
              element("cbc:ID", invoice.creditedInvoice.number),
              element("cbc:IssueDate", invoice.creditedInvoice.invoiceDate),
            ]),
          ]),
      sellerPartyOf(seller, invoice.taxTreatment, format),
      clientPartyOf(client, invoice.taxTreatment),
      paymentMeansOf(seller, invoice),
      creditNoteTermsOf(invoice),
      element("cac:TaxTotal", [
        amount("cbc:TaxAmount", taxTotal),
        ...vat.map((group) => taxSubtotalOf(group, sign, exemptionReason, currencyID)),
      ]),
      nationalVat === null
        ? null
        : element("cac:TaxTotal", [
            element("cbc:TaxAmount", decimalOfMinorUnits(sign * nationalVat.amount.amount, nationalVat.amount.currency), {
              currencyID: nationalVat.amount.currency,
            }),
          ]),
      element("cac:LegalMonetaryTotal", [
        amount("cbc:LineExtensionAmount", subtotal.amount),
        amount("cbc:TaxExclusiveAmount", subtotal.amount),
        amount("cbc:TaxInclusiveAmount", total.amount),
        amount("cbc:PayableAmount", total.amount),
      ]),
      ...invoice.lines.map((line, position) => lineOf(line, position, kind, currencyID)),
    ],
    { xmlns: `urn:oasis:names:specification:ubl:schema:xsd:${kind.root}-2`, ...namespaces },
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n${rendered(root, 0)}\n`;
}
