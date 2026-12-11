import { countryOfVatPrefix, isEuCountry, numberWithoutPrefix, viesCountryCode } from "../tracking/vat-check";

export interface PeppolIdentifier {
  scheme: string;
  value: string;
}

export interface PeppolParty {
  country: string | null;
  vatNumber: string | null;
  companyRegistrationNumber: string | null;
}

const belgianEnterpriseNumberScheme = "0208";
const dutchChamberOfCommerceScheme = "0106";

const vatSchemeOfCountry: Record<string, string> = {
  AT: "9914",
  BG: "9926",
  CY: "9928",
  CZ: "9929",
  DE: "9930",
  EE: "9931",
  ES: "9920",
  FR: "9957",
  GR: "9933",
  HR: "9934",
  HU: "9910",
  IE: "9935",
  IT: "0211",
  LT: "9937",
  LU: "9938",
  LV: "9939",
  MT: "9943",
  NL: "9944",
  PL: "9945",
  PT: "9946",
  RO: "9947",
  SI: "9949",
  SK: "9950",
};

const belgianEnterpriseNumber = /^[0-9]{10}$/;
const dutchChamberOfCommerceNumber = /^[0-9]{8}$/;

function digitsOf(number: string) {
  return number.replace(/\D/g, "");
}

function vatNumberOfCountry(country: string, vatNumber: string | null) {
  if (!vatNumber) return null;
  const countryOfPrefix = countryOfVatPrefix(vatNumber.trim().slice(0, 2).toUpperCase());
  if (countryOfPrefix !== country && isEuCountry(countryOfPrefix)) return null;
  return numberWithoutPrefix(country, vatNumber) || null;
}

function belgianEnterpriseNumberOf(number: string | null) {
  if (number === null) return null;
  const digits = digitsOf(number);
  const enterpriseNumber = digits.length === 9 ? `0${digits}` : digits;
  return belgianEnterpriseNumber.test(enterpriseNumber) ? enterpriseNumber : null;
}

function dutchChamberOfCommerceNumberOf(number: string | null) {
  const digits = number === null ? "" : digitsOf(number);
  return dutchChamberOfCommerceNumber.test(digits) ? digits : null;
}

function belgianIdentifier({ vatNumber, companyRegistrationNumber }: PeppolParty): PeppolIdentifier | null {
  const enterpriseNumber =
    belgianEnterpriseNumberOf(vatNumberOfCountry("BE", vatNumber)) ?? belgianEnterpriseNumberOf(companyRegistrationNumber);
  return enterpriseNumber ? { scheme: belgianEnterpriseNumberScheme, value: enterpriseNumber } : null;
}

const registrationSchemes: Record<string, { scheme: string; numberOf: (number: string | null) => string | null }> = {
  NL: { scheme: dutchChamberOfCommerceScheme, numberOf: dutchChamberOfCommerceNumberOf },
  BE: { scheme: belgianEnterpriseNumberScheme, numberOf: belgianEnterpriseNumberOf },
};

export function registrationIdentifierOf({ country, companyRegistrationNumber }: Omit<PeppolParty, "vatNumber">): PeppolIdentifier | null {
  const registration = country === null ? undefined : registrationSchemes[country];
  const value = registration?.numberOf(companyRegistrationNumber) ?? null;
  return registration && value ? { scheme: registration.scheme, value } : null;
}

export function derivedPeppolIdentifier(party: PeppolParty): PeppolIdentifier | null {
  const { country, vatNumber } = party;
  if (country === null) return null;
  if (country === "BE") return belgianIdentifier(party);
  const chamberOfCommerce = country === "NL" ? registrationIdentifierOf(party) : null;
  if (chamberOfCommerce) return chamberOfCommerce;
  const scheme = vatSchemeOfCountry[country];
  const number = vatNumberOfCountry(country, vatNumber);
  return scheme && number ? { scheme, value: viesCountryCode(country) + number } : null;
}

export const peppolIdentifierProblem = "Enter a Peppol identifier as a four-digit scheme, such as 0208, and its value.";

const peppolScheme = /^[0-9]{4}$/;

export function trimmedPeppolIdentifier(identifier: PeppolIdentifier | null | undefined): PeppolIdentifier | null {
  return identifier ? { scheme: identifier.scheme.trim(), value: identifier.value.trim() } : null;
}

export function isValidPeppolIdentifier(identifier: PeppolIdentifier | null) {
  return identifier === null || (peppolScheme.test(identifier.scheme) && identifier.value !== "");
}

export function fixedPeppolColumns(identifier: PeppolIdentifier | null) {
  return { fixedPeppolScheme: identifier?.scheme ?? null, fixedPeppolValue: identifier?.value ?? null };
}

type FixedPeppolColumns = ReturnType<typeof fixedPeppolColumns>;

export function peppolIdentifiersOf({ fixedPeppolScheme, fixedPeppolValue }: FixedPeppolColumns, party: PeppolParty) {
  const fixedPeppolIdentifier =
    fixedPeppolScheme === null || fixedPeppolValue === null ? null : { scheme: fixedPeppolScheme, value: fixedPeppolValue };
  const derived = derivedPeppolIdentifier(party);
  return { fixedPeppolIdentifier, derivedPeppolIdentifier: derived, peppolIdentifier: fixedPeppolIdentifier ?? derived };
}
