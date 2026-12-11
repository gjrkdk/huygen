import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recommandTransport } from "../src/recommand";

const apiKey = process.env.RECOMMAND_API_KEY;
const apiSecret = process.env.RECOMMAND_API_SECRET;
const baseUrl = process.env.RECOMMAND_URL || "https://app.recommand.eu";
const verifiedCompanyId = process.env.RECOMMAND_VERIFIED_COMPANY_ID;
const recommandItself = { scheme: "0208", value: "1012081766" };

function sandbox() {
  const authorization = `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString("base64")}`;
  return async <T>(method: string, path: string): Promise<T> => {
    const response = await fetch(`${baseUrl}/api/v1${path}`, { method, headers: { authorization } });
    return (await response.json()) as T;
  };
}

function invoiceFrom(sender: { scheme: string; identifier: string }, number: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>${number}</cbc:ID>
  <cbc:IssueDate>2026-12-11</cbc:IssueDate>
  <cbc:DueDate>2027-01-10</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>${number}</cbc:BuyerReference>
  <cac:AccountingSupplierParty><cac:Party>
    <cbc:EndpointID schemeID="${sender.scheme}">${sender.identifier}</cbc:EndpointID>
    <cac:PostalAddress><cbc:StreetName>Veldstraat 1</cbc:StreetName><cbc:CityName>Gent</cbc:CityName><cbc:PostalZone>9000</cbc:PostalZone><cac:Country><cbc:IdentificationCode>BE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyLegalEntity><cbc:RegistrationName>Huygen contract test</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cbc:EndpointID schemeID="${recommandItself.scheme}">${recommandItself.value}</cbc:EndpointID>
    <cac:PostalAddress><cbc:StreetName>Kortrijksesteenweg 1092</cbc:StreetName><cbc:CityName>Gent</cbc:CityName><cbc:PostalZone>9051</cbc:PostalZone><cac:Country><cbc:IdentificationCode>BE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyTaxScheme><cbc:CompanyID>BE1012081766</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    <cac:PartyLegalEntity><cbc:RegistrationName>Recommand BV</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>BE68539007547034</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">21.00</cbc:TaxAmount>
    <cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">100.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">21.00</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>21</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">121.00</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="EUR">121.00</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="HUR">1</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Consulting</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>21</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>
`;
}

describe.skipIf(!apiKey || !apiSecret)("Recommand sandbox contract", () => {
  const transport = recommandTransport({ apiKey: apiKey!, apiSecret: apiSecret!, baseUrl });
  const call = sandbox();
  const created: string[] = [];

  afterAll(async () => {
    for (const companyId of created) await call("DELETE", `/companies/${companyId}`).catch(() => undefined);
  });

  beforeAll(async () => {
    const { playground } = await call<{ playground?: { isPlayground: boolean } }>("GET", "/playgrounds/current");
    if (playground?.isPlayground !== true) throw new Error("The Recommand contract test runs only against a playground team.");
  });

  it("looks up a participant that is on Peppol and one that is not", async () => {
    expect(await transport.lookUpParticipant(recommandItself)).toEqual({ canReceive: true });
    expect(await transport.lookUpParticipant({ scheme: "0088", value: "9999999999999" })).toEqual({ canReceive: false });
  });

  it("registers a sender to send only, pending its verification, with its Peppol identifier", async () => {
    const registered = await transport.registerSender({
      name: `Huygen contract test ${randomUUID().slice(0, 8)}`,
      street: "Damrak 1",
      postalCode: "1012 LG",
      city: "Amsterdam",
      country: "NL",
      vatNumber: null,
      companyRegistrationNumber: "12345678",
      peppolIdentifier: { scheme: "0106", value: "12345678" },
    });
    created.push(registered.companyId);

    expect(registered).toEqual({ companyId: expect.stringMatching(/^c_/), status: "pending", verificationUrl: expect.stringMatching(/^https:\/\//) });
    const { company } = await call<{ company: { isSmpRecipient: boolean; isVerified: boolean } }>("GET", `/companies/${registered.companyId}`);
    expect(company).toMatchObject({ isSmpRecipient: false, isVerified: false });
    const { identifiers } = await call<{ identifiers: { scheme: string; identifier: string }[] }>("GET", `/companies/${registered.companyId}/identifiers`);
    expect(identifiers).toContainEqual(expect.objectContaining({ scheme: "0106", identifier: "12345678" }));
    expect(await transport.readVerification(registered.companyId)).toEqual({
      status: "pending",
      verificationUrl: expect.stringMatching(/^https:\/\//),
    });
  });

  it.skipIf(!verifiedCompanyId)("sends UBL from a verified company and reads its status", async () => {
    expect(await transport.readVerification(verifiedCompanyId!)).toEqual({ status: "verified", verificationUrl: null });
    const { identifiers } = await call<{ identifiers: { scheme: string; identifier: string }[] }>("GET", `/companies/${verifiedCompanyId}/identifiers`);
    const xml = new TextEncoder().encode(invoiceFrom(identifiers[0]!, `CONTRACT-${randomUUID().slice(0, 8)}`));

    const { documentId } = await transport.sendDocument({ companyId: verifiedCompanyId!, recipient: recommandItself, xml });

    expect(documentId).toMatch(/^doc_/);
    expect(["sending", "delivered", "failed"]).toContain((await transport.readDocumentStatus(documentId)).status);
    const { document } = await call<{ document: { xml: string } }>("GET", `/documents/${documentId}`);
    expect(document.xml).toBe(new TextDecoder().decode(xml));
  });
});
