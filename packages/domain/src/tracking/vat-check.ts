export interface VatCheckRequest {
  countryCode: string;
  vatNumber: string;
  requester: { countryCode: string; vatNumber: string } | null;
}

export type VatCheckResult =
  | {
      outcome: "valid" | "invalid";
      consultationNumber: string | null;
      name: string | null;
      address: string | null;
    }
  | { outcome: "unavailable" };

export type CheckVat = (request: VatCheckRequest) => Promise<VatCheckResult>;

export type VatWarning = "vat_invalid" | "vat_unavailable";

const euCountryCodes = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" "),
);

export function isEuCountry(countryCode: string | null) {
  return countryCode !== null && euCountryCodes.has(countryCode);
}

export function viesCountryCode(countryCode: string) {
  return countryCode === "GR" ? "EL" : countryCode;
}

export function countryOfVatPrefix(prefix: string) {
  return prefix === "EL" ? "GR" : prefix;
}

export function numberWithoutPrefix(countryCode: string, vatNumber: string) {
  const compact = vatNumber.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const prefix = viesCountryCode(countryCode);
  return compact.startsWith(prefix) ? compact.slice(prefix.length) : compact;
}

export function vatCheckRequestOf(
  workspace: { country: string | null; vatNumber: string | null },
  client: { country: string; vatNumber: string | null },
): VatCheckRequest | null {
  if (!client.vatNumber || !isEuCountry(workspace.country) || !isEuCountry(client.country)) return null;
  if (workspace.country === client.country) return null;
  const vatNumber = numberWithoutPrefix(client.country, client.vatNumber);
  if (!vatNumber) return null;
  const requesterNumber = workspace.vatNumber ? numberWithoutPrefix(workspace.country!, workspace.vatNumber) : "";
  return {
    countryCode: viesCountryCode(client.country),
    vatNumber,
    requester: requesterNumber
      ? { countryCode: viesCountryCode(workspace.country!), vatNumber: requesterNumber }
      : null,
  };
}

export async function checkedWithoutThrowing(checkVat: CheckVat, request: VatCheckRequest): Promise<VatCheckResult> {
  try {
    return await checkVat(request);
  } catch {
    return { outcome: "unavailable" };
  }
}
