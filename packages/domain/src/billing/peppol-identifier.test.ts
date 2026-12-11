import { describe, expect, it } from "vitest";
import { derivedPeppolIdentifier } from "./peppol-identifier";

describe("the derived Peppol identifier", () => {
  it.each([
    ["a Belgian VAT number gives the enterprise number", "BE", "BE 0123.456.789", null, { scheme: "0208", value: "0123456789" }],
    ["a Belgian enterprise number without a VAT number", "BE", null, "0123.456.789", { scheme: "0208", value: "0123456789" }],
    ["a Dutch registration number gives the KVK number", "NL", "NL123456789B01", "12345678", { scheme: "0106", value: "12345678" }],
    ["a Dutch VAT number without a registration number", "NL", "nl 123456789 b01", null, { scheme: "9944", value: "NL123456789B01" }],
    ["a German VAT number", "DE", "DE123456789", null, { scheme: "9930", value: "DE123456789" }],
    ["a French VAT number without its prefix", "FR", "12345678901", null, { scheme: "9957", value: "FR12345678901" }],
    ["a Greek VAT number with its EL prefix", "GR", "EL123456789", null, { scheme: "9933", value: "EL123456789" }],
    ["an Italian VAT number", "IT", "IT12345678901", null, { scheme: "0211", value: "IT12345678901" }],
    ["an old nine-digit Belgian VAT number", "BE", "BE123456789", null, { scheme: "0208", value: "0123456789" }],
    ["a Belgian number that is not an enterprise number", "BE", "BE", "12-34", null],
    ["a VAT number of another country than the client's", "DE", "NL123456789B01", null, null],
    ["a Belgian party with a VAT number of another country", "BE", "DE123456789", null, null],
    ["a malformed Belgian VAT number falls back to the enterprise number", "BE", "BE12", "0123456789", { scheme: "0208", value: "0123456789" }],
    ["a malformed Dutch registration number falls back to the VAT number", "NL", "NL123456789B01", "n/a", { scheme: "9944", value: "NL123456789B01" }],
    ["a Dutch registration number that is not eight digits", "NL", null, "1234567", null],
    ["a Danish VAT number, which has no VAT scheme", "DK", "DK12345678", null, null],
    ["a VAT number outside the EU", "GB", "GB123456789", null, null],
    ["no number", "DE", null, null, null],
    ["no country", null, "DE123456789", null, null],
  ] as const)("%s", (_, country, vatNumber, companyRegistrationNumber, identifier) => {
    expect(derivedPeppolIdentifier({ country, vatNumber, companyRegistrationNumber })).toEqual(identifier);
  });
});
